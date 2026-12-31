/** The summary of the work and the user's decisions, beside the run they belong to. */
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { Decision, Exploration, Result, SampleNode, Work, WorkCheck, WorkRun, WorkView } from '../contract.ts'
import { keptMap } from '../cli/approval.ts'
import { readMap, withFrozen } from '../cli/frozen.ts'
import type { Lang } from '../cli/text.ts'
import { withLock } from '../cli/lock.ts'
import { EXIT, readJson, Stop, writeJson, type Project } from '../cli/project.ts'
import type { EnginePart } from '../cli/tools.ts'
import type { Walk } from '../engine/walk.ts'
import { isFixed, tally } from './judge.ts'
import { loadRun, type FullRun } from './run.ts'
import { DECISIONS, readWork, refusedText, runOf, runsNamed, wayOf, type Facts } from './work.ts'

type Saved = { at: string; work: Work; checks: Record<string, WorkCheck>; dots: WorkView['dots'] }
const workFile = (p: Project, run: string) => join(p.runDir(run), 'work.json')
const decisionsFile = (p: Project, run: string) => join(p.runDir(run), 'decisions.json')
const nameOf = (work: Work) => createHash('sha256').update(JSON.stringify(work)).digest('hex').slice(0, 16)

/** Above this many situations the storm is not searched again only to draw one more way on it. */
const DRAW_UP_TO = 1_000_000

/** Whether the picture that is there already holds the way, along its own parent links. */
function isDrawn(nodes: SampleNode[], steps: string[]): boolean {
  let at = new Set(nodes.filter((n) => n.depth === 0).map((n) => n.id))
  for (const step of steps) at = new Set(nodes.filter((n) => n.parent !== null && n.step === step && at.has(n.parent)).map((n) => n.id))
  return at.size > 0
}
/** What has to be added to the sample of an exploration to show these ways; null when it cannot be told. */
async function moreDots(engine: EnginePart, dir: string, e: Exploration | undefined, walks: Walk[], signal?: AbortSignal): Promise<{ extra: SampleNode[]; nodes: Map<string, number[]> } | null> {
  if (!walks.length || !e || e.states > DRAW_UP_TO || ['PARTIAL', 'SAMPLED', 'BROKEN_MAP'].includes(e.verdict)) return null
  const drawn = await engine.drawWays(dir, walks, { states: e.states, ...(e.fixes ? { fixes: e.fixes } : {}), ...(signal ? { signal } : {}) })
  if (!drawn) return null
  // The engine numbers situations the same way every time. If it ever did not, the two pictures must not be mixed.
  const known = new Map(e.sample.nodes.map((n) => [n.id, n])), same = drawn.sample.every((n) => { const k = known.get(n.id); return !k || (k.parent === n.parent && k.step === n.step && k.depth === n.depth) })
  return same ? { extra: drawn.sample.filter((n) => !known.has(n.id)), nodes: drawn.nodes } : null
}

