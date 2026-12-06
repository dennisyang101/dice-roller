const STORAGE_KEY = 'dice-roller.skin'

const SKINS = {
  white: { dieColor: '#fff2cf', numberColor: '#000000' },
  navy: { dieColor: '#172b51', numberColor: '#ffffff' },
  emerald: { dieColor: '#0b452e', numberColor: '#ffffff' },
  wine: { dieColor: '#581f34', numberColor: '#ffffff' },
}

/** @typedef {keyof typeof SKINS} DiceSkin */
/** @typedef {() => Pick<Storage, 'getItem' | 'setItem'>} GetStorage */

/** @param {unknown} value @returns {DiceSkin} */
function normalizeSkin(value) {
  return typeof value === 'string' && Object.hasOwn(SKINS, value) ? /** @type {DiceSkin} */ (value) : 'white'
}

/** @param {unknown} value */
export function skinColors(value) {
  return { ...SKINS[normalizeSkin(value)] }
}

const localStorage = () => window.localStorage

/** @param {GetStorage} [getStorage] */
export function loadDiceSkin(getStorage = localStorage) {
  try {
    const storage = getStorage()
    const skin = normalizeSkin(storage.getItem(STORAGE_KEY))
    // A readable old color alone doesn't mean preferences can still be saved.
    if (skin !== 'white') storage.setItem(STORAGE_KEY, skin)
    return skin
  } catch {
    return 'white'
  }
}

/** @param {unknown} value @param {GetStorage} [getStorage] */
export function saveDiceSkin(value, getStorage = localStorage) {
  const skin = normalizeSkin(value)
  try {
    const storage = getStorage()
    storage.getItem(STORAGE_KEY) // Don't activate color with a write-only store.
    storage.setItem(STORAGE_KEY, skin)
    return skin
  } catch {
    return 'white'
  }
}