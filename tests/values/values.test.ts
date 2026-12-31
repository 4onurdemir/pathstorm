/** The value layer. Coverage is checked against a plain count over the full product, which shares no code with the generator. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { combineScenarios, pairwise, parseValueTable, valueTableProblems, type Row, type Scenario, type ValueTable } from '../../src/values/index.ts'

const cls = (name: string, more: object = {}) => ({ class: name, value: `value ${name}`, valid: true, source: 'form', ...more })
const messages: ValueTable = {
  fields: [
    { field: 'body', text: 'Message text', classes: [
      cls('short', { value: 'hi', expected: 'one message arrives' }), cls('max', { value: 'a'.repeat(160), expected: 'one message arrives' }),
      cls('split', { value: 'a'.repeat(161), expected: 'two parts, two receipts', changesOrder: 'send: goes out as two parts, each with its own receipt' }),
      cls('empty', { value: '', valid: false, expected: 'refused: text is needed' })] },
    { field: 'phone', text: 'Number', classes: [cls('mobile', { value: '+15550100' }), cls('foreign', { value: '+445550100' }), cls('broken', { value: '123', valid: false })] },
    { field: 'when', text: 'Send time', classes: [cls('now', { value: null }), cls('later', { value: '+1h', changesOrder: 'the schedule step comes before anything is sent' }), cls('past', { value: '-1h', valid: false, expected: 'refused' })] },
  ],
  environment: [{ condition: 'no-answer', text: 'The provider does not answer', source: 'provider docs' }, { condition: 'rate-limit', text: 'Too many requests', expected: 'tried again later', source: 'rule R4' }],
  constraints: [{ if: { phone: 'foreign' }, then: { when: ['now', 'past'] } }],
}
const order = (id: string, severity: Scenario['severity'], ...steps: string[]): Scenario => ({
  id, title: `Order ${id}`, layers: ['order'], severity, values: [], why: `why ${id}`, covers: [`order:${id}`],
  steps: steps.map((s) => ({ step: s.replace('!', ''), actor: 'user', text: s, result: s.endsWith('!') ? 'refused' : 'accepted' })),
  expected: [{ text: 'never sent twice', from: 'rule', rule: 'R1' }],
})
const orders = [order('a', 'low', 'open', 'close'), order('b', 'medium', 'open', 'send!'), order('c', 'high', 'send', 'send!'), order('d', 'medium', 'schedule', 'send'), order('e', 'low', 'send', 'cancel')]

// ---- Independent count: every row of the full product, filtered by the rules as they are written in the table.
const listed = (wanted: string | string[], name: string) => typeof wanted === 'string' ? wanted === name : wanted.includes(name)
const factorsOf = (t: ValueTable) => [
  ...t.fields.map((f) => ({ name: f.field, options: f.classes.map((c) => ({ name: c.class, bad: !c.valid })) })),
  ...(t.environment.length ? [{ name: 'environment', options: [{ name: 'normal', bad: false }, ...t.environment.map((c) => ({ name: c.condition, bad: true }))] }] : []),
]
const holds = (t: ValueTable, row: Record<string, string>) => t.constraints.every((c) =>
  Object.entries(c.if).some(([f, w]) => !listed(w, row[f]!)) || Object.entries(c.then).every(([f, w]) => listed(w, row[f]!)))
function product(t: ValueTable) {
  let all: { row: Record<string, string>; bad: number }[] = [{ row: {}, bad: 0 }]
  for (const f of factorsOf(t)) all = all.flatMap((r) => f.options.map((o) => ({ row: { ...r.row, [f.name]: o.name }, bad: r.bad + (o.bad ? 1 : 0) })))
  return all.filter((r) => holds(t, r.row))
}
function pairsIn(rows: Record<string, string>[]) {
  const out = new Set<string>()
  for (const row of rows) { const e = Object.entries(row).map(([f, c]) => `${f}=${c}`).sort(); e.forEach((a, i) => e.slice(i + 1).forEach((b) => out.add(`${a} & ${b}`))) }
  return out
}
const text = (p: { a: { field: string; class: string }; b: { field: string; class: string } }) => [`${p.a.field}=${p.a.class}`, `${p.b.field}=${p.b.class}`].sort().join(' & ')
const sorted = (x: Iterable<string>) => [...x].sort()
const badIn = (t: ValueTable, row: Record<string, string>) => factorsOf(t).filter((f) => f.options.find((o) => o.name === row[f.name])!.bad).length

/** Asserts everything promised about the rows; returns how many there were and how many the product has. */
function checkRows(t: ValueTable, rows: Row[]) {
  const full = product(t), legal = full.filter((r) => r.bad <= 1).map((r) => r.row), clean = full.filter((r) => r.bad === 0).map((r) => r.row)
  for (const r of rows) {
    assert.deepEqual(Object.keys(r.classes).sort(), factorsOf(t).map((f) => f.name).sort())
    assert.ok(holds(t, r.classes), `breaks a constraint: ${JSON.stringify(r.classes)}`)
    const bad = badIn(t, r.classes)
    assert.ok(bad <= 1, `two invalid values: ${JSON.stringify(r.classes)}`)
    assert.equal(r.alone !== null, bad === 1)
  }
  assert.deepEqual(sorted(pairsIn(rows.map((r) => r.classes))), sorted(pairsIn(legal)), 'every pair of the legal product, and no other')
  assert.deepEqual(sorted(pairsIn(rows.filter((r) => !r.alone).map((r) => r.classes))), sorted(pairsIn(clean)), 'pairs that need no invalid value are tried without one')
  return { rows: rows.length, legal: legal.length }
}

