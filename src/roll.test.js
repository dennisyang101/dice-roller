import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { ALLOWED_SIDES, createRollPlan, diceLabel, formatFinalTotal, formatSummary, summarize, toNotation, validateGroups } from './roll.js'

const source = (path) => readFile(new URL(path, import.meta.url), 'utf8')

test('keeps the dice configuration in place and disabled for the full roll', async () => {
  const [html, main] = await Promise.all([source('../index.html'), source('./main.js')])
  assert.match(html, /<details id="dice-config"/)
  assert.match(html, /<fieldset id="dice-config-fields"/)
  assert.match(main, /elements\.configContainer\.inert = rolling/)
  assert.match(main, /elements\.config\.disabled = rolling/)
  assert.match(main, /elements\.configContainer\.addEventListener\('click'/)
  assert.match(main, /rolling && event\.target\.closest\('summary'\)/)
  assert.match(main, /event\.preventDefault\(\)/)
  assert.doesNotMatch(main, /elements\.config\.open = false/)
})

test('caps animated rolls below three seconds', async () => {
  const main = await source('./main.js')
  assert.match(main, /const MAX_ROLL_MS = 2200/)
  assert.match(main, /performance\.now\(\) - startedAt >= MAX_ROLL_MS/)
  assert.match(main, /const RESULT_DEADLINE_MS = 2500/)
  assert.match(main, /setTimeout\(showResults, RESULT_DEADLINE_MS\)/)
})


test('prepares authoritative values for every rendered die', () => {
  const values = [0, 0.5, 0.999]
  assert.deepEqual(createRollPlan([
    { id: 1, sides: 20, qty: 2 },
    { id: 2, sides: 6, qty: 1 },
  ], () => values.shift()), {
    dice: [{ sides: 20 }, { sides: 20 }, { sides: 6 }],
    results: [1, 11, 6],
    rolls: [
      { groupId: 0, value: 1 },
      { groupId: 0, value: 11 },
      { groupId: 1, value: 6 },
    ],
  })
})

test('uses uppercase dice labels and readable result equations', () => {
  assert.deepEqual(ALLOWED_SIDES.map(diceLabel), ['D4', 'D6', 'D8', 'D12', 'D20'])
  assert.deepEqual(formatSummary({ sides: 6, values: [2, 5, 6], subtotal: 13 }), {
    heading: '3 × D6',
    equation: '2 + 5 + 6 = 13',
  })
  assert.equal(formatFinalTotal([{ subtotal: 218 }, { subtotal: 9 }]), '218 + 9 = 227')
})

test('merges separate D6 groups into one subtotal without repeating the grand equation', () => {
  const groups = [{ id: 10, sides: 6, qty: 1 }, { id: 30, sides: '6', qty: 1 }]
  const random = [0.25, 0.75]
  let i = 0
  const plan = createRollPlan(groups, () => random[i++])
  assert.deepEqual(plan.results, [2, 5])
  const rows = summarize(groups, plan.rolls)
  assert.deepEqual(rows.map(formatSummary), [{ heading: '2 × D6', equation: '2 + 5 = 7' }])
  assert.equal(formatFinalTotal(rows), '')
})

test('keeps duplicate values and first-seen type order when merging nonadjacent groups', () => {
  const groups = [{ sides: 6, qty: 2 }, { sides: 4, qty: 1 }, { sides: 6, qty: 1 }, { sides: 20, qty: 1 }]
  const random = [0.25, 0.75, 0.9, 0.25, 0.775]
  let i = 0
  const plan = createRollPlan(groups, () => random[i++])
  assert.deepEqual(plan.dice, [{ sides: 6 }, { sides: 6 }, { sides: 4 }, { sides: 6 }, { sides: 20 }])
  assert.deepEqual(plan.results, [2, 5, 4, 2, 16])
  const rows = summarize(groups, plan.rolls)
  assert.deepEqual(rows, [
    { sides: 6, values: [2, 5, 2], subtotal: 9 },
    { sides: 4, values: [4], subtotal: 4 },
    { sides: 20, values: [16], subtotal: 16 },
  ])
  assert.equal(formatFinalTotal(rows), '9 + 4 + 16 = 29')
})

test('keeps the single die and maximum roll totals without redundant equations', () => {
  const single = [{ sides: 20, qty: 1 }]
  const oneRow = summarize(single, createRollPlan(single, () => 0.825).rolls)
  assert.deepEqual(oneRow.map(formatSummary), [{ heading: '1 × D20', equation: '17' }])
  assert.equal(formatFinalTotal(oneRow), '')
  for (const { groups, value } of [
    { groups: Array.from({ length: 20 }, () => ({ sides: 20, qty: 1 })), value: 10 },
    { groups: [{ sides: 20, qty: 20 }], value: 20 },
  ]) {
    const { rolls } = createRollPlan(groups, () => (value - 0.5) / 20)
    assert.deepEqual(summarize(groups, rolls), [{ sides: 20, values: Array(20).fill(value), subtotal: 20 * value }])
  }
})

test('mixed dice groups validate, map to notation, and total independently', () => {
  const groups = [{ id: 1, sides: 20, qty: 1 }, { id: 2, sides: 6, qty: 2 }]
  assert.equal(validateGroups(groups), '')
  assert.deepEqual(toNotation(groups), [{ sides: 20, qty: 1 }, { sides: 6, qty: 2 }])
  assert.deepEqual(summarize(groups, [
    { groupId: 0, value: 17 }, { groupId: 1, value: 4 }, { groupId: 1, value: 6 },
  ]).map(({ values, subtotal }) => ({ values, subtotal })), [
    { values: [17], subtotal: 17 }, { values: [4, 6], subtotal: 10 },
  ])
})

test('allows exactly five dice and rolls each type from minimum to maximum', () => {
  const sides = [4, 6, 8, 12, 20]
  assert.deepEqual(ALLOWED_SIDES, sides)
  for (const repr of [Number, String]) {
    const groups = sides.map((side) => ({ sides: repr(side), qty: repr(2) }))
    assert.equal(validateGroups(groups), '')
    assert.deepEqual(toNotation(groups), sides.map((side) => ({ sides: side, qty: 2 })))
    let i = 0
    const plan = createRollPlan(groups, () => i++ % 2 ? 0.999999 : 0)
    assert.deepEqual(plan.dice, sides.flatMap((side) => [{ sides: side }, { sides: side }]))
    assert.deepEqual(plan.results, sides.flatMap((side) => [1, side]))
    const summary = summarize(groups, plan.rolls)
    assert.deepEqual(summary.map(({ values, subtotal }) => ({ values, subtotal })),
      sides.map((side) => ({ values: [1, side], subtotal: 1 + side })))
    assert.equal(formatFinalTotal(summary), '5 + 7 + 9 + 13 + 21 = 55')
  }
})

test('rejects unsupported dice before sampling, even mixed with a legal group', () => {
  for (const sides of [10, '10', 7]) {
    const unsupported = { sides, qty: 1 }
    for (const groups of [[unsupported], [{ sides: 20, qty: 2 }, unsupported]]) {
      assert.equal(validateGroups(groups), '只支援標準 RPG 骰：D4、D6、D8、D12、D20。')
      assert.throws(() => toNotation(groups), /標準 RPG/)
      assert.throws(() => createRollPlan(groups, () => assert.fail('sampled invalid roll')), /標準 RPG/)
    }
  }
})

test('rejects missing, blank, fractional and oversized dice counts', () => {
  assert.notEqual(validateGroups([]), '')
  for (const qty of [0, '', 1.5]) assert.notEqual(validateGroups([{ sides: 6, qty }]), '')
  assert.match(validateGroups([{ sides: 6, qty: 20 }, { sides: 4, qty: 1 }]), /20/)
  assert.equal(validateGroups([{ sides: 6, qty: 19 }, { sides: 4, qty: 1 }]), '')
  assert.equal(createRollPlan([{ sides: 20, qty: 20 }], () => 0.999999).results.length, 20)
})
