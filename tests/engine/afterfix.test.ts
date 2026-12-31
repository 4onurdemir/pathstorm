/** The same order of steps on the map with the fix. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import type { MapDoc, Result } from '../../src/contract.ts'
import { exploreMap } from '../../src/engine/explore.ts'
import { doc, explore, source } from './helpers.ts'

const planned = (map: MapDoc, id: string, label: string) => { map.safeguards = map.safeguards.filter((s) => s.id !== 'once'); map.safeguards.push({ id, label, refs: [], planned: true }); return map }
const world = 'pub honest: bool, pub agains: u8, pub fix: bool'
const switches = 'honest: k.assumption("honest"), agains: k.bound("agains"), fix: k.planned("fix")'
const finding = (r: Result, rule: string) => r.findings.find((f) => f.ruleId === rule)!

test('a fix that refuses the step: the order stops there, and the fix is named', async () => {
  const r = await explore(planned(doc(), 'fix', 'Pays only once'), source({ world, switches, pay: '    if s.paid >= (if w.fix { 1 } else { 3 }) { return .No }\n    s.paid += 1\n    .Yes' }), { tables: false })
  const a = finding(r, 'paid_once').afterFix!
  assert.deepEqual(a.path.map((p) => [p.step, p.state.paid]), [['pay', 1]])
  assert.deepEqual(a.refused, { step: 'pay', actor: 'shop', label: 'Step pay' })
  assert.deepEqual(a.instead.map((m) => m.step), ['ship'])
  assert.deepEqual([a.because, a.breaks, a.replaced, a.differs], [['Pays only once'], [], undefined, undefined])
})

test('a fix that lets the step pass without harm: the whole order runs and ends differently', async () => {
  const r = await explore(planned(doc(), 'fix', 'Second payment is ignored'), source({
    world, switches, fields: ', pub ignored: u8', startFields: ', ignored: 0',
    pay: '    if s.paid + s.ignored >= 3 { return .No }\n    if w.fix && s.paid == 1 { s.ignored += 1 } else { s.paid += 1 }\n    .Yes',
  }), { tables: false })
  const a = finding(r, 'paid_once').afterFix!
  assert.deepEqual([a.refused, a.instead, a.path.length], [null, [], 2])
  assert.deepEqual(a.differs, { index: 1, fields: ['paid'] })
  assert.deepEqual([a.because, a.breaks], [['Second payment is ignored'], []])
})

test('a fix that only moves the bug: the same order now breaks another rule, and it says so', async () => {
  const map = planned(doc(), 'fix', 'Shipping replaces the second payment')
  const r = await explore(map, source({
    world, switches,
    pay: '    if s.paid >= 3 { return .No }\n    if w.fix && s.paid == 1 {\n        s.paid = 0\n        s.shipped = true\n    } else {\n        s.paid += 1\n    }\n    .Yes',
  }), { tables: false })
  const a = finding(r, 'paid_once').afterFix!
  assert.deepEqual(a.path.map((p) => p.step), ['pay', 'pay'])
  assert.deepEqual([a.refused, a.breaks], [null, ['shipped_is_paid']])
  assert.equal(r.explorations[1].verdict, 'POSSIBLE_BUG')
  assert.equal(finding(r, 'shipped_is_paid').afterFix, undefined, 'a bug that only the fix brings has no order from before')
})

test('a fix that replaces the step: the order does not exist any more, and none is made up', async () => {
  const map = planned(doc({}, ['pay_first']), 'fix', 'Payment through the new door')
  map.steps[0].only = 'before'
  map.steps[3].only = 'after'
  map.rules[0].allowedAfter = ['pay_first']
  map.rules[1].allowedAfter = ['pay_first', 'ship']
  const r = await explore(map, source({
    world, switches, pay: '    if w.fix || s.paid >= 3 { return .No }\n    s.paid += 1\n    .Yes',
    extraSteps: ['pay_first'], extra: 'fn pay_first(mut s: State, w: World) -> kit.Did {\n    if !w.fix || s.paid >= 1 { return .No }\n    s.paid += 1\n    .Yes\n}',
  }), { tables: false })
  const a = finding(r, 'paid_once').afterFix!
  assert.deepEqual([a.path, a.refused?.step, a.replaced], [[], 'pay', true])
  assert.deepEqual(a.instead.map((m) => m.step), ['pay_first'])
})

test('no room left on the map is not told as a refusal', async () => {
  const map = planned(doc(), 'fix', 'Asks twice')
  map.rules[0] = { ...map.rules[0], allowed: ['pay'], forbidden: ['pay', 'ship', 'again', 'again'] }
  const r = await explore(map, source({
    world, switches, pay: '    if s.paid >= 1 { return .No }\n    s.paid += 1\n    .Yes', rules: `kit.rule("paid_once", { s => s.asked == 2 }),
        kit.rule_when("shipped_is_paid", { s => s.shipped }, { s => s.shipped && s.paid == 0 })`,
    again: '    if !s.shipped { return .No }\n    if s.asked >= (if w.fix { 1 } else { w.agains }) { return .Full("agains") }\n    s.asked += 1\n    .Yes',
  }), { tables: false })
  assert.equal(finding(r, 'paid_once').afterFix, undefined)
})

test('from several start states the same one is walked again; without a fix nothing is claimed', async () => {
  const blood = source({ world, switches, pay: '    if s.paid >= (if w.fix { 1 } else { 3 }) { return .No }\n    s.paid += 1\n    .Yes' })
    .replace('[State { paid: 0, shipped: false, asked: 0 }]', '[State { paid: 0, shipped: false, asked: 0 }, State { paid: 0, shipped: false, asked: 0 }, State { paid: 1, shipped: true, asked: 0 }]')
  const r = await explore(planned(doc(), 'fix', 'x'), blood, { tables: false }), f = finding(r, 'paid_once')
  assert.equal(r.explorations[0].rules[0].start?.shipped, true, 'the shortest way begins at the last start state')
  assert.deepEqual([f.path.length, f.afterFix!.path, f.afterFix!.refused?.step], [1, [], 'pay'])
  assert.equal((await explore(planned(doc(), 'fix', 'x'), blood, { tables: false, after: [] })).findings[0].afterFix, undefined)
})

/** Every state on the walked order stands in the sample, at the right depth or above it, with real links to the start. */
function drawn(r: Result) {
  const nodes = new Map(r.explorations[1].sample.nodes.map((n) => [n.id, n])), whole = r.explorations[1].sample
  for (const f of r.findings.filter((x) => x.afterFix)) {
    const { path, nodes: ids } = f.afterFix!
    assert.equal(ids?.length, path.length + 1, f.id)
    assert.equal(nodes.get(ids![0])?.parent, null)
    ids!.forEach((id, i) => {
      const n = nodes.get(id)
      assert.ok(n && n.depth <= i, `${f.id}: state ${id} after ${i} steps`)
      for (let at = n!; at.parent !== null; at = nodes.get(at.parent)!) assert.ok(nodes.has(at.parent), 'the way to the start is whole')
      // Two different states never share a place, and a place never stands for two.
      if (i > 0) assert.equal(id === ids![i - 1], path[i - 1].changed.length === 0)
    })
  }
  return whole
}

test('the picture with the fix holds every state of the walked order, however small it is', async () => {
  const dir = join(import.meta.dirname, '../../examples/file-upload')
  const r = await exploreMap(dir, { withoutApproval: true, runDir: null, sample: 10, tables: false })
  assert.equal(r.findings.filter((f) => f.afterFix).length, 2)
  assert.ok(drawn(r).nodes.length < r.explorations[1].states)
})

for (const file of ['file-upload/result.json', 'file-upload/result-story.json', 'double-charge/result.json', 'double-charge/result-first-fix.json', 'update-script/result.json']) {
  test(`${file}: every bug of the code as it is tells what the same order does with the fix`, () => {
    const r = JSON.parse(readFileSync(join(import.meta.dirname, '../../examples', file), 'utf8')) as Result
    const old = r.explorations[0].rules.filter((x) => x.path).map((x) => x.id)
    drawn(r)
    for (const f of r.findings.filter((x) => old.includes(x.ruleId))) assert.ok(f.afterFix!.refused || f.afterFix!.differs, f.id)
  })
}
