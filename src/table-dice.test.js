import assert from 'node:assert/strict'
import { test } from 'node:test'
import { TableDice } from './table-dice.js'

/** @param {import('node:test').TestContext} t @param {object} document */
function mockDocument(t, document) {
  const documentDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'document')
  Object.defineProperty(globalThis, 'document', { configurable: true, value: document })
  t.after(() => {
    if (documentDescriptor) Object.defineProperty(globalThis, 'document', documentDescriptor)
    else delete globalThis.document
  })
}

function fixture(t, sides) {
  const ink = []
  mockDocument(t, {
    createElement: () => ({ getContext: () => ({ clearRect() {}, measureText: () => ({ width: 300 }), fillText: text => ink.push(text) }) }),
  })
  const box = new TableDice({ container: {}, scale: 3 })
  const die = box._createDie({ sides })
  const view = die.group.clone(false)
  view.position.set(0, 22, 0)
  view.rotateX(-Math.PI / 2)
  view.updateMatrixWorld()
  const camera = {
    aspect: 1,
    matrixWorld: view.matrixWorld,
    matrixWorldInverse: view.matrixWorld.clone().invert(),
    projectionMatrix: view.matrixWorld.clone().makePerspective(-0.05, 0.05, 0.05, -0.05, 0.1, 100),
  }
  let frames = 0
  box._scene = { camera, renderOnce: () => { frames++ } }
  const settle = (face, yaw, x, z) => {
    const direction = die.group.position.clone().set(0, sides === 4 ? -1 : 1, 0)
    die.group.quaternion.setFromUnitVectors(die.faceNormals[face], direction)
    die.group.rotateOnWorldAxis(direction, yaw)
    die.group.position.set(x, 1, z)
    die.group.updateMatrixWorld()
    const pose = die.group.matrixWorld.toArray()
    // Deliberately omit a returned value: the markings must read the physical pose.
    box._emit('rollComplete', {})
    assert.deepEqual(die.group.matrixWorld.toArray(), pose)
    assert.equal(frames, 1)
  }
  return { die, camera, ink, settle }
}

test('D4 displays only the physical apex value, printed across its incident faces', async t => {
  for (let face = 0; face < 4; face++) {
    for (const [yaw, x, z] of [[0, 0, 0], [2.1, -6, 5]]) {
      await t.test(`face ${face + 1}, yaw ${yaw}`, sub => {
        const { die, ink, settle } = fixture(sub, 4)
        assert.deepEqual(ink, ['1', '2', '3', '4'])
        assert.ok(die.labels.every(label => label.visible))
        settle(face, yaw, x, z)
        const label = die.labels[face]
        assert.deepEqual(die.labels.filter(l => l.visible), [label])
        assert.notEqual(label.geometry, die.geometry)
        assert.equal(label.material.side, 0)
        assert.equal(label.material.depthTest, true)
        const verts = label.geometry.getAttribute('position')
        const uv = label.geometry.getAttribute('uv')
        const apex = die.faceNormals[face].clone().multiplyScalar(-1.5)
        const v = apex.clone(), normal = apex.clone(), other = apex.clone()
        const apexUVs = []
        for (let i = 0; i < verts.count; i += 3) {
          v.fromBufferAttribute(verts, i)
          normal.fromBufferAttribute(verts, i + 1).sub(v).cross(other.fromBufferAttribute(verts, i + 2).sub(v)).normalize()
          if (normal.dot(die.faceNormals[face]) > .99) {
            assert.deepEqual(Array.from(uv.array.slice(i * 2, i * 2 + 6)), [0, 0, 0, 0, 0, 0])
          } else {
            const index = [i, i + 1, i + 2].find(j => v.fromBufferAttribute(verts, j).distanceTo(apex) < 1e-6)
            assert.notEqual(index, undefined)
            apexUVs.push([uv.getX(index), uv.getY(index)])
          }
        }
        assert.equal(apexUVs.length, 3)
        assert.ok(apexUVs[0].every(c => c > 0 && c < 1), 'the projected label area includes the true apex')
        assert.deepEqual(apexUVs, Array(3).fill(apexUVs[0]), 'one continuous glyph across seams')
      })
    }
  }
})

test('a D6 six retains its baseline dot and is upright on the settled top face', t => {
  const { die, camera, ink, settle } = fixture(t, 6)
  const label = die.labels[5]
  const side = die.labels[0].quaternion.toArray()
  assert.equal(ink[5], '6.')
  settle(5, Math.PI * .92, -3, 2)
  const center = die.group.localToWorld(label.position.clone()).project(camera)
  const high = die.group.localToWorld(label.position.clone().add(label.position.clone().set(0, .5, 0).applyQuaternion(label.quaternion))).project(camera)
  assert.ok(high.y > center.y && Math.abs(high.x - center.x) < 1e-6)
  assert.deepEqual(die.labels[0].quaternion.toArray(), side)
  assert.ok(die.labels.every(l => l.visible))
})

