import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after } from 'node:test'
import type { Exploration, MapDoc, Result } from '../../src/contract.ts'
import { exploreMap, type ExploreOptions } from '../../src/engine/explore.ts'

const made: string[] = []
after(() => { for (const dir of made) rmSync(dir, { recursive: true, force: true }) })

export function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'map-test-'))
  made.push(dir)
  return dir
}

/**
 * A small sound map: an order is paid at most once, shipped after payment, and can be asked for again
 * a limited number of times. Every planted fault below changes one piece of it.
 */
export type Pieces = {
  pay: string; ship: string; again: string; extra: string; extraSteps: string[]; rules: string; done: string; switches: string; world: string; fields: string; startFields: string
}
const SOUND: Pieces = {
  fields: '', startFields: '',
  world: 'pub once: bool, pub honest: bool, pub agains: u8',
  switches: 'once: k.safeguard("once"), honest: k.assumption("honest"), agains: k.bound("agains")',
  pay: `    if s.paid >= 1 && w.once { return .No }
    if s.paid >= 3 { return .No }
    s.paid += 1
    .Yes`,
  ship: `    if s.shipped || (w.honest && s.paid == 0) { return .No }
    s.shipped = true
    .Yes`,
  again: `    if !s.shipped { return .No }
    if s.asked >= w.agains { return .Full("agains") }
    s.asked += 1
    .Yes`,
  extra: '', extraSteps: [],
  rules: `kit.rule("paid_once", { s => s.paid > 1 }),
        kit.rule_when("shipped_is_paid", { s => s.shipped }, { s => s.shipped && s.paid == 0 })`,
  done: 's.shipped && s.paid > 0',
}

export function source(change: Partial<Pieces> = {}): string {
  const p = { ...SOUND, ...change }
  const steps = ['pay', 'ship', 'again', ...p.extraSteps].map((id) => `kit.step("${id}", ${id})`).join(', ')
  return `namespace map

@derive(Eq, Hash, Copy)
pub struct State { pub paid: u8, pub shipped: bool, pub asked: u8${p.fields} }
@derive(Copy)
pub struct World { ${p.world} }
pub fn switches(mut k: kit.Knobs) -> World { World { ${p.switches} } }
pub fn start(_w: World) -> Vec<State> { [State { paid: 0, shipped: false, asked: 0${p.startFields} }] }
pub fn steps() -> Vec<kit.Step<State, World>> { [${steps}] }
fn pay(mut s: State, w: World) -> kit.Did {
${p.pay}
}
fn ship(mut s: State, w: World) -> kit.Did {
${p.ship}
}
fn again(mut s: State, w: World) -> kit.Did {
${p.again}
}
${p.extra}
pub fn rules() -> Vec<kit.Rule<State>> {
    [
        ${p.rules},
    ]
}
pub fn done(s: State) -> bool { ${p.done} }
pub fn show(s: State, mut v: kit.View) {
    v.num("paid", s.paid)
    v.flag("shipped", s.shipped)
    v.num("asked", s.asked)
}
`
}

export function doc(change: Partial<MapDoc> = {}, extraSteps: string[] = []): MapDoc {
  return {
    schema: 1, id: 'order', title: 'An order', goal: 'Paid once, shipped after payment.', language: 'en',
    actors: [{ id: 'shop', label: 'Shop', kind: 'service' }],
    steps: ['pay', 'ship', 'again', ...extraSteps].map((id) => ({ id, label: `Step ${id}`, actor: 'shop', kind: 'normal' as const, refs: [{ file: 'shop.ts', line: 1 }] })),
    rules: [
      { id: 'paid_once', text: 'Paying twice is a bug.', harm: 'The customer pays twice.', source: [{ kind: 'user', quote: 'once' }], allowed: ['pay'], forbidden: ['pay', 'pay'] },
      { id: 'shipped_is_paid', text: 'Shipping without payment is a bug.', harm: 'The shop is never paid.', source: [{ kind: 'user', quote: 'first pay' }], allowed: ['pay', 'ship'], forbidden: ['ship'], when: 'the order is shipped' },
    ],
    safeguards: [{ id: 'once', label: 'Pays only once', refs: [] }],
    assumptions: [{ id: 'honest', text: 'Nobody ships by hand.' }],
    bounds: [{ id: 'agains', label: 'Asked again', value: 2, why: 'more changes nothing' }],
    willTry: [], notCovered: [], ...change,
  }
}

export function writeMap(map: MapDoc, blood: string): string {
  const dir = tempDir()
  writeFileSync(join(dir, 'map.json'), JSON.stringify(map))
  writeFileSync(join(dir, 'map.blood'), blood)
  return dir
}

export async function explore(map: MapDoc, blood: string, opts: ExploreOptions = {}): Promise<Result> {
  return exploreMap(writeMap(map, blood), { withoutApproval: true, runDir: null, ...opts })
}
export const codes = (e: Exploration) => (e.gates ?? []).map((g) => g.code)

/** Burns time without memory: about a millisecond per million rounds. */
export const BURN = `
fn burn(rounds: u64) -> bool {
    let x: u64 = 88172645463325252
    for _ in 0..rounds {
        x = x ^ (x << 13)
        x = x ^ (x >> 7)
        x = x ^ (x << 17)
    }
    x != 0
}`
/** The counters map of the self-test with a slow first step. */
export const slowCounters = (counters: string, rounds: number) =>
  `${counters.replace('    if s.a >=', `    if !burn(${rounds}) { return .No }\n    if s.a >=`)}${BURN}\n`