/** Checks a summary, walks its ways and stores it. Nothing is stored when anything is wrong. */
export async function saveWork(p: Project, engine: EnginePart, main: FullRun, input: unknown, lang: Lang, signal?: AbortSignal): Promise<{ rows: number; walked: number; offMap: string[]; harmless: string[]; undrawn: string[]; forgotten: string[] }> {
  if (main.state !== 'finished') throw new Stop(`the run ${main.runId} is not finished; a summary belongs to a finished one`, EXIT.missing)
  const runs = new Map([[main.runId, main]])
  for (const id of runsNamed(input)) if (!runs.has(id) && p.runs().includes(id)) { const r = await loadRun(p, engine, id, lang); if (r.state === 'finished') runs.set(id, r) }
  const facts = new Map([...runs].map(([id, r]): [string, Facts] => [id, { draft: r.result.draft === true, doc: r.result.map, findings: r.result.findings }]))
  const { work, problems, broken } = readWork(input, main.runId, facts)

  const checks: Saved['checks'] = {}, dots: Saved['dots'] = {}, undrawn: string[] = [], byRun = new Map<string, { key: string; steps: string[] }[]>()
  for (const row of Array.isArray(work?.rows) ? work.rows : []) {
    if (!row || typeof row !== 'object' || broken.has(String(row.id))) continue
    const run = runOf(work!, row, main.runId), steps = wayOf(row, facts.get(run))
    if (steps.length) byRun.set(run, [...(byRun.get(run) ?? []), { key: row.id, steps }])
  }
  for (const [id, ways] of byRun) {
    const { result, mapId } = runs.get(id)!, one = (side: string) => result.explorations.find((e) => e.variant === side)
    if (!mapId || !keptMap(p, mapId, result.mapHash)) { problems.push(`the map of run ${id} is not kept any more, so no path can be walked on it`); continue }
    const map = readMap(join(p.mapDir(mapId), 'approved', result.mapHash))
    await withFrozen(map, async (dir) => {
      let walks: Walk[]
      try { walks = await engine.walkWays(dir, ways, one('after')?.fixes ?? []) } catch (e) { problems.push(`run ${id}: ${(e as Error).message}`); return }
      const good = walks.filter((w) => !w.stop)
      for (const w of walks) if (w.stop) problems.push(refusedText(w.key, w.stop))
      for (const w of good) checks[w.key] = { side: w.side, start: w.start, path: w.path, breaks: w.breaks, ends: w.ends, ...(w.afterFix ? { afterFix: w.afterFix } : {}) }
      if (problems.length) return
      const put = async (side: 'before' | 'after', list: Walk[], give: (key: string, nodes: number[]) => void) => {
        const more = await moreDots(engine, dir, one(side), list, signal)
        if (more?.extra.length) dots[id] = { ...dots[id], [side]: more.extra }
        for (const [key, nodes] of more?.nodes ?? []) give(key, nodes)
      }
      const own = (side: 'before' | 'after') => good.filter((w) => w.side === side)
      await put('before', own('before'), (key, nodes) => { checks[key]!.nodes = nodes })
      await put('after', [...own('after'), ...own('before').filter((w) => w.afterFix)], (key, nodes) => { const c = checks[key]!; if (c.side === 'after') c.nodes = nodes; else c.afterFix!.nodes = nodes })
      undrawn.push(...good.filter((w) => !checks[w.key]!.nodes && !isDrawn(one(w.side)?.sample.nodes ?? [], w.steps)).map((w) => w.key))
    })
  }
  if (problems.length || !work) throw new Stop(problems.map((x) => `- ${x}`).join('\n'))

  const forgotten = withLock(p.lockFile, () => {
    const old = readJson<Saved>(workFile(p, main.runId)), said = new Map(old?.work.rows.map((r) => [r.id, r.happens])), decided = readJson<Record<string, Decision>>(decisionsFile(p, main.runId)) ?? {}
    // A decision was made about a sentence. Under another sentence it would say something the user never said.
    const gone = Object.keys(decided).filter((id) => said.get(id) !== work.rows.find((r) => r.id === id)?.happens)
    if (gone.length) writeJson(decisionsFile(p, main.runId), Object.fromEntries(Object.entries(decided).filter(([id]) => !gone.includes(id))))
    writeJson(workFile(p, main.runId), { at: new Date().toISOString(), work, checks, dots } satisfies Saved)
    return gone
  })
  return {
    rows: work.rows.length, walked: Object.keys(checks).length, offMap: work.rows.filter((r) => !Object.hasOwn(checks, r.id)).map((r) => r.id),
    harmless: work.rows.filter((r) => { const c = checks[r.id]; return c && !c.breaks.length && r.finding === undefined }).map((r) => r.id), undrawn, forgotten,
  }
}

function aboutRun(run: FullRun): WorkRun {
  const r: Result = run.result, t = tally(r)
  return {
    ...(r.draft ? { draft: true as const } : {}), title: r.map.title, before: t.before, after: t.after, binding: r.binding, notCovered: r.notCovered,
    findings: Object.fromEntries(r.findings.map((f) => [f.id, { status: f.status, ruleId: f.ruleId, proof: isFixed(f, r) ? 'fixed' as const : f.status === 'confirmed' ? 'red' as const : null }])),
  }
}

/** Puts the summary into the result of its run. A run without one stays as it is. */
export async function withWork(p: Project, engine: EnginePart, run: FullRun, lang: Lang): Promise<FullRun> {
  const saved = readJson<Saved>(workFile(p, run.runId))
  if (!saved || run.state !== 'finished') return run
  const { work, checks, dots } = saved, runs: WorkView['runs'] = {}
  for (const id of new Set([run.runId, ...runsNamed(work)])) {
    if (id === run.runId) { runs[id] = aboutRun(run); continue }
    try { runs[id] = p.runs().includes(id) ? aboutRun(await loadRun(p, engine, id, lang)) : null } catch { runs[id] = null }
  }
  run.result.work = { id: nameOf(work), work, checks, dots, runs, decisions: readDecisions(p, run.runId, work) }
  return run
}
function readDecisions(p: Project, run: string, work: Work): Record<string, Decision> {
  const all = readJson<Record<string, Decision>>(decisionsFile(p, run)) ?? {}
  return Object.fromEntries(Object.entries(all).filter(([id, d]) => DECISIONS.includes(d) && work.rows.some((r) => r.id === id)))
}

/** A few words for the list of runs. */
export function workBrief(p: Project, run: string): { title: string; kind: Work['kind']; rows: number; decided: number } | null {
  const saved = existsSync(workFile(p, run)) ? readJson<Saved>(workFile(p, run)) : null
  return saved && { title: saved.work.title, kind: saved.work.kind, rows: saved.work.rows.length, decided: Object.keys(readDecisions(p, run, saved.work)).length }
}

/** The one thing the page may write. `work` names the version the page shows, so an old page decides nothing about a new list. */
export function decide(p: Project, run: string, ask: { work: string; row: string; decision: Decision | null }): { decisions: Record<string, Decision> } | 'missing' | 'stale' {
  return withLock(p.lockFile, () => {
    const saved = readJson<Saved>(workFile(p, run))
    if (!saved) return 'missing'
    if (nameOf(saved.work) !== ask.work || !saved.work.rows.some((r) => r.id === ask.row)) return 'stale'
    const { [ask.row]: _, ...rest } = readDecisions(p, run, saved.work), decisions = ask.decision ? { ...rest, [ask.row]: ask.decision } : rest
    writeJson(decisionsFile(p, run), decisions)
    return { decisions }
  }, 2000)
}