/** A small generator with a seed, so that a failure can be repeated. */
function randomTable(seed: number): ValueTable {
  let s = seed * 2654435761 >>> 0
  const upTo = (n: number) => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return Math.floor(s / 2 ** 32 * n) }
  const fields = Array.from({ length: 1 + upTo(5) }, (_, f) => ({ field: `f${f}`, text: `Field ${f}`, classes: Array.from({ length: 1 + upTo(4) }, (_, c) => cls(`c${c}`, { valid: c === 0 || upTo(3) > 0 })) }))
  const environment = Array.from({ length: upTo(3) }, (_, i) => ({ condition: `e${i}`, text: `Condition ${i}`, source: 'docs' }))
  const all = factorsOf({ fields, environment, constraints: [] })
  const constraints = all.length < 2 ? [] : Array.from({ length: upTo(5) }, () => {
    const mixed = all.map((f) => ({ f, at: upTo(1000) })).sort((x, y) => x.at - y.at).map((x) => x.f), some = (f: typeof all[number]) => { const l = f.options.map((o) => o.name).filter(() => upTo(2) === 0); return l.length ? l : f.options[upTo(f.options.length)]!.name }
    const two = mixed.length > 2 && upTo(2) === 0
    return { if: Object.fromEntries(mixed.slice(0, two ? 2 : 1).map((f) => [f.name, some(f)])), then: { [mixed.at(-1)!.name]: some(mixed.at(-1)!) } }
  })
  return { fields, environment, constraints }
}

