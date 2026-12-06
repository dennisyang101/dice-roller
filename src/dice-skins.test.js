import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadDiceSkin, saveDiceSkin } from './dice-skins.js'

const KEY = 'dice-roller.skin'

/** @param {string | null} [value] @returns {Pick<Storage, 'getItem' | 'setItem'>} */
function storageWith(value = null) {
  return {
    getItem(key) {
      assert.equal(key, KEY)
      return value
    },
    setItem(key, skin) {
      assert.equal(key, KEY)
      value = skin
    },
  }
}

test('the latest of the four built-in skins is read back on load', () => {
  const storage = storageWith()
  assert.equal(loadDiceSkin(() => storage), 'white')
  for (const skin of ['navy', 'emerald', 'wine', 'white']) {
    assert.equal(saveDiceSkin(skin, () => storage), skin)
    assert.equal(storage.getItem(KEY), skin)
    assert.equal(loadDiceSkin(() => storage), skin)
  }
})

test('missing or unrecognized storage and selection values resolve to white', () => {
  for (const value of [null, '', 'unknown', 'constructor', '__proto__', 'NAVY']) {
    const storage = storageWith(value)
    assert.equal(loadDiceSkin(() => storage), 'white')
    assert.equal(saveDiceSkin(value, () => storage), 'white')
    assert.equal(storage.getItem(KEY), 'white')
  }
  assert.equal(saveDiceSkin(3, () => storageWith('navy')), 'white')
})

test('inaccessible storage or failed reads/writes fall back to white without throwing', () => {
  const blocked = () => { throw new DOMException('blocked', 'SecurityError') }
  const oldSkin = storageWith('wine')
  for (const getStorage of [blocked, () => ({ ...oldSkin, getItem: blocked }), () => ({
    ...oldSkin,
    setItem() { throw new DOMException('full', 'QuotaExceededError') },
  }), () => ({ ...oldSkin, setItem: blocked })]) {
    assert.equal(loadDiceSkin(getStorage), 'white')
    assert.equal(saveDiceSkin('emerald', getStorage), 'white')
    assert.equal(loadDiceSkin(getStorage), 'white', 'reloading under the same fault falls back')
    assert.equal(loadDiceSkin(() => oldSkin), 'wine', 'a healthy reload can still read the old value')
  }
})