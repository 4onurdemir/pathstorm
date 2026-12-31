import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { MapDoc } from '../../src/contract.ts'
import { COUNTERS, COUNTERS_DOC } from '../../src/engine/selftest.ts'
import { codes, doc, explore, source } from './helpers.ts'

test('three counters: 1000 states, 2700 transitions, depth 27', async () => {
  const r = await explore(COUNTERS_DOC, COUNTERS)
  const [e] = r.explorations
  assert.deepEqual([e.states, e.edges, e.depth, e.verdict], [1000, 2700, 27, 'NO_BUG_PATH'])
  assert.equal(e.layers.length, 28)
  assert.equal(e.layers.reduce((n, l) => n + l.states, 0), 1000)
  assert.deepEqual(e.layers.slice(0, 4).map((l) => l.states), [1, 3, 6, 10])
  assert.equal(e.controlRuleCaught, true)
  assert.equal(e.sample.nodes.length, 1000)
})

test('a cap is partial, an exact cap is not', async () => {
  const cut = (await explore(COUNTERS_DOC, COUNTERS, { maxStates: 999, tables: false })).explorations[0]
  assert.deepEqual([cut.verdict, cut.states, codes(cut)], ['PARTIAL', 999, ['state-limit']])
  assert.ok(cut.rules.every((r) => r.outcome === 'untested'), 'a rule is never "held" in a partial run')
  const exact = (await explore(COUNTERS_DOC, COUNTERS, { maxStates: 1000, tables: false })).explorations[0]
  assert.deepEqual([exact.verdict, exact.states], ['NO_BUG_PATH', 1000])
})

test('a bug found before the cap stands, and the run still says that it was cut', async () => {
  const early = COUNTERS.replace('s.a > 9', 's.a == 2')
  const map: MapDoc = { ...COUNTERS_DOC, rules: [{ ...COUNTERS_DOC.rules[0], forbidden: ['up_a', 'up_a'] }] }
  const e = (await explore(map, early, { maxStates: 100, tables: false })).explorations[0]
  assert.equal(e.verdict, 'POSSIBLE_BUG')
  assert.deepEqual(e.rules[0].path?.map((p) => p.step), ['up_a', 'up_a'])
  assert.match(e.reason!, /limit of 100 states/)
})

test('one walk asks every rule, each with its own shortest way', async () => {
  const blood = COUNTERS.replace('[kit.rule("a_small", { s => s.a > 9 })]', '[kit.rule("r1", { s => s.a == 2 }), kit.rule("r2", { s => s.a == 1 && s.b == 1 && s.c == 1 }), kit.rule("r3", { s => s.b == 2 && s.c == 2 })]')
  const rule = (id: string, forbidden: string[]) => ({ ...COUNTERS_DOC.rules[0], id, forbidden })
  const map: MapDoc = { ...COUNTERS_DOC, rules: [rule('r1', ['up_a', 'up_a']), rule('r2', ['up_c', 'up_b', 'up_a']), rule('r3', ['up_b', 'up_c', 'up_b', 'up_c'])] }
  const e = (await explore(map, blood, { tables: false })).explorations[0]
  assert.deepEqual(e.rules.map((r) => [r.outcome, r.path?.length]), [['broken', 2], ['broken', 3], ['broken', 4]])
  // Counted by hand: a=2 100 states, all ones 1, b=c=2 10, a=b=c=2 shared.
  assert.equal(e.layers.reduce((n, l) => n + l.bad, 0), 100 + 1 + 10 - 1)
})

