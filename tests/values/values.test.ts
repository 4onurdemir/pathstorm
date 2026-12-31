/** The value layer. Coverage is checked against a plain count over the full product, which shares no code with the generator. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { combineScenarios, KINDS, pairwise, parseValueTable, valueTableProblems, type Row, type Scenario, type ValueTable } from '../../src/values/index.ts'

const cls = (name: string, more: object = {}) => ({ class: name, value: `value ${name}`, valid: true, source: 'form', ...more })
const messages: ValueTable = {
  fields: [
    { field: 'body', text: 'Message text (SMS)', at: ['send', 'take'], ordinary: 'short', classes: [
      cls('max', { value: 'a'.repeat(160), expected: 'one part' }), cls('short', { value: 'hi', expected: 'one part' }),
      cls('split [161]', { value: 'a'.repeat(161), expected: 'two parts', changesOrder: 'sent, failed: one receipt per part' }),
      cls('empty', { value: '', valid: false, expected: 'refused', at: ['take'] })] },
    { field: 'phone', text: 'Number', at: ['take'], classes: [cls('mobile'), cls('same number', { value: 'value mobile' }), cls('broken', { valid: false, expected: 'decision-needed', note: 'Ask or refuse?' })] },
    { field: 'kind', text: 'Kind', at: ['send'], with: ['approval'], classes: [cls('text', { expected: 'goes' }), cls('template', { expected: 'goes if approved' })] },
    { field: 'approval', text: 'Approval', at: ['send'], classes: [cls('yes', { expected: 'goes' }), cls('paused', { valid: false, expected: 'held' }), cls('flagged', { expected: 'goes with a warning' })] },
    { field: 'stopword', text: 'Stop word', at: ['stop'], classes: [cls('STOP', { expected: 'no more messages', changesOrder: 'take > stop > send: too late for the queue' })] },
    { field: 'signature', text: 'Signature', classes: [cls('good'), cls('bad', { valid: false, expected: 'ignored' })] },
  ],
  environment: [{ condition: 'no-answer', text: 'The provider does not answer.', at: ['send'], source: 'docs' }, { condition: 'archive-down', text: 'The archive is down.', at: ['archive'], source: 'docs', expected: 'kept' }],
  constraints: [{ if: { approval: ['paused', 'flagged'] }, then: { kind: 'template' } }],
}
const order = (id: string, severity: Scenario['severity'], ...steps: string[]): Scenario => ({
  id, title: `Order ${id}`, layers: ['order'], severity, values: [], why: `why ${id}`, covers: [`order:${id}`],
  steps: steps.map((s) => ({ step: s.replace('!', ''), actor: 'user', text: s, result: s.startsWith('!') ? 'refused' : 'accepted' })),
  expected: [{ text: 'never sent twice', from: 'rule', rule: 'R1' }],
})
const orders = [order('a', 'high', 'take', 'send', 'send'), order('b', 'medium', 'take', 'send', 'sent', 'sent'), order('c', 'low', 'take', 'send', 'sent'), order('d', 'medium', 'take', 'stop', 'send'), order('e', 'medium', 'stop', 'take', 'send'), order('f', 'medium', 'take', 'send', 'failed', '!failed')]
const refs = (list: { field: string; class: string }[]) => list.map((v) => `${v.field}=${v.class}`)
const having = (list: Scenario[], ...wanted: string[]) => list.filter((s) => wanted.every((x) => refs(s.values).includes(x)))
const steps = (s: Scenario) => s.steps.map((x) => x.step).join(' ')

// ---- Independent count: every row of the full product, filtered by the rules as they are written in the table.
type Full = Record<string, string>
const listed = (wanted: string | string[], name: string) => typeof wanted === 'string' ? wanted === name : wanted.includes(name)
const factorsOf = (t: ValueTable) => [
  ...t.fields.map((f) => ({ name: f.field, ordinary: f.ordinary ?? f.classes.find((c) => c.valid)!.class, options: f.classes.map((c) => ({ name: c.class, bad: !c.valid })) })),
  ...(t.environment.length ? [{ name: 'environment', ordinary: 'normal', options: [{ name: 'normal', bad: false }, ...t.environment.map((c) => ({ name: c.condition, bad: true }))] }] : []),
]
const holds = (t: ValueTable, row: Full) => t.constraints.every((c) => Object.entries(c.if).some(([f, x]) => !listed(x, row[f]!)) || Object.entries(c.then).every(([f, x]) => listed(x, row[f]!)))
const badIn = (t: ValueTable, row: Full) => factorsOf(t).filter((f) => f.options.find((o) => o.name === row[f.name])!.bad).length
const unusual = (t: ValueTable, row: Full) => factorsOf(t).filter((f) => row[f.name] !== f.ordinary).map((f) => `${f.name}=${row[f.name]}`)
function product(t: ValueTable): { row: Full; bad: number }[] {
  let all: { row: Full; bad: number }[] = [{ row: {}, bad: 0 }]
  for (const f of factorsOf(t)) all = all.flatMap((r) => f.options.map((o) => ({ row: { ...r.row, [f.name]: o.name }, bad: r.bad + (o.bad ? 1 : 0) })))
  return all.filter((r) => holds(t, r.row))
}
const key = (...x: string[]) => x.sort().join(' & ')
/** The pairs that should be tried, straight from the words of the table. */
function linkedIn(t: ValueTable): [string, string][] {
  const out = new Map<string, [string, string]>(), names = new Map(factorsOf(t).map((f) => [f.name, f.options.map((o) => o.name)]))
  const add = (f: string, a: string, g: string, b: string) => { const p: [string, string] = [`${f}=${a}`, `${g}=${b}`]; if (!p.includes('environment=normal')) out.set(key(...p), p) }
  for (const f of t.fields) for (const g of f.with ?? []) for (const a of names.get(f.field)!) for (const b of names.get(g)!) add(f.field, a, g, b)
  for (const c of t.constraints) for (const [f, x] of Object.entries(c.if)) for (const [g, y] of Object.entries(c.then)) for (const a of [x].flat()) for (const b of [y].flat()) add(f, a, g, b)
  return [...out.values()]
}
/** Whether these can be together in one row of at most three values, the rest being ordinary: 'clean', 'bad' (next to an invalid one) or null. */
function possible(t: ValueTable, full: ReturnType<typeof product>, wanted: string[]): 'clean' | 'bad' | null {
  const fits = full.filter((r) => r.bad <= 1 && wanted.every((x) => { const [f, c] = x.split('='); return r.row[f!] === c }) && new Set([...unusual(t, r.row), ...wanted]).size <= 3)
  return fits.some((r) => r.bad === 0) ? 'clean' : fits.length ? 'bad' : null
}
function checkRows(t: ValueTable, rows: Pick<Row, 'values' | 'alone'>[], full = product(t)) {
  const normal = Object.fromEntries(factorsOf(t).map((f) => [f.name, f.ordinary])), seen = new Set<string>(), clean = new Set<string>()
  for (const r of rows) {
    const row = { ...normal, ...Object.fromEntries(r.values.map((v) => [v.field, v.class])) }, bad = badIn(t, row), text = JSON.stringify(r)
    assert.ok(r.values.length >= 1 && r.values.length <= 3 && new Set(r.values.map((v) => v.field)).size === r.values.length, text)
    // What is not mentioned is ordinary, so a reader can run the row as it stands.
    assert.ok(holds(t, row), `breaks a constraint: ${text}`)
    assert.ok(bad <= 1, `two invalid values: ${text}`)
    assert.equal(r.alone !== null, bad === 1, text)
    const names = refs(r.values)
    names.forEach((a, i) => { for (const b of [a, ...names.slice(i + 1)]) { const k = a === b ? a : key(a, b); seen.add(k); if (!bad) clean.add(k) } })
  }
  const singles = factorsOf(t).flatMap((f) => f.options.map((o) => `${f.name}=${o.name}`)).filter((x) => x !== 'environment=normal')
  for (const wanted of [...singles.map((x) => [x]), ...linkedIn(t)]) {
    const how = possible(t, full, wanted), k = key(...wanted)
    if (how === null) assert.ok(!seen.has(k), `${k} should not be possible`)
    else assert.ok((how === 'clean' ? clean : seen).has(k), `${k} (${how}) is not tried`)
  }
}
/** A small generator with a seed, so that a failure can be repeated. */
function randomTable(seed: number): ValueTable {
  let s = seed * 2654435761 >>> 0
  const upTo = (n: number) => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return Math.floor(s / 2 ** 32 * n) }
  const count = 1 + upTo(5)
  const fields = Array.from({ length: count }, (_, f) => {
    const classes = Array.from({ length: 1 + upTo(4) }, (_, c) => cls(`c${c}`, { valid: c === 0 || upTo(3) > 0 })), last = classes.filter((c) => c.valid).at(-1)!.class
    return { field: `f${f}`, text: `Field ${f}`, classes, ...(count > 1 && upTo(2) ? { with: [`f${(f + 1 + upTo(count - 1)) % count}`] } : {}), ...(upTo(3) === 0 ? { ordinary: last } : {}) }
  })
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
      { field: 'body', text: 'Text', at: [], with: ['body', 'nothing'], ordinary: 'c', classes: [cls('a', { at: 'send' }), cls('a', { value: 'other' }), { class: 'c', valid: 'yes', source: '' }, cls('d', { changeOrder: 'send', note: 'fine' })] },
      { field: 'body', text: 'Again', classes: [] }, { field: 'environment', text: 'x', classes: [cls('x', { valid: false })] },
    ],
    environment: [{ condition: 'normal', text: 'x', source: 'y' }],
    constraints: [{ if: { nobody: 'a' }, then: { body: ['a', 'z'] } }, { if: {}, then: { body: 'a' } }],
  }
  assert.throws(() => parseValueTable(JSON.stringify(broken), 'table.json'), (e: Error) => {
    for (const part of ['table.json has 18 problems', 'class a appears twice', 'class a: at must be a list', 'field body: at is empty', 'with names the field itself', 'unknown field "nothing"', 'ordinary must name', 'class c: value is missing', 'class c: valid must be', 'class c: source is missing', 'unknown key "changeOrder"', 'field body appears twice',
      'at least one class', '"environment" is reserved', 'at least one valid class', '"normal" is reserved', 'unknown field "nobody"', 'unknown class "z"', 'constraints[1]: if must name']) assert.ok(e.message.includes(part), `${part}\n---\n${e.message}`)
    return true
  })
})
test('broken JSON, wrong shapes and contradicting constraints are told apart from a good table', () => {
  assert.throws(() => parseValueTable('{', 't'), /t is not valid JSON/)
  for (const x of [null, [], 'x', 1]) assert.equal(valueTableProblems(x).length, 1)
  assert.equal(valueTableProblems({ fields: [null], environment: 1, constraints: [2] }).length, 3)
  assert.match(valueTableProblems({ fields: [] }).join(), /empty/)
  // Notes, and the same value under two names, are fine.
  assert.deepEqual(valueTableProblems(messages), [])
  assert.deepEqual(parseValueTable(JSON.stringify(messages)), messages)
  const two = [{ field: 'a', text: 'a', classes: [cls('x')] }, { field: 'b', text: 'b', classes: [cls('x'), cls('y')] }]
  assert.match(valueTableProblems({ fields: two, constraints: [{ if: { a: 'x' }, then: { b: 'x' } }, { if: { a: 'x' }, then: { b: 'y' } }] }).join(), /contradict/)
})
test('only linked fields are paired; the others vary one at a time', () => {
  const { rows, pairs, impossible } = pairwise(messages)
  checkRows(messages, rows)
  assert.deepEqual([...new Set(pairs.map((p) => `${p.a.field} ${p.b.field}`))], ['kind approval'])
  for (const r of rows) if (r.values.some((v) => v.field === 'body')) assert.equal(r.values.length, 1)
  assert.deepEqual(impossible.map((p) => `${p.a.class} ${p.b.class} ${p.why}`), ['text paused constraints', 'text flagged constraints'])
})
test('a third value joins a pair if it saves a row, but does not bring a second change of the order', () => {
  const field = (name: string, more: object, ...link: string[]) => ({ field: name, text: name, with: link, classes: [cls('x', more)] })
  const three = (more: object) => pairwise({ fields: [field('a', { changesOrder: 'send: a' }, 'b', 'c'), field('b', {}, 'c'), field('c', more)], environment: [], constraints: [] }).rows.map((x) => x.values.length)
  assert.deepEqual([three({}), three({ changesOrder: 'send: c' })], [[3], [2, 3]])
})
test('random tables: rows and lists of pairs agree with the full product', () => {
  let checked = 0, refused = 0, constrained = 0, linked = 0, next = 0, many = 0
  for (let seed = 1; seed <= 800; seed++) {
    const t = randomTable(seed), full = product(t)
    try {
      const any = full.some((r) => r.bad <= 1)
      assert.equal(valueTableProblems(t).some((p) => p.includes('contradict')), !any)
      if (!any) { refused++; continue }
      const result = pairwise(t), expected = linkedIn(t)
      checkRows(t, result.rows, full)
      assert.deepEqual(result.pairs.map((p) => key(...refs([p.a, p.b]))).sort(), expected.filter((p) => possible(t, full, p)).map((p) => key(...p)).sort())
      for (const p of result.pairs) { const how = possible(t, full, refs([p.a, p.b])); assert.equal(p.clean, how === 'clean'); if (how === 'bad' && !refs([p.a, p.b]).some((x) => factorsOf(t).some((f) => f.options.some((o) => o.bad && x === `${f.name}=${o.name}`)))) next++ }
      assert.equal(result.pairs.length + result.impossible.length, expected.length)
      for (const p of result.impossible) {
        const both = full.filter((r) => [p.a, p.b].every((v) => r.row[v.field] === v.class))
        assert.equal(p.why, both.length === 0 ? 'constraints' : both.some((r) => r.bad <= 1) ? 'too-many' : 'one-invalid')
        if (p.why === 'too-many') many++
      }
      const singles = factorsOf(t).flatMap((f) => f.options.map((o) => `${f.name}=${o.name}`)).filter((x) => x !== 'environment=normal')
      assert.deepEqual(refs(result.neverUsed).sort(), singles.filter((x) => !possible(t, full, [x])).sort())
      checked++; if (t.constraints.length) constrained++; if (expected.length) linked++
    } catch (error) { throw new Error(`seed ${seed}: ${(error as Error).message}`) }
  }
  assert.ok(checked > 500 && constrained > 300 && linked > 400 && refused > 0 && next > 0 && many > 0, JSON.stringify({ checked, constrained, linked, refused, next, many }))
})
test('the same input gives the same bytes and is not changed', () => {
  const start = JSON.stringify([orders, messages])
  for (const run of [() => pairwise(messages), () => combineScenarios(orders, messages), () => combineScenarios(orders, messages, { limit: 7, lang: 'tr' })]) assert.equal(JSON.stringify(run()), JSON.stringify(run()))
  assert.equal(JSON.stringify([orders, messages]), start)
})
test('combining: the orders stay as they are, one more scenario per row, everything written is covered', () => {
  const { rows } = pairwise(messages), { scenarios, coverage } = combineScenarios(orders, messages)
  assert.equal(scenarios.length, orders.length + rows.length)
  assert.equal(new Set(scenarios.map((s) => s.id)).size, scenarios.length)
  for (const o of orders) assert.deepEqual(scenarios.find((s) => s.id === o.id), o)
  // Counted from the scenarios as they are written, not from the report.
  const bad = (v: { field: string; class: string }) => v.field === 'environment' || !messages.fields.find((f) => f.field === v.field)!.classes.find((c) => c.class === v.class)!.valid
  checkRows(messages, scenarios.filter((s) => s.values.length).map((s) => ({ values: s.values, alone: s.values.find(bad) ?? null })))
  assert.deepEqual([coverage.pairs.missing, coverage.values.missing, coverage.orders.missing], [[], [], []])
})
test('a value goes only where its step is, by the shortest way, and the scenario ends there', () => {
  const { scenarios } = combineScenarios(orders, messages), at = (...x: string[]) => having(scenarios, ...x).map(steps)
  assert.deepEqual(at('body=max'), ['take send'])
  assert.deepEqual(at('body=empty'), ['take'], 'the class has a step of its own')
  assert.deepEqual(at('phone=broken'), ['take'])
  assert.deepEqual(at('environment=no-answer'), ['take send'])
  assert.deepEqual(having(scenarios, 'environment=no-answer')[0]!.layers, ['order', 'environment'])
})
test('a value that changes the order gets a whole order about that step; `a > b` asks for both in this order', () => {
  const { scenarios, coverage } = combineScenarios(orders, messages), split = having(scenarios, 'body=split [161]'), stop = having(scenarios, 'stopword=STOP')
  assert.deepEqual([split.map(steps), stop.map(steps)], [['take send sent'], ['take stop send']])
  assert.match(split[0]!.why, /Same steps as c.*changes the order: one receipt per part/)
  assert.deepEqual(split[0]!.expected.map((e) => e.text), ['two parts', 'never sent twice'])
  assert.deepEqual(split[0]!.covers.slice(0, 2), ['order:c', 'value:body=split [161]'])
  assert.deepEqual(coverage.changesOrder.map((c) => [c.class, c.steps, c.orders, c.tried]), [['split [161]', ['sent', 'failed'], 3, 1], ['STOP', ['take > stop > send'], 1, 1]])
  // The next value of the same field takes another order.
  const t = structuredClone(messages)
  t.fields[0]!.classes[0]!.changesOrder = 'sent: later'
  const both = combineScenarios(orders, t).scenarios
  // Every order here goes on after `take` and is about something later, so none of them is taken whole.
  t.fields[1]!.classes[0]!.changesOrder = 'take: twice'
  assert.deepEqual(having(combineScenarios(orders.slice(0, 3), t).scenarios, 'phone=mobile').map(steps), ['take'])
  assert.deepEqual([...having(both, 'body=max'), ...having(both, 'body=split [161]')].map(steps).sort(), ['take send sent', 'take send sent sent'])
})
test('an unknown step or an order that no scenario has is reported, and the value is still tried', () => {
  const t = structuredClone(messages)
  t.fields[0]!.classes[2]!.changesOrder = 'resend: twice'
  t.fields[4]!.classes[0]!.changesOrder = 'sent > stop: too late'
  const { scenarios, coverage } = combineScenarios(orders, t)
  assert.deepEqual([having(scenarios, 'body=split [161]').map(steps), having(scenarios, 'stopword=STOP').map(steps)], [['take send'], ['stop']])
  assert.ok(coverage.notCovered.some((x) => x.includes('split') && x.includes('names no step')))
  assert.ok(coverage.notCovered.some((x) => x.includes('STOP') && x.includes('sent > stop')))
})
test('a value without a step is not spread around: one step, no order, and it is said', () => {
  const { scenarios, coverage } = combineScenarios(orders, messages), [bad] = having(scenarios, 'signature=bad')
  assert.deepEqual([bad!.layers, bad!.steps.map((s) => s.step)], [['data'], ['data:signature']])
  assert.match(bad!.title, /^Data only/)
  assert.deepEqual(coverage.withoutStep.map((v) => [v.class, v.lost]), [['good', false], ['bad', false], ['archive-down', true]])
  assert.ok(coverage.notCovered.some((x) => x.includes('Not tied to a step') && x.includes('Signature (2)')))
})
test('expected results: decisions stay open, an invalid value hides its neighbours, a forced value adds none', () => {
  const { scenarios, coverage } = combineScenarios(orders, messages), own = (...x: string[]) => having(scenarios, ...x)[0]!.expected
  assert.deepEqual(own('phone=broken').map((e) => e.from), ['decision-needed'])
  assert.match(own('phone=broken')[0]!.text, /Number: broken.*Ask or refuse\?/)
  assert.deepEqual(own('approval=paused', 'kind=template'), [{ text: 'held', from: 'rule', rule: 'form' }])
  assert.deepEqual(own('approval=flagged', 'kind=template').map((e) => e.text), ['goes with a warning'])
  assert.deepEqual(own('approval=yes', 'kind=template').map((e) => e.text), ['goes if approved', 'goes'])
  assert.deepEqual(refs(coverage.decisions), ['phone=mobile', 'phone=same number', 'phone=broken', 'signature=good', 'environment=no-answer'])
})
test('the limit holds, severe orders come first, and no kind is pushed out by another', () => {
  const all = combineScenarios(orders, messages), ids = new Set(all.scenarios.map((s) => s.id))
  for (let limit = 1; limit <= all.scenarios.length + 1; limit++) {
    const { scenarios, coverage } = combineScenarios(orders, messages, { limit })
    assert.equal(scenarios.length, Math.min(limit, all.scenarios.length))
    assert.ok(scenarios.every((s) => ids.has(s.id)))
    assert.equal(scenarios[0]!.id, 'a')
    if (limit >= KINDS.length) for (const k of KINDS) assert.ok(coverage.kinds[k].kept > 0, `limit ${limit}: no ${k}`)
    // Every value here can be tried without an invalid one beside it, so a valid one counts only there.
    const bad = (v: { field: string; class: string }) => v.field === 'environment' || !messages.fields.find((f) => f.field === v.field)!.classes.find((c) => c.class === v.class)!.valid
    const seen = new Set(scenarios.flatMap((s) => refs(s.values.filter((v) => bad(v) || !s.values.some(bad)))))
    const every = [...messages.fields.flatMap((f) => f.classes.map((c) => `${f.field}=${c.class}`)), ...messages.environment.map((c) => `environment=${c.condition}`)]
    assert.deepEqual(refs(coverage.values.missing), every.filter((v) => !seen.has(v)))
    assert.equal(coverage.values.covered + coverage.values.missing.length, coverage.values.total)
    assert.equal(coverage.notCovered.some((x) => x.includes('because of the limit')), limit < all.scenarios.length)
  }
  const many = Array.from({ length: 300 }, (_, i) => order(`h${i}`, 'high', 'take', 'send')), { kinds } = combineScenarios([...orders, ...many], messages, { limit: 100 }).coverage
  assert.ok(kinds.severe.kept > 60 && kinds.value.kept >= 10 && kinds.changes.kept === 2, JSON.stringify(kinds))
  for (const limit of [0, -1, 1.5, NaN]) assert.throws(() => combineScenarios(orders, messages, { limit }), /limit must be/)
})
test('Turkish and English say the same things', () => {
  const en = combineScenarios(orders, messages), tr = combineScenarios(orders, messages, { lang: 'tr' })
  assert.deepEqual(tr.scenarios.map((s) => [s.id, steps(s), s.values]), en.scenarios.map((s) => [s.id, steps(s), s.values]))
  assert.equal(tr.coverage.notCovered.length, en.coverage.notCovered.length)
  tr.coverage.notCovered.forEach((x, i) => assert.notEqual(x, en.coverage.notCovered[i]))
  assert.match(having(tr.scenarios, 'signature=bad')[0]!.title, /^Yalnız veri/)
  for (const s of tr.scenarios.filter((x) => x.values.length)) assert.doesNotMatch(s.why, /\b(Tries|The steps|Same steps|changes the order)\b/)
})
test('unusable orders are refused; a table with only conditions works', () => {
  assert.throws(() => combineScenarios([], messages), /no order scenario/)
  assert.throws(() => combineScenarios([orders[0]!, orders[0]!], messages), /appears twice/)
  const { scenarios } = combineScenarios(orders, { fields: [], environment: messages.environment, constraints: [] })
  assert.deepEqual(scenarios.filter((s) => s.values.length).map((s) => s.layers), [['order', 'environment'], ['environment']])
})
test('a realistic size stays quick', () => {
  const fields = Array.from({ length: 14 }, (_, f) => ({ field: `f${f}`, text: 'x', at: ['send'], with: f ? [`f${f - 1}`] : [], classes: Array.from({ length: 12 }, (_, c) => cls(`c${c}`, { valid: c < 8, ...(f === 0 && c === 1 ? { changesOrder: 'send: twice' } : {}) })) }))
  const many = Array.from({ length: 2000 }, (_, i) => order(`o${i}`, i % 9 ? 'medium' : 'high', 'take', i % 2 ? 'send' : 'stop'))
  const start = performance.now(), { scenarios } = combineScenarios(many, { fields, environment: messages.environment, constraints: [{ if: { f3: ['c1', 'c2'] }, then: { f4: ['c1', 'c2'] } }] }, { limit: 500 }), ms = performance.now() - start
  assert.equal(scenarios.length, 500)
  assert.ok(ms < 20_000, `${Math.round(ms)} ms`)
  console.log(`# ${Math.round(ms)} ms`)
})