test('a table with many mistakes gets all of them in one error', () => {
  const broken = {
    fields: [
      { field: 'body', text: 'Text', classes: [cls('a'), cls('a', { value: 'other' }), cls('b', { value: 'value a' }), { class: 'c', valid: 'yes', source: '' }, cls('d', { changeOrder: 'send' })] },
      { field: 'body', text: 'Again', classes: [] }, { field: 'environment', text: 'x', classes: [cls('x', { valid: false })] },
    ],
    environment: [{ condition: 'normal', text: 'x', source: 'y' }],
    constraints: [{ if: { nobody: 'a' }, then: { body: ['a', 'z'] } }, { if: {}, then: { body: 'a' } }],
  }
  assert.throws(() => parseValueTable(JSON.stringify(broken), 'table.json'), (e: Error) => {
    for (const part of ['table.json has 14 problems', 'class a appears twice', 'same value as class a', 'class c: value is missing', 'class c: valid must be', 'class c: source is missing', 'unknown key "changeOrder"', 'field body appears twice',
      'at least one class', '"environment" is reserved', 'at least one valid class', '"normal" is reserved', 'unknown field "nobody"', 'unknown class "z"', 'constraints[1]: if must name']) assert.ok(e.message.includes(part), `${part}\n---\n${e.message}`)
    return true
  })
})
test('broken JSON, wrong shapes and contradicting constraints are told apart from a good table', () => {
  assert.throws(() => parseValueTable('{', 't'), /t is not valid JSON/)
  for (const x of [null, [], 'x', 1]) assert.equal(valueTableProblems(x).length, 1)
  assert.deepEqual(valueTableProblems({ fields: [null], environment: 1, constraints: [2] }).length, 3)
  assert.match(valueTableProblems({ fields: [] }).join(), /empty/)
  assert.deepEqual(valueTableProblems(messages), [])
  assert.deepEqual(parseValueTable(JSON.stringify(messages)), messages)
  const two = [{ field: 'a', text: 'a', classes: [cls('x')] }, { field: 'b', text: 'b', classes: [cls('x'), cls('y')] }]
  assert.match(valueTableProblems({ fields: two, constraints: [{ if: { a: 'x' }, then: { b: 'x' } }, { if: { a: 'x' }, then: { b: 'y' } }] }).join(), /contradict/)
})
test('messages: every possible pair, no forbidden one, at most one invalid value, fewer rows than the product', () => {
  const n = checkRows(messages, pairwise(messages).rows)
  assert.ok(n.rows < n.legal, `${n.rows} rows, product ${n.legal}`)
})
test('random tables: the rows and the lists of pairs agree with the full product', () => {
  let checked = 0, refused = 0, constrained = 0, weak = 0
  for (let seed = 1; seed <= 600; seed++) {
    const t = randomTable(seed), full = product(t)
    try {
      const possible = full.some((r) => r.bad <= 1)
      assert.equal(valueTableProblems(t).some((p) => p.includes('contradict')), !possible)
      if (!possible) { refused++; continue }
      const result = pairwise(t), legal = full.filter((r) => r.bad <= 1).map((r) => r.row)
      checkRows(t, result.rows)
      assert.deepEqual(sorted(result.pairs.map(text)), sorted(pairsIn(legal)))
      assert.deepEqual(sorted(result.pairs.filter((p) => p.clean).map(text)), sorted(pairsIn(full.filter((r) => r.bad === 0).map((r) => r.row))))
      const anywhere = pairsIn(full.map((r) => r.row))
      for (const p of result.impossible) assert.equal(p.why, anywhere.has(text(p)) ? 'one-invalid' : 'constraints')
      const f = factorsOf(t), total = f.reduce((n, a, i) => n + f.slice(i + 1).reduce((m, b) => m + a.options.length * b.options.length, 0), 0)
      assert.equal(result.pairs.length + result.impossible.length, total)
      const alive = new Set(legal.flatMap((r) => Object.entries(r).map(([k, v]) => `${k}=${v}`)))
      assert.deepEqual(sorted(result.neverUsed.map((v) => `${v.field}=${v.class}`)), sorted(f.flatMap((a) => a.options.map((o) => `${a.name}=${o.name}`)).filter((v) => !alive.has(v))))
      if (f.length === 1) assert.equal(result.rows.length, f[0]!.options.length)
      checked++; if (t.constraints.length) constrained++; if (result.pairs.some((p) => !p.clean && !badIn({ ...t, constraints: [] }, { ...result.rows[0]!.classes, [p.a.field]: p.a.class, [p.b.field]: p.b.class }))) weak++
    } catch (error) { throw new Error(`seed ${seed}: ${(error as Error).message}`) }
  }
  assert.ok(checked > 400 && constrained > 250 && refused > 0 && weak > 0, `checked ${checked}, with constraints ${constrained}, contradicting ${refused}, valid pairs that need an invalid value ${weak}`)
})
test('the same input gives the same bytes and is not changed', () => {
  const before = JSON.stringify([orders, messages])
  for (const run of [() => pairwise(messages), () => combineScenarios(orders, messages), () => combineScenarios(orders, messages, { limit: 4 })]) assert.equal(JSON.stringify(run()), JSON.stringify(run()))
  assert.equal(JSON.stringify([orders, messages]), before)
})
test('combining: no product, every pair and order is there, the order itself is kept', () => {
  const rows = pairwise(messages).rows, { scenarios, coverage } = combineScenarios(orders, messages)
  assert.ok(scenarios.length <= orders.length + rows.length)
  assert.equal(new Set(scenarios.map((s) => s.id)).size, scenarios.length)
  // Counted from the scenarios as they are written, not from the report.
  const written = scenarios.filter((s) => s.values.length).map((s) => ({ environment: 'normal', ...Object.fromEntries(s.values.map((v) => [v.field, v.class])) }) as Record<string, string>)
  assert.deepEqual(sorted(pairsIn(written)), sorted(pairsIn(product(messages).filter((r) => r.bad <= 1).map((r) => r.row))))
  for (const row of written) assert.ok(holds(messages, row) && badIn(messages, row) <= 1)
  assert.equal(coverage.pairs.covered, coverage.pairs.total)
  assert.deepEqual([coverage.pairs.missing, coverage.values.missing, coverage.orders.missing], [[], [], []])
  for (const o of orders) {
    const mine = scenarios.filter((s) => s.id === o.id || s.id.startsWith(`${o.id}+`))
    assert.ok(mine.some((s) => badIn(messages, { environment: 'normal', body: 'short', phone: 'mobile', when: 'now', ...Object.fromEntries(s.values.map((v) => [v.field, v.class])) }) === 0), `${o.id} only runs with an invalid value`)
    for (const s of mine) assert.deepEqual([s.steps, s.severity, s.expected[0], s.covers[0]], [o.steps, o.severity, o.expected[0], o.covers[0]])
  }
})
test('values that change the order go to orders with their step, accepted before refused', () => {
  const { scenarios, coverage } = combineScenarios(orders, messages)
  const having = (field: string, name: string) => scenarios.filter((s) => s.values.some((v) => v.field === field && v.class === name))
  for (const s of having('body', 'split')) assert.ok(s.steps.some((x) => x.step === 'send'), s.id)
  for (const s of having('when', 'later')) assert.ok(s.steps.some((x) => x.step === 'schedule' || x.step === 'send'), s.id)
  assert.ok(having('when', 'later').some((s) => s.steps.some((x) => x.step === 'schedule')))
  assert.match(having('body', 'split')[0]!.why, /goes out as two parts/)
  assert.deepEqual(coverage.changesOrder.map((c) => [c.class, c.steps, c.orders]), [['split', ['send'], 4], ['later', ['schedule'], 1]])
  const one: ValueTable = { fields: [messages.fields[0]!], environment: [], constraints: [] }
  const first = combineScenarios([orders[1]!, orders[4]!], one, { limit: 1 }).scenarios[0]!
  assert.ok(first.id.startsWith('e+') && first.values[0]!.class === 'split', `${first.id} ${first.values[0]?.class}`)
})
test('a value whose step does not exist is reported, not dropped', () => {
  const t = structuredClone(messages)
  t.fields[0]!.classes[2]!.changesOrder = 'resend: twice'
  const { scenarios, coverage } = combineScenarios(orders, t)
  assert.ok(scenarios.some((s) => s.values.some((v) => v.class === 'split')))
  assert.ok(coverage.notCovered.some((x) => x.includes('body=split') && x.includes('names no step')))
})
test('no expected result means a decision is needed; next to an invalid value only its own result counts', () => {
  const { scenarios, coverage } = combineScenarios(orders, messages)
  const own = (s: Scenario) => s.expected.slice(1)
  const broken = scenarios.find((s) => s.values.some((v) => v.class === 'broken'))!, past = scenarios.find((s) => s.values.some((v) => v.class === 'past'))!
  assert.deepEqual(own(broken).map((e) => e.from), ['decision-needed'])
  assert.match(own(broken)[0]!.text, /phone=broken/)
  assert.deepEqual(own(past), [{ text: 'refused', from: 'rule', rule: 'form' }])
  const down = scenarios.find((s) => s.values.some((v) => v.class === 'no-answer'))!
  assert.deepEqual([down.layers, own(down).map((e) => e.from)], [['order', 'data', 'environment'], ['decision-needed']])
  assert.deepEqual(coverage.decisions.map((d) => d.class), ['mobile', 'foreign', 'broken', 'now', 'later', 'no-answer'])
})
test('the limit holds, keeps severe orders first, and what it cuts is counted', () => {
  const all = combineScenarios(orders, messages)
  for (let limit = 1; limit <= all.scenarios.length + 1; limit++) {
    const { scenarios, coverage } = combineScenarios(orders, messages, { limit })
    assert.deepEqual(scenarios, all.scenarios.slice(0, limit))
    assert.equal(scenarios[0]!.severity, 'high')
    const found = pairsIn(scenarios.filter((s) => s.values.length).map((s) => ({ environment: 'normal', ...Object.fromEntries(s.values.map((v) => [v.field, v.class])) })))
    // A pair of ordinary values seen only next to an invalid one is still missing.
    for (const p of coverage.pairs.missing) assert.ok(p.clean || !found.has(text(p)))
    for (const p of all.coverage.pairs.missing.length ? [] : pairwise(messages).pairs) if (!coverage.pairs.missing.some((m) => text(m) === text(p))) assert.ok(found.has(text(p)))
    assert.equal(coverage.pairs.covered + coverage.pairs.missing.length, coverage.pairs.total)
    assert.equal(coverage.notCovered.some((x) => x.includes('because of the limit')), limit < all.scenarios.length)
  }
  for (const limit of [0, -1, 1.5, NaN]) assert.throws(() => combineScenarios(orders, messages, { limit }), /limit must be/)
})
test('unusable orders are refused; a table with only conditions works', () => {
  assert.throws(() => combineScenarios([], messages), /no order scenario/)
  assert.throws(() => combineScenarios([orders[0]!, orders[0]!], messages), /appears twice/)
  const { scenarios } = combineScenarios(orders, { fields: [], environment: messages.environment, constraints: [] })
  assert.equal(scenarios.length, orders.length + 2)
  assert.deepEqual(scenarios.filter((s) => s.values.length).map((s) => s.layers), [['order', 'environment'], ['order', 'environment']])
})
test('a realistic size stays small and quick', () => {
  const fields = Array.from({ length: 12 }, (_, f) => ({ field: `f${f}`, text: 'x', classes: Array.from({ length: 6 }, (_, c) => cls(`c${c}`, { valid: c < 4, ...(f === 0 && c === 1 ? { changesOrder: 'send: twice' } : {}) })) }))
  const t: ValueTable = { fields, environment: messages.environment, constraints: fields.slice(1).map((f, i) => ({ if: { [`f${i}`]: ['c0', 'c4'] }, then: { [f.field]: ['c1', 'c2', 'c5'] } })) }
  const many = Array.from({ length: 2000 }, (_, i) => order(`o${i}`, i % 9 ? 'medium' : 'high', 'open', i % 2 ? 'send' : 'close'))
  const start = performance.now(), { scenarios, coverage } = combineScenarios(many, t, { limit: 500 }), ms = performance.now() - start
  assert.equal(scenarios.length, 500)
  assert.equal(coverage.pairs.missing.length, 0)
  assert.ok(ms < 20_000, `${Math.round(ms)} ms`)
})
