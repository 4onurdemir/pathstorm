/** One planted fault per gate. Each must be caught by its own gate; the sound twin is in known.test.ts. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { GateCode, MapDoc, Verdict } from '../../src/contract.ts'
import { codes, doc, explore, source, type Pieces } from './helpers.ts'

async function caught(verdict: Verdict, gate: GateCode, change: Partial<Pieces>, map: MapDoc = doc()) {
  const e = (await explore(map, source(change), { tables: false })).explorations[0]
  assert.equal(e.verdict, verdict, e.reason)
  assert.deepEqual(codes(e), [gate], e.reason)
  return e
}

test('a step that is never possible', async () => {
  const e = await caught('UNDECIDED', 'step-never-changes', { extraSteps: ['refund'], extra: 'fn refund(mut _s: State, _w: World) -> kit.Did { .No }' }, doc({}, ['refund']))
  assert.deepEqual(e.gates![0].ids, ['refund'])
})

test('a step that happens but changes nothing', async () => {
  await caught('UNDECIDED', 'step-never-changes', { extraSteps: ['log'], extra: 'fn log(mut _s: State, _w: World) -> kit.Did { .Yes }' }, doc({}, ['log']))
})

test('the same step with a written reason passes', async () => {
  const map = doc({}, ['log'])
  map.steps[3].offReason = 'writes a log line only'
  const e = (await explore(map, source({ extraSteps: ['log'], extra: 'fn log(mut _s: State, _w: World) -> kit.Did { .Yes }' }))).explorations[0]
  assert.equal(e.verdict, 'NO_BUG_PATH', e.reason)
})

test('a condition that never occurs', async () => {
  // Fails only once the assumption is off, so its forbidden example works; in the real run it never speaks.
  const e = await caught('UNDECIDED', 'when-never-true', { rules: `kit.rule("paid_once", { s => s.paid > 1 }),
        kit.rule_when("shipped_is_paid", { s => s.shipped && s.paid == 0 }, { s => s.shipped && s.paid == 0 })` })
  assert.deepEqual(e.rules.map((r) => [r.outcome, r.whenSeen]), [['held', null], ['untested', false]])
})

test('a rule that cannot fail', async () => {
  const e = await caught('UNDECIDED', 'rule-cannot-fail', { rules: `kit.rule("paid_once", { _s => false }),
        kit.rule_when("shipped_is_paid", { s => s.shipped }, { s => s.shipped && s.paid == 0 })` })
  assert.deepEqual(e.rules.map((r) => r.outcome), ['untested', 'held'])
})

test('a bound that cuts silently', async () => {
  await caught('UNDECIDED', 'silent-bound', { again: `    if !s.shipped || s.asked >= w.agains { return .No }
    s.asked += 1
    .Yes` })
})

test('a stuck check that calls everything finished', async () => {
  await caught('UNDECIDED', 'stuck-check-empty', { done: 's.paid < 200' })
})

test('unfinished work that only a full bound could move', async () => {
  await caught('UNDECIDED', 'stuck-at-bound', { done: 's.shipped && s.asked > 5' })
})

test('stuck work: only steps without effect are left', async () => {
  const map = doc({}, ['look', 'lose'])
  map.steps[3].offReason = 'reading changes nothing'
  const e = (await explore(map, source({
    fields: ', pub lost: bool', startFields: ', lost: false',
    pay: '    if s.lost || (s.paid >= 1 && w.once) { return .No }\n    if s.paid >= 3 { return .No }\n    s.paid += 1\n    .Yes',
    ship: '    if s.lost || s.shipped || (w.honest && s.paid == 0) { return .No }\n    s.shipped = true\n    .Yes',
    extraSteps: ['look', 'lose'],
    extra: `fn look(mut _s: State, _w: World) -> kit.Did { .Yes }
fn lose(mut s: State, _w: World) -> kit.Did {
    if s.lost || s.shipped { return .No }
    s.lost = true
    .Yes
}`,
  }), { tables: false })).explorations[0]
  assert.equal(e.verdict, 'POSSIBLE_BUG')
  assert.equal(e.stuck.count, 2)
  assert.deepEqual(e.stuck.path?.map((p) => p.step), ['lose'])
})

test('work that runs in circles and can never finish', async () => {
  const map = doc({}, ['spin', 'lose'])
  const e = (await explore(map, source({
    fields: ', pub lost: bool, pub tick: bool', startFields: ', lost: false, tick: false',
    pay: '    if s.lost || (s.paid >= 1 && w.once) { return .No }\n    if s.paid >= 3 { return .No }\n    s.paid += 1\n    .Yes',
    ship: '    if s.lost || s.shipped || (w.honest && s.paid == 0) { return .No }\n    s.shipped = true\n    .Yes',
    extraSteps: ['spin', 'lose'],
    extra: `fn spin(mut s: State, _w: World) -> kit.Did {
    if !s.lost { return .No }
    s.tick = !s.tick
    .Yes
}
fn lose(mut s: State, _w: World) -> kit.Did {
    if s.lost || s.shipped { return .No }
    s.lost = true
    .Yes
}`,
  }), { tables: false })).explorations[0]
  assert.equal(e.verdict, 'POSSIBLE_BUG')
  assert.equal(e.stuck.count, 0)
  assert.equal(e.recovery?.hopeless, 4)
  assert.deepEqual(e.recovery?.path?.map((p) => p.step), ['lose'])
})

test('a map in which nothing ever happens does not catch the control rule', async () => {
  const e = (await explore(doc(), source({ pay: '    if w.once || s.paid > 3 { return .No }\n    s.paid += 1\n    .Yes', ship: '    if w.honest || s.shipped { return .No }\n    s.shipped = true\n    .Yes' }), { tables: false })).explorations[0]
  assert.equal(e.verdict, 'BROKEN_MAP')
  assert.equal(e.controlRuleCaught, false)
  assert.ok(codes(e).includes('control-not-caught'))
})

test('no start state', async () => {
  const e = (await explore(doc(), source().replace('[State { paid: 0, shipped: false, asked: 0 }]', '[]'), { tables: false })).explorations[0]
  assert.equal(e.verdict, 'BROKEN_MAP')
  assert.ok(codes(e).includes('no-start'))
})

test('a rule that is too strict raises its alarm on its own allowed example', async () => {
  const e = (await explore(doc(), source({ rules: `kit.rule("paid_once", { s => s.paid > 0 }),
        kit.rule_when("shipped_is_paid", { s => s.shipped }, { s => s.shipped && s.paid == 0 })` }), { tables: false })).explorations[0]
  assert.deepEqual([e.verdict, codes(e)], ['BROKEN_MAP', ['allowed-example']])
  assert.ok(e.rules.every((r) => r.outcome === 'untested'))
})

test('ids that differ between the two files', async () => {
  const map = doc()
  map.steps[2].id = 'ask_again'
  const e = (await explore(map, source(), { tables: false })).explorations[0]
  assert.equal(e.verdict, 'BROKEN_MAP')
  assert.match(e.reason!, /step "ask_again" is in map.json but not in map.blood; step "again" is in map.blood but not in map.json/)
})

test('a rule condition written only in map.json', async () => {
  const map = doc()
  map.rules[0].when = 'the order was paid'
  const e = (await explore(map, source(), { tables: false })).explorations[0]
  assert.deepEqual([e.verdict, codes(e)], ['BROKEN_MAP', ['ids-differ']])
})

test('a map that does not compile, and a broken map.json', async () => {
  const typo = (await explore(doc(), source({ pay: '    s.payd += 1\n    .Yes' }))).explorations[0]
  assert.deepEqual([typo.verdict, codes(typo)], ['BROKEN_MAP', ['compile']])
  assert.match(typo.reason!, /map\.blood:\d+/)
  const json = (await explore(doc({ actors: [] }), source())).explorations[0]
  assert.deepEqual([json.verdict, codes(json)], ['BROKEN_MAP', ['map-json']])
})

test('a switch nobody reads is shown as having no effect', async () => {
  const map = doc()
  map.safeguards.push({ id: 'unused', label: 'never read', refs: [] })
  const r = await explore(map, source({ world: 'pub once: bool, pub honest: bool, pub agains: u8, pub unused: bool', switches: 'once: k.safeguard("once"), honest: k.assumption("honest"), agains: k.bound("agains"), unused: k.safeguard("unused")' }))
  assert.ok(r.safeguardTable.filter((s) => s.safeguard === 'unused').every((s) => s.noEffect && !s.alarm))
  assert.ok(r.safeguardTable.filter((s) => s.safeguard === 'once').every((s) => !s.noEffect))
})

test('a switch that changes states but no count is not called unused', async () => {
  // With it the order is asked again twice, without it a clerk notes the same thing in another number.
  const map = doc()
  map.safeguards.push({ id: 'ones', label: 'counts by one', refs: [] })
  const r = await explore(map, source({
    world: 'pub once: bool, pub honest: bool, pub agains: u8, pub ones: bool',
    switches: 'once: k.safeguard("once"), honest: k.assumption("honest"), agains: k.bound("agains"), ones: k.safeguard("ones")',
    again: `    if !s.shipped { return .No }
    if s.asked >= (if w.ones { w.agains } else { w.agains * 10 }) { return .Full("agains") }
    s.asked += if w.ones { 1 } else { 10 }
    .Yes`,
  }))
  const rows = r.safeguardTable.filter((s) => s.safeguard === 'ones')
  assert.ok(rows.length > 0 && rows.every((s) => !s.alarm && !s.noEffect), JSON.stringify(rows))
})

const POSITIVE = `kit.rule("paid_once", { s => s.paid > 1 }),
        kit.rule_when("shipped_is_paid", { s => s.shipped }, { s => s.shipped && s.paid == 0 }),
        kit.rule("few_payments", { s => s.paid > 9 })`
const claim = (blood: Partial<Pieces>, reason = 'pay stops at three') => {
  const map = doc()
  map.rules.push({ ...map.rules[0], id: 'few_payments', forbidden: [], cannotBreak: reason })
  return explore(map, source(blood), { tables: false })
}

test('a rule nothing can break is listed apart and never counts as held', async () => {
  const e = (await claim({ rules: POSITIVE })).explorations[0]
  assert.equal(e.verdict, 'NO_BUG_PATH', e.reason)
  assert.deepEqual(e.rules.map((r) => [r.outcome, r.cannotBreak]), [['held', undefined], ['held', undefined], ['untested', 'pay stops at three']])
})

test('the claim is wrong if any looser variant breaks the rule, and the way is named', async () => {
  const e = (await claim({ rules: POSITIVE.replace('s.paid > 9', 's.paid > 2') })).explorations[0]
  assert.deepEqual([e.verdict, codes(e)], ['UNDECIDED', ['claim-wrong']])
  assert.match(e.reason!, /can be broken after all, without once: pay, pay, pay\./)
  assert.equal(e.rules[2].cannotBreak, undefined)
})

test('a claimed rule that breaks in the map itself is a possible bug like any other', async () => {
  const e = (await claim({ rules: POSITIVE.replace('s.paid > 9', 's.paid > 0 && s.shipped') })).explorations[0]
  assert.deepEqual([e.verdict, e.rules[2].outcome], ['POSSIBLE_BUG', 'broken'])
})

test('at least one rule must be able to fail', async () => {
  const map = doc()
  map.rules = map.rules.map((r) => ({ ...r, forbidden: [], cannotBreak: 'because' }))
  const e = (await explore(map, source(), { tables: false })).explorations[0]
  assert.deepEqual([e.verdict, codes(e)], ['BROKEN_MAP', ['map-json']])
  assert.match(e.reason!, /at least one rule must be able to fail/)
})
