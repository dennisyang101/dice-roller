// Local browser regression: npm run build && npm run test:browser (Node 22+ and Chrome).
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { access, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { preview } from 'vite'

/**
 * @template T
 * @param {() => Promise<T>} probe
 * @param {string} description
 */
async function waitFor(probe, description) {
  const deadline = Date.now() + 10_000
  while (Date.now() < deadline) {
    const value = await probe()
    if (value) return value
    await sleep(50)
  }
  throw new Error(`Timed out: ${description}`)
}

const executable = process.env.CHROME ?? (process.platform === 'darwin'
  ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  : 'google-chrome')
await access('dist/index.html')
const profile = await mkdtemp(join(tmpdir(), 'dice-browser-'))
/** @type {import('node:child_process').ChildProcess | undefined} */
let chrome
/** @type {Promise<void> | undefined} */
let exited
/** @type {import('vite').PreviewServer | undefined} */
let server
/** @type {WebSocket | undefined} */
let socket
try {
  server = await preview({ preview: { host: '127.0.0.1', port: 0, strictPort: true } })
  const address = server.httpServer.address()
  assert.ok(address && typeof address !== 'string', 'Vite preview must listen on TCP')
  const app = `http://127.0.0.1:${address.port}/`
  const child = chrome = spawn(executable, ['--headless', '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' })
  exited = new Promise(resolve => child.once('close', () => resolve()))
  /** @type {Error | undefined} */
  let launchError
  child.once('error', error => { launchError = error })
  const port = await waitFor(async () => {
    if (launchError) throw launchError
    if (child.exitCode !== null) throw new Error(`Chrome exited (${child.exitCode})`)
    try {
      return (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).match(/^\d+/)?.[0]
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error
    }
  }, 'Chrome debugging port')
  /** @type {{ type: string, webSocketDebuggerUrl: string }[]} */
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(5000) })).json()
  const target = targets.find(target => target.type === 'page')
  assert.ok(target, 'Chrome debugging tab not found')
  const cdp = socket = new WebSocket(target.webSocketDebuggerUrl)
  await once(cdp, 'open', { signal: AbortSignal.timeout(5000) })

  let nextId = 0
  /**
   * @param {string} method
   * @param {object} params
   * @returns {Promise<any>} CDP reply shape depends on the command.
   */
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++nextId
    /** @param {MessageEvent<string>} event */
    const onMessage = ({ data }) => {
      const reply = JSON.parse(data)
      if (reply.id !== id) return
      clearTimeout(timer)
      cdp.removeEventListener('message', onMessage)
      if (reply.error) reject(new Error(reply.error.message))
      else resolve(reply.result)
    }
    const timer = setTimeout(() => {
      cdp.removeEventListener('message', onMessage)
      reject(new Error(`Chrome command timed out: ${method}`))
    }, 5000)
    cdp.addEventListener('message', onMessage)
    cdp.send(JSON.stringify({ id, method, params }))
  })
  /**
   * @template {unknown[]} Args
   * @template Result
   * @param {(...args: Args) => Result} fn
   * @param {Args} args
   * @returns {Promise<Awaited<Result>>}
   */
  const page = async (fn, ...args) => {
    const reply = await send('Runtime.evaluate', { expression: `(${fn})(...${JSON.stringify(args)})`, returnByValue: true, awaitPromise: true })
    if (reply.exceptionDetails) throw new Error(reply.exceptionDetails.exception?.description ?? reply.exceptionDetails.text)
    return reply.result.value
  }

  const failures = []
  for (const [width, height, deviceScaleFactor] of [[320, 568, 2], [375, 812, 3], [844, 390, 3]]) {
    const landscape = width > height
    const screenOrientation = { type: landscape ? 'landscapePrimary' : 'portraitPrimary', angle: landscape ? 90 : 0 }
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile: true, screenOrientation })
    await send('Emulation.setTouchEmulationEnabled', { enabled: true })
    await send('Page.navigate', { url: `${app}?width=${width}` })
    const { point, startScrollY } = await waitFor(() => page((expectedWidth) => {
      const button = document.querySelector('#roll-button')
      if (location.search !== `?width=${expectedWidth}` || !(button instanceof HTMLButtonElement)
        || button.textContent !== '開始投擲' || button.disabled) return null
      const { left, right, top, bottom } = button.getBoundingClientRect()
      // Tap the visible portion, even if the initial landscape viewport cuts off the button.
      const point = { x: (left + right) / 2, y: (Math.max(0, top) + Math.min(innerHeight, bottom)) / 2 }
      return { point, startScrollY: scrollY }
    }, width), 'app ready for a roll')
    assert.equal(startScrollY, 0, 'roll starts without scrolling')
    assert.equal(await page(({ x, y }) => document.elementFromPoint(x, y)?.id, point), 'roll-button')
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] })
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await waitFor(() => page(() => {
      const result = document.getElementById('results')
      const button = document.getElementById('roll-button')
      return result && !result.hidden && button instanceof HTMLButtonElement && !button.disabled && button.textContent === '再次投擲'
    }), 'real roll settled')
    const observed = await page(async () => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      const total = document.querySelector('#total')
      const canvas = document.querySelector('#dice-box canvas')
      const panel = document.querySelector('#results')
      const viewport = visualViewport
      if (!total || !(canvas instanceof HTMLCanvasElement) || !panel || !viewport) throw new Error('Missing results, canvas or viewport')
      const range = document.createRange()
      range.selectNodeContents(total)
      const text = range.getBoundingClientRect()
      const table = canvas.getBoundingClientRect()
      const result = panel.getBoundingClientRect()
      const hit = document.elementFromPoint((text.left + text.right) / 2, (text.top + text.bottom) / 2)
      const viewportRight = viewport.offsetLeft + viewport.width
      const viewportBottom = viewport.offsetTop + viewport.height
      return {
        text: total.textContent ?? '',
        viewport: [viewport.width, viewport.height, devicePixelRatio, viewport.scale],
        webgl: canvas.getContext('webgl2')?.isContextLost() === false,
        visible: total.contains(hit) && text.top >= viewport.offsetTop && text.bottom <= viewportBottom
          && text.left >= viewport.offsetLeft && text.right <= viewportRight,
        separate: table.bottom <= result.top || table.left >= result.right,
        trayVisible: Math.min(table.bottom, viewportBottom) > Math.max(table.top, viewport.offsetTop)
          && Math.min(table.right, viewportRight) > Math.max(table.left, viewport.offsetLeft),
        textTop: text.top, textBottom: text.bottom, scrollY,
      }
    })
    assert.deepEqual(observed.viewport, [width, height, deviceScaleFactor, 1], 'correct CSS viewport, DPR and zoom')
    console.log(`${width}×${height} ${JSON.stringify({ startScrollY, point, ...observed })}`)
    if (!/^([1-9]|1[0-9]|20)$/.test(observed.text) || !observed.webgl || !observed.visible || !observed.separate || !observed.trayVisible) failures.push(`${width}×${height}`)
  }
  assert.deepEqual(failures, [], 'settled total and unobscured tray should be visible without manual scrolling')
} finally {
  socket?.close()
  chrome?.kill()
  if (exited && await Promise.race([exited, sleep(2500, 'timeout', { ref: false })]) === 'timeout') {
    chrome?.kill('SIGKILL')
    await exited
  }
  await server?.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 3 })
}