test('settled polyhedral sixes and nines turn upright without moving or replacing the face ink', async t => {
  for (const [sides, value] of [[8, 6], [12, 6], [12, 9], [20, 6], [20, 9]]) {
    for (const [yaw, x, z] of [[Math.PI / 2, -5, 3], [-Math.PI * .95, 4, -2]]) {
      await t.test(`D${sides} ${value}, yaw ${yaw}`, sub => {
        const { die, camera, ink, settle } = fixture(sub, sides)
        const face = value - 1
        const label = die.labels[face]
        const { geometry, material } = label
        const positions = die.labels.map(mark => mark.position.toArray())
        const rotations = die.labels.map(mark => mark.quaternion.toArray())
        assert.equal(ink[face], `${value}.`)

        settle(face, yaw, x, z)

        const center = label.localToWorld(label.position.clone().set(0, 0, 0)).project(camera)
        const high = label.localToWorld(label.position.clone().set(0, .5, 0)).project(camera)
        assert.ok(high.y > center.y && Math.abs(high.x - center.x) < 1e-6)
        const outward = label.position.clone().set(0, 0, 1).applyQuaternion(label.quaternion)
        assert.ok(outward.distanceTo(die.faceNormals[face]) < 1e-6)
        assert.equal(label.geometry, geometry)
        assert.equal(label.material, material)
        assert.deepEqual(die.labels.map(mark => mark.position.toArray()), positions)
        assert.ok(die.labels.every(mark => mark.visible && mark.material.side === 0 && mark.material.depthTest))
        die.labels.forEach((mark, i) => {
          if (i !== face) assert.deepEqual(mark.quaternion.toArray(), rotations[i])
        })
      })
    }
  }
})

test('ordinary polyhedral top numbers keep the factory orientation', async t => {
  for (const sides of [8, 12, 20]) {
    await t.test(`D${sides}`, sub => {
      const { die, settle } = fixture(sub, sides)
      const rotations = die.labels.map(mark => mark.quaternion.toArray())
      settle(0, Math.PI / 2, 0, 0)
      assert.deepEqual(die.labels.map(mark => mark.quaternion.toArray()), rotations)
    })
  }
})

test('a roll without a scene does not require WebGL markings', () => {
  const box = new TableDice({ container: {} })
  box._emit('rollComplete', {})
})

test('a skinned roll gives every die fresh matching ink and disposes the previous roll', async t => {
  const inks = new WeakMap()
  mockDocument(t, {
    createElement() {
      const canvas = { getContext: () => ({
        clearRect() {}, measureText: () => ({ width: 300 }), fillStyle: '',
        /** @param {string} text */
        fillText(text) { inks.set(canvas, { text, color: this.fillStyle }) },
      }) }
      return canvas
    },
  })
  const box = new TableDice({ container: {}, scale: 3, reducedMotion: true, theme: { opacity: 1, edgeGlow: null } })
  await box.init()
  t.after(() => box.destroy())
  const theme = box.options.theme
  const dice = [4, 6, 8, 12, 20, 6].map(sides => ({ sides }))
  const results = [1, 6, 6, 6, 9, 5]
  let previous = []
  const disposed = new Set()
  for (const [skin, color, ink] of [
    ['navy', 0x172b51, '#ffffff'], ['emerald', 0x0b452e, '#ffffff'], ['wine', 0x581f34, '#ffffff'],
    ['white', 0xfff2cf, '#000000'], ['invalid', 0xfff2cf, '#000000'],
  ]) {
    const result = await box.rollWithSkin(dice, { results }, skin)
    assert.equal(box.options.theme, theme, 'scene theme is restored')
    assert.deepEqual(result.dice.map(die => die.value), results)
    assert.equal(result.total, 33)
    assert.deepEqual([...disposed], previous, 'the previous die resources are disposed')
    disposed.clear()
    previous = []
    box._dice.forEach((die, index) => {
      assert.equal(die.material.color.getHex(), color)
      assert.equal(die.material.opacity, 1)
      assert.equal(die.material.transparent, false)
      const maps = die.labels.map(label => label.material.map)
      const face = results[index]
      assert.deepEqual(inks.get(maps[face - 1].image), { text: face === 6 || face === 9 ? `${face}.` : String(face), color: ink })
      const resources = [die.geometry, die.material, ...die.labels.flatMap(l => [l.geometry, l.material.map, l.material])]
      for (const resource of resources) {
        assert.ok(!disposed.has(resource))
        resource.addEventListener('dispose', () => disposed.add(resource))
      }
      previous.push(...resources)
    })
  }
  await assert.rejects(box.rollWithSkin(dice, { results: [0] }, 'navy'), RangeError)
  assert.equal(box.options.theme, theme, 'a rejected roll also restores the theme')
  box.destroy()
  assert.deepEqual([...disposed], previous)
})