/** Pseudo-random graphs, counted a second time by a plain walk that shares no code with the engine. */
test('random graphs: the same counts, layers, shortest ways and dead ends as an independent walk', async () => {
  const N = 199, STEPS = 3
  const step = (s: number, k: number, seed: number) => ((s * (7 + 4 * k) + seed * 13 + k * 31) % 5 === 0 ? null : (s * s * (k + 1) + s * 3 + seed * (k + 5) + k) % N)
  const blood = `namespace map
@derive(Eq, Hash, Copy)
pub struct State { pub at: u64 }
@derive(Copy)
pub struct World { pub seed: u64 }
pub fn switches(mut k: kit.Knobs) -> World { World { seed: k.bound("seed").to_u64() } }
pub fn start(_w: World) -> Vec<State> { [State { at: 0 }] }
pub fn steps() -> Vec<kit.Step<State, World>> { [kit.step("k0", k0), kit.step("k1", k1), kit.step("k2", k2)] }
fn go(mut s: State, k: u64, seed: u64) -> kit.Did {
    if (s.at * (7 + 4 * k) + seed * 13 + k * 31) % 5 == 0 { return .No }
    s.at = (s.at * s.at * (k + 1) + s.at * 3 + seed * (k + 5) + k) % ${N}
    .Yes
}
fn k0(mut s: State, w: World) -> kit.Did { go(mut s, 0, w.seed) }
fn k1(mut s: State, w: World) -> kit.Did { go(mut s, 1, w.seed) }
fn k2(mut s: State, w: World) -> kit.Did { go(mut s, 2, w.seed) }
pub fn rules() -> Vec<kit.Rule<State>> { [kit.rule("seven", { s => s.at % 7 == 6 })] }
pub fn done(s: State) -> bool { s.at % 11 == 3 }
pub fn show(s: State, mut v: kit.View) { v.num("at", s.at) }
`
  for (let seed = 1; seed <= 25; seed++) {
    const map: MapDoc = {
      ...COUNTERS_DOC, steps: ['k0', 'k1', 'k2'].map((id) => ({ ...COUNTERS_DOC.steps[0], id })), safeguards: [],
      rules: [{ ...COUNTERS_DOC.rules[0], id: 'seven', allowed: ['k0'], forbidden: ['k0'] }], bounds: [{ id: 'seed', label: 'seed', value: seed, why: 'test' }],
    }
    const depth = new Map([[0, 0]]), order = [0], back = new Map<number, number[]>()
    let edges = 0
    for (const s of order) for (let k = 0; k < STEPS; k++) {
      const t = step(s, k, seed)
      if (t === null) continue
      edges++
      back.set(t, [...back.get(t) ?? [], s])
      if (!depth.has(t)) { depth.set(t, depth.get(s)! + 1); order.push(t) }
    }
    const canFinish = new Set(order.filter((s) => s % 11 === 3)), work = [...canFinish]
    for (const t of work) for (const s of back.get(t) ?? []) if (!canFinish.has(s)) { canFinish.add(s); work.push(s) }
    const bad = order.filter((s) => s % 7 === 6)
    const stuck = order.filter((s) => s % 11 !== 3 && [0, 1, 2].every((k) => { const t = step(s, k, seed); return t === null || t === s }))

    const e = (await explore(map, blood, { tables: false })).explorations[0]
    if (order.length === 1) continue
    // The allowed example is not written for these maps, so the verdict is of no interest here.
    const where = `seed ${seed}`
    assert.deepEqual([e.states, e.edges], [order.length, edges], where)
    assert.deepEqual(e.layers.map((l) => l.states), [...depth.values()].reduce<number[]>((c, d) => { c[d] = (c[d] ?? 0) + 1; return c }, []), where)
    assert.equal(e.layers.reduce((n, l) => n + l.bad, 0), bad.length, where)
    assert.equal(e.rules[0].path?.length, bad.length === 0 ? undefined : Math.min(...bad.map((s) => depth.get(s)!)), where)
    assert.equal(e.stuck.count, stuck.length, where)
    assert.equal(e.recovery?.hopeless, order.length - canFinish.size, where)
    for (const n of e.sample.nodes) if (n.parent !== null) assert.equal(n.depth, e.sample.nodes.find((p) => p.id === n.parent)!.depth + 1, where)
  }
})

test('the picture is capped, says so, and every link is real', async () => {
  const e = (await explore(COUNTERS_DOC, COUNTERS, { sample: 200, tables: false })).explorations[0]
  assert.equal(e.sample.total, 1000)
  assert.ok(e.sample.nodes.length <= 200 && e.sample.nodes.length > 120, `${e.sample.nodes.length} nodes`)
  const ids = new Set(e.sample.nodes.map((n) => n.id))
  assert.ok(e.sample.nodes.every((n) => n.parent === null ? n.depth === 0 : ids.has(n.parent)))
  assert.equal(new Set(e.sample.nodes.map((n) => n.depth)).size, 28)
})

test('the sound map passes every gate, and its tables say what each switch does', async () => {
  const r = await explore(doc(), source())
  const [e] = r.explorations
  assert.equal(e.verdict, 'NO_BUG_PATH', e.reason)
  assert.deepEqual(e.rules.map((x) => x.outcome), ['held', 'held'])
  assert.equal(e.rules[1].whenSeen, true)
  assert.deepEqual(e.boundsHit.map((b) => b.id), ['agains'])
  assert.deepEqual(r.safeguardTable.map((s) => [s.safeguard, s.rule, s.alarm]), [['once', 'paid_once', true], ['once', 'shipped_is_paid', false]])
  assert.deepEqual(r.assumptionTable.map((a) => [a.assumption, a.withoutIt, a.brokenRules]), [['honest', 'POSSIBLE_BUG', ['shipped_is_paid']]])
  assert.deepEqual(r.boundTable!.map((b) => [b.bound, b.tried, b.silent, b.verdict]), [['agains', 3, false, 'NO_BUG_PATH']])
})
