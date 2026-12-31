/** Maps with answers known by hand. Run after an install and before trusting a new engine version. */
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { MapDoc } from '../contract.ts'
import { exploreMap } from './explore.ts'

/** Three counters from 0 to 9: 10^3 states, 3 * 9 * 10^2 transitions, 27 steps to the far corner. */
export const COUNTERS = `namespace map

@derive(Eq, Hash, Copy)
pub struct State { pub a: u8, pub b: u8, pub c: u8 }
@derive(Copy)
pub struct World { pub limit: bool }
pub fn switches(mut k: kit.Knobs) -> World { World { limit: k.safeguard("limit") } }
pub fn start(_w: World) -> Vec<State> { [State { a: 0, b: 0, c: 0 }] }
pub fn steps() -> Vec<kit.Step<State, World>> { [kit.step("up_a", up_a), kit.step("up_b", up_b), kit.step("up_c", up_c)] }
fn up_a(mut s: State, w: World) -> kit.Did {
    if s.a >= (if w.limit { 9 } else { 10 }) { return .No }
    s.a += 1
    .Yes
}
fn up_b(mut s: State, _w: World) -> kit.Did {
    if s.b >= 9 { return .No }
    s.b += 1
    .Yes
}
fn up_c(mut s: State, _w: World) -> kit.Did {
    if s.c >= 9 { return .No }
    s.c += 1
    .Yes
}
pub fn rules() -> Vec<kit.Rule<State>> { [kit.rule("a_small", { s => s.a > 9 })] }
pub fn done(s: State) -> bool { s.a >= 9 && s.b == 9 && s.c == 9 }
pub fn show(s: State, mut v: kit.View) {
    v.num("a", s.a)
    v.num("b", s.b)
    v.num("c", s.c)
}
`
export const COUNTERS_DOC: MapDoc = {
  schema: 1, id: 'counters', title: 'Three counters', goal: 'A map whose numbers are known by hand.', language: 'en',
  actors: [{ id: 'hand', label: 'Hand', kind: 'person' }],
  steps: ['a', 'b', 'c'].map((x) => ({ id: `up_${x}`, label: `Count ${x} up`, actor: 'hand', kind: 'normal' as const, refs: [] })),
  rules: [{ id: 'a_small', text: 'Counter a above 9 is a bug.', harm: 'None, this is a test.', source: [{ kind: 'doc', quote: 'known by hand' }], allowed: ['up_a'], forbidden: Array(10).fill('up_a') }],
  safeguards: [{ id: 'limit', label: 'Counter a stops at 9', refs: [] }], assumptions: [], bounds: [], willTry: [], notCovered: [],
}

export async function writeMap(dir: string, doc: MapDoc, source: string): Promise<string> {
  await writeFile(join(dir, 'map.json'), JSON.stringify(doc, null, 2))
  await writeFile(join(dir, 'map.blood'), source)
  return dir
}

export async function selftest(): Promise<{ ok: boolean; checks: { name: string; got: string; ok: boolean }[] }> {
  const dir = await mkdtemp(join(tmpdir(), 'map-selftest-'))
  try {
    await writeMap(dir, COUNTERS_DOC, COUNTERS)
    const checks: { name: string; got: string; ok: boolean }[] = []
    const expect = (name: string, got: string, want: string) => checks.push({ name, got, ok: got === want })
    const whole = await exploreMap(dir, { withoutApproval: true, runDir: null })
    const [e] = whole.explorations
    expect('known counts', `${e.states} states, ${e.edges} transitions, depth ${e.depth}, ${e.verdict}`, '1000 states, 2700 transitions, depth 27, NO_BUG_PATH')
    expect('safeguard off raises the alarm', String(whole.safeguardTable[0]?.alarm), 'true')
    const cut = await exploreMap(dir, { withoutApproval: true, runDir: null, maxStates: 999, tables: false })
    expect('one state too few is partial', `${cut.explorations[0].states} ${cut.explorations[0].verdict}`, '999 PARTIAL')
    return { ok: checks.every((c) => c.ok), checks }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
