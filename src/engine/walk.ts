/** Ways somebody wrote down, walked on the map. Nothing is explored and nothing is judged beyond these steps. */
import type { AfterFix, PathStep, SampleNode, StateView } from '../contract.ts'
import { compileMap } from './compile.ts'
import { afterFixOf } from './explore.ts'
import { toPath } from './gates.ts'
import { loadMap, type LoadedMap } from './mapFile.ts'
import { runProgram, type ProgramRun, type ReplayRun, type Request } from './program.ts'

export type Walk = {
  key: string; steps: string[]; root: number; side: 'before' | 'after'
  start: StateView; path: PathStep[]
  /** The step, counted from 1, that the map does not take. `bound`: it only ran out of room there. */
  stop?: { at: number; step: string; bound?: string }
  breaks: string[]; ends: boolean; afterFix?: AfterFix
}
export type Drawn = { nodes: Map<string, number[]>; sample: SampleNode[] }

/** A map says how many start states it has only when it is explored. A way is tried from the first ones. */
const ROOTS = 8

async function ready(mapDir: string): Promise<{ map: LoadedMap; play: (q: Request, signal?: AbortSignal) => Promise<ProgramRun> }> {
  const map = await loadMap(mapDir), compiled = await compileMap(map.source)
  if (!compiled.ok) throw new Error(`map.blood does not compile:\n${compiled.error}`)
  return { map, play: (q, signal) => runProgram(compiled.program, map.doc, q, { signal }) }
}

/**
 * Every way on the map of the code as it is. One that is refused there is tried with the fix, because some bugs come
 * only with it. What becomes of a way under the fix is told the same way as for a finding.
 */
export async function walkWays(mapDir: string, ways: { key: string; steps: string[] }[], fixes: string[] = []): Promise<Walk[]> {
  if (ways.length === 0) return []
  const { map: { doc }, play } = await ready(mapDir)
  const go = async (list: { name: string; root: number; steps: string[] }[], on: string[]) => {
    const run = await play({ mode: 'examples', fixes: on, replays: list.map((w) => ({ key: w.name, root: w.root, steps: w.steps })) })
    if (run.ending !== 'finished') throw new Error(`the map stopped while a way was walked: ${run.message.split('\n')[0]}`)
    return run
  }
  const asked = ways.flatMap((w, i) => Array.from({ length: ROOTS }, (_, root) => ({ name: `${i}@${root}`, root, steps: w.steps })))
  const best = (run: ProgramRun, i: number) => Array.from({ length: ROOTS }, (_, root) => run.replays.get(`${i}@${root}`)).filter((r): r is ReplayRun => !!r)
    .reduce<ReplayRun | undefined>((a, b) => (!a || b.played > a.played || (b.played === a.played && b.bad.length > a.bad.length) ? b : a), undefined)
  const plain = await go(asked, []), fixed = fixes.length ? await go(asked, fixes) : null
  const without = new Map<string, ProgramRun>()
  if (fixed) for (const id of fixes) without.set(id, await go(asked, fixes.filter((x) => x !== id)))

  return ways.map(({ key, steps }, i): Walk => {
    const whole = (r: ReplayRun | undefined) => r !== undefined && r.played === steps.length
    const now = best(plain, i), then = fixed ? best(fixed, i) : undefined, side = !whole(now) && whole(then) ? 'after' as const : 'before' as const
    const r = side === 'after' ? then! : now
    if (!r) throw new Error('the map has no start state')
    const path = toPath(doc, r), same = side === 'before' && whole(r) ? fixed?.replays.get(r.key) : undefined
    const afterFix = same ? afterFixOf(doc, { path }, same, without) : null
    return {
      key, steps, root: r.root, side, start: r.start, path, breaks: r.bad, ends: r.possible.length === 0,
      ...(whole(r) ? {} : { stop: { at: r.played + 1, step: steps[r.played]!, ...(r.full === null ? {} : { bound: r.full }) } }), ...(afterFix ? { afterFix } : {}),
    }
  })
}

/** Null when the map did not come out as large as before: then its dots do not belong to the stored result. */
export async function drawWays(mapDir: string, ways: Walk[], o: { fixes?: string[]; states: number; signal?: AbortSignal }): Promise<Drawn | null> {
  const { play } = await ready(mapDir)
  const run = await play({ fixes: o.fixes, sample: 1500, maxStates: o.states * 2, replays: ways.map((w, i) => ({ key: String(i), root: w.root, steps: w.steps })) }, o.signal)
  if (run.ending !== 'finished' || !run.summary?.complete || run.summary.states !== o.states) return null
  return { sample: run.nodes, nodes: new Map(ways.flatMap((w, i) => { const at = run.replays.get(String(i))?.nodes; return at ? [[w.key, at] as const] : [] })) }
}
