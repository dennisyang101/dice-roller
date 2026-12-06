import { TableDice } from './table-dice.js'
import { loadDiceSkin, saveDiceSkin, skinColors } from './dice-skins.js'
import './style.css'
import { ALLOWED_SIDES, MAX_DICE, createRollPlan, diceLabel, formatFinalTotal, formatSummary, summarize, validateGroups } from './roll.js'

const skinSelect = document.getElementById('dice-skin')
if (!(skinSelect instanceof HTMLSelectElement)) throw new Error('Missing dice skin selector')

const elements = {
  groups: document.querySelector('#dice-groups'),
  configContainer: document.querySelector('#dice-config'),
  config: document.querySelector('#dice-config-fields'),
  add: document.querySelector('#add-group'),
  roll: document.querySelector('#roll-button'),
  validation: document.querySelector('#validation'),
  empty: document.querySelector('#empty-state'),
  results: document.getElementById('results'),
  resultAnnouncement: document.querySelector('#result-announcement'),
  calculation: document.getElementById('calculation'),
  resultGroups: document.getElementById('result-groups'),
  calculationTotal: document.getElementById('calculation-total'),
  total: document.querySelector('#total'),
}

let nextId = 2
let groups = [{ id: 1, sides: 20, qty: 1 }]
let ready = false
let rolling = false
let resetDetailsScroll = false
let selectedSkin = loadDiceSkin()
skinSelect.value = selectedSkin

const diceBox = new TableDice({
  container: document.querySelector('#dice-box'),
  maxDice: MAX_DICE,
  scale: 3,
  gravity: 70,
  throwForce: 5,
  theme: {
    ...skinColors('white'),
    edgeGlow: null,
    numberFont: '800 220px system-ui, sans-serif',
    opacity: 1,
    roughness: 0.85,
    metalness: 0,
    ambient: '#ffffff',
    bloom: false,
    envMap: null,
    normalMap: null,
  },
})

