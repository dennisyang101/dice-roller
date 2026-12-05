export const ALLOWED_SIDES = [4, 6, 8, 12, 20]
export const MAX_DICE = 20

export const diceLabel = (sides) => `D${sides}`

/** @typedef {{ sides: number, values: number[], subtotal: number }} ResultRow */

/** @param {ResultRow} row */
export const formatSummary = ({ sides, values, subtotal }) => ({
  heading: `${values.length} × ${diceLabel(sides)}`,
  equation: values.length === 1 ? String(subtotal) : `${values.join(' + ')} = ${subtotal}`,
})

/** @param {{ subtotal: number }[]} summary */
export const formatFinalTotal = (summary) => {
  if (summary.length < 2) return ''
  const subtotals = summary.map(({ subtotal }) => subtotal)
  return `${subtotals.join(' + ')} = ${subtotals.reduce((sum, subtotal) => sum + subtotal, 0)}`
}

export function validateGroups(groups) {
  if (!groups.length) return '至少需要一組骰子。'
  if (groups.some(({ sides }) => !ALLOWED_SIDES.includes(Number(sides)))) return `只支援標準 RPG 骰：${ALLOWED_SIDES.map(diceLabel).join('、')}。`
  if (groups.some(({ qty }) => !Number.isInteger(Number(qty)) || Number(qty) < 1)) return '每組至少需要一顆骰子。'
  if (groups.reduce((sum, { qty }) => sum + Number(qty), 0) > MAX_DICE) return `一次最多投擲 ${MAX_DICE} 顆骰子。`
  return ''
}

export function toNotation(groups) {
  const error = validateGroups(groups)
  if (error) throw new Error(error)
  return groups.map(({ sides, qty }) => ({ sides: Number(sides), qty: Number(qty) }))
}

const secureRandom = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32

export function createRollPlan(groups, random = secureRandom) {
  const dice = []
  const results = []
  const rolls = []
  toNotation(groups).forEach(({ sides, qty }, groupId) => {
    for (let index = 0; index < qty; index++) {
      const value = Math.floor(random() * sides) + 1
      dice.push({ sides })
      results.push(value)
      rolls.push({ groupId, value })
    }
  })
  return { dice, results, rolls }
}

/**
 * @param {{ sides: number | string }[]} groups
 * @param {{ groupId: number, value: number }[]} rolls
 */
export function summarize(groups, rolls) {
  /** @type {Map<number, ResultRow>} */
  const bySide = new Map()
  for (const { groupId, value } of rolls) {
    const sides = Number(groups[groupId].sides)
    const row = bySide.get(sides) ?? { sides, values: [], subtotal: 0 }
    row.values.push(value)
    row.subtotal += value
    bySide.set(sides, row)
  }
  return [...bySide.values()]
}