const MAX_ROLL_MS = 2200
const RESULT_DEADLINE_MS = 2500
// ponytail: AetherDice 0.3.0 only exposes a 600-frame cap; remove when it supports a duration option.
diceBox._stepUntilRest = function () {
  return new Promise((resolve) => {
    const startedAt = performance.now()
    const step = () => {
      if (!this._physics) return resolve()
      this._physics.step()
      this._physics.containAll()
      if (this._physics.allAtRest() || performance.now() - startedAt >= MAX_ROLL_MS) resolve()
      else requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
  })
}

function renderGroups() {
  elements.groups.innerHTML = groups.map(({ id, sides, qty }, index) => `
    <div class="dice-row" data-id="${id}">
      <span class="row-number">${index + 1}</span>
      <label>
        <span>骰型</span>
        <select data-field="sides" aria-label="第 ${index + 1} 組骰型">
          ${ALLOWED_SIDES.map((value) => `<option value="${value}" ${value === sides ? 'selected' : ''}>${diceLabel(value)}</option>`).join('')}
        </select>
      </label>
      <span class="times">×</span>
      <label>
        <span>數量</span>
        <input data-field="qty" aria-label="第 ${index + 1} 組數量" type="number" min="1" max="${MAX_DICE}" inputmode="numeric" value="${qty}">
      </label>
      <button class="remove-button" data-action="remove" type="button" aria-label="移除第 ${index + 1} 組">×</button>
    </div>
  `).join('')
  updateValidation()
}

function updateValidation() {
  const error = validateGroups(groups)
  elements.validation.textContent = error
  elements.configContainer.inert = rolling
  elements.config.disabled = rolling
  elements.roll.disabled = !ready || rolling || Boolean(error)
  elements.add.disabled = rolling || groups.reduce((sum, group) => sum + group.qty, 0) >= MAX_DICE
}

/** @param {ReturnType<typeof summarize>} summary */
function renderResults(summary) {
  const { results, calculation, resultGroups, calculationTotal } = elements
  if (!results || !(calculation instanceof HTMLDetailsElement) || !resultGroups || !calculationTotal) throw new Error('Missing result panel')
  resultGroups.innerHTML = summary.map((group) => {
    const { heading, equation } = formatSummary(group)
    return `<li><strong>${heading}</strong><span>${equation}</span></li>`
  }).join('')
  const total = summary.reduce((sum, { subtotal }) => sum + subtotal, 0)
  elements.total.textContent = String(total)
  const equation = formatFinalTotal(summary)
  calculationTotal.textContent = equation ? `合計：${equation}` : ''
  calculationTotal.hidden = !equation
  calculation.open = false
  resetDetailsScroll = true
  results.hidden = false
  elements.resultAnnouncement.textContent = `總點數：${total}`

  // A landscape phone can use the side-by-side layout and still have the
  // result below its viewport. Reveal the card without moving focus or the tray.
  if (window.matchMedia('(max-width: 760px), (orientation: landscape) and (pointer: coarse)').matches) {
    const viewport = window.visualViewport
    const bottom = viewport ? viewport.offsetTop + viewport.height : window.innerHeight
    const overflow = results.getBoundingClientRect().bottom - bottom
    if (overflow > 0) window.scrollBy({ top: overflow + 12, behavior: 'instant' })
  }
}

elements.calculation?.addEventListener('toggle', () => {
  // A closed details element can retain its old scroll offset but cannot be
  // scrolled until its content is visible again.
  const { calculation, resultGroups } = elements
  if (resetDetailsScroll && calculation instanceof HTMLDetailsElement && calculation.open && resultGroups) {
    resultGroups.scrollTop = 0
    resetDetailsScroll = false
  }
})

async function roll() {
  const error = validateGroups(groups)
  if (error || rolling) return
  const skin = selectedSkin
  rolling = true
  elements.roll.textContent = '投擲中…'
  elements.empty.hidden = true
  elements.results.hidden = true
  elements.resultAnnouncement.textContent = ''
  updateValidation()

  try {
    const plan = createRollPlan(groups)
    const summary = summarize(groups, plan.rolls)
    let resultsShown = false
    const showResults = () => {
      if (resultsShown) return
      resultsShown = true
      renderResults(summary)
    }
    const resultTimer = setTimeout(showResults, RESULT_DEADLINE_MS)
    try {
      await diceBox.rollWithSkin(plan.dice, { results: plan.results }, skin)
      showResults()
    } finally {
      clearTimeout(resultTimer)
    }
  } catch (error) {
    elements.validation.textContent = `無法投擲：${error.message}`
  } finally {
    rolling = false
    elements.roll.textContent = '再次投擲'
    updateValidation()
  }
}

elements.configContainer.addEventListener('click', (event) => {
  if (rolling && event.target.closest('summary')) event.preventDefault()
})

elements.groups.addEventListener('input', (event) => {
  const row = event.target.closest('.dice-row')
  const field = event.target.dataset.field
  if (!row || !field) return
  const group = groups.find(({ id }) => id === Number(row.dataset.id))
  group[field] = Number(event.target.value)
  updateValidation()
})

elements.groups.addEventListener('click', (event) => {
  const row = event.target.closest('.dice-row')
  if (!row || event.target.dataset.action !== 'remove') return
  groups = groups.filter(({ id }) => id !== Number(row.dataset.id))
  renderGroups()
})

elements.add.addEventListener('click', () => {
  groups.push({ id: nextId++, sides: 6, qty: 1 })
  renderGroups()
})

skinSelect.addEventListener('change', () => {
  selectedSkin = saveDiceSkin(skinSelect.value)
  if (skinSelect.value !== selectedSkin) skinSelect.value = selectedSkin
})

elements.roll.addEventListener('click', roll)

renderGroups()

diceBox.init().then(() => {
  ready = true
  elements.roll.textContent = '開始投擲'
  updateValidation()
}).catch((error) => {
  elements.validation.textContent = `3D 骰子載入失敗：${error.message}`
  elements.roll.textContent = '無法載入'
})
