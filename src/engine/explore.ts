/** One whole exploration of a map: before, after the fix, every safeguard off, every assumption off, every bound one larger. */
import { randomBytes } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { AfterFix, Exploration, Finding, Gate, MapDoc, PathStep, Result, RunEvent, Verdict } from '../contract.ts'
import { names } from '../names.ts'
import { stuckRule, wordless } from '../words.ts'
import { compileMap } from './compile.ts'
import { uncutRepairs, type Uncut } from './cuts.ts'
import { badAllowed, decide, idProblems, neverRan, toPath, type Evidence } from './gates.ts'
import { currentEngine, isKnownEngine } from './version.ts'
import { loadMap, type LoadedMap } from './mapFile.ts'
import { BYTES_PER_STATE, defaultMemoryBytes, runProgram, type ProgramRun, type ReplayRun, type Request } from './program.ts'
import type { ReadMap } from '../bind/transitions.ts'
import { tidy, TooLarge } from '../room.ts'
import { transitionMap } from './transitionMap.ts'
import { compareVariants, transitionLines } from './transitions.ts'

export type ExploreOptions = {
  /** Where events.ndjson and result.json go. Default: <map>/../../runs/<runId>. `null` writes nothing. */
  runDir?: string | null
  runId?: string
  /** Planned safeguards that make up the fix. Default: all of them. An empty list explores only "before". */
  after?: string[]
  /** Skip the check that a person agreed to exactly this map. For examples and tests. */
  withoutApproval?: boolean
  maxStates?: number
  memoryBytes?: number
  /** How many states the picture may hold. */
  sample?: number
  /** Safeguard, assumption and bound tables. Default true. They can take many times longer than the search for bugs. */
  tables?: boolean
  /** Said in the result beside what the map leaves out, for example that the tables were not made. */
  notTried?: string[]
  /** Another engine version listed in engine/engine.json, for a map the current one cannot compile. */
  engine?: string
  signal?: AbortSignal
  onEvent?: (event: RunEvent) => void
}

export class NotApproved extends Error {}

export function newRunId(now = new Date()): string {
  return `${now.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15)}-${randomBytes(3).toString('hex')}`
}

/** An approval counts only for the exact map it was given for. */
export async function isApproved(map: LoadedMap): Promise<boolean> {
  try {
    const a = JSON.parse(await readFile(join(map.dir, 'approval.json'), 'utf8'))
    return a.mapHash === map.hash && typeof a.userReply === 'string' && a.userReply.trim() !== ''
  } catch { return false }
}

const EXPORT_LIMIT = 50_000
/** Read as a map a state takes about 2 KB; its lines, one per step, can be a hundred. */
const READ_LIMIT = 100_000

export async function exploreMap(mapDir: string, opts: ExploreOptions = {}): Promise<Result> {
  const map = await loadMap(mapDir)
  const { doc } = map
  if (!opts.withoutApproval && !await isApproved(map)) throw new NotApproved('this map has no approval for its current content; show it to the user and wait for the answer')

  const engine = opts.engine ?? currentEngine
  if (!isKnownEngine(engine)) throw new Error(`engine ${engine} is not listed in engine/engine.json`)
  const runId = opts.runId ?? newRunId()
  const runDir = opts.runDir === undefined ? join(dirname(dirname(mapDir)), 'runs', runId) : opts.runDir
  const startedAt = new Date().toISOString()
  let clockOfRun = performance.now()
  if (runDir) {
    if (existsSync(join(runDir, 'events.ndjson'))) throw new Error(`run ${runDir} exists already; a run is never continued or overwritten`)
    mkdirSync(runDir, { recursive: true })
  }
  const tell = (event: RunEvent) => {
    if (runDir) appendFileSync(join(runDir, 'events.ndjson'), `${JSON.stringify(event)}\n`)
    opts.onEvent?.(event)
  }
  tell({ t: 'started', runId, mapHash: map.hash, at: startedAt, pid: process.pid })
  tell({ t: 'phase', name: 'explore' })

  const result: Result = {
    schema: 1, runId, engine: { name: 'blood', version: engine }, map: doc, mapHash: map.hash, startedAt, finishedAt: '', explorations: [],
    binding: { state: 'UNBOUND', checked: 0, total: 0 }, safeguardTable: [], assumptionTable: [], boundTable: [], fixDiff: null,
    findings: [], loosened: [], pendingDecisions: [], notCovered: [...(Array.isArray(doc?.notCovered) ? doc.notCovered : []), ...opts.notTried ?? []],
  }
  const finish = () => {
    result.finishedAt = new Date().toISOString()
    // The result first, the "finished" line last: without that line nobody may trust the result.
    if (runDir) writeFileSync(join(runDir, 'result.json'), `${JSON.stringify(result, null, 1)}\n`, { flag: 'wx' })
    tell({ t: 'finished', mapHash: map.hash, at: result.finishedAt })
    return result
  }

  if (map.problems.length > 0) {
    result.explorations.push(neverRan('before', doc, { code: 'map-json', ids: [], text: `map.json: ${map.problems.join('; ')}` }))
    return finish()
  }
  const compiled = await compileMap(map.source, engine, opts.signal)
  if (!compiled.ok && compiled.interrupted) {
    result.explorations.push(neverRan('before', doc, { code: 'stopped', ids: [], text: compiled.error }, 'PARTIAL'))
    return finish()
  }
  if (!compiled.ok) {
    result.explorations.push(neverRan('before', doc, await compileFault(map, engine, compiled.error)))
    return finish()
  }
  await writeStamp(map, engine)

  const memoryBytes = opts.memoryBytes ?? defaultMemoryBytes()
  const maxStates = opts.maxStates ?? Math.floor(memoryBytes / BYTES_PER_STATE)
  const play = (q: Request, loud = false) => runProgram(compiled.program, doc, { maxStates, ...q }, {
    signal: opts.signal, memoryBytes,
    onProgress: loud ? (p) => tell({ t: 'progress', states: p.states, edges: p.edges, depth: p.depth, elapsedMs: Math.round(performance.now() - clockOfRun), layers: p.layers }) : undefined,
    // The states are judged in the order of their distance, so the first way to a broken rule is a shortest one.
    onFound: loud ? (ruleId, length, path) => tell({ t: 'found', ruleId, length, path }) : undefined,
  })

  const examples = examplesOf(doc, 'before')
  const existing = doc.safeguards.filter((s) => !s.planned).map((s) => s.id)
  const planned = doc.safeguards.filter((s) => s.planned).map((s) => s.id)
  const believed = doc.assumptions.map((a) => a.id)
  const after = opts.after ?? planned
  for (const id of after) if (!planned.includes(id)) throw new Error(`"${id}" is not a planned safeguard of this map`)

  const canFail = new Set<string>()
  const learnForbidden = (run: ProgramRun) => { for (const e of run.examples) if (e.kind === 'forbidden' && e.alarm && e.played === e.of) canFail.add(e.rule) }
  for (const loose of loosened(doc)) learnForbidden(await play({ mode: 'examples', ...loose, examples }))

  // "Cannot be broken" is believed only after every looser variant was explored to its end without breaking it.
  const claims: NonNullable<Evidence['claims']> = new Map()
  const claimed = doc.rules.filter((r) => r.cannotBreak !== undefined).map((r) => r.id)
  if (claimed.length > 0) {
    const single = [...existing, ...believed].map((id) => ({ off: [id], fixes: [] as string[] }))
    for (const loose of [...loosened(doc), ...single]) {
      const run = await play(loose), where = [loose.off?.length ? `without ${loose.off.join(', ')}` : '', loose.fixes?.length ? `with ${loose.fixes.join(', ')}` : ''].filter(Boolean).join(' and ') || 'as it is'
      for (const id of claimed) {
        const way = run.found.get(id)
        if (way && !claims.get(id)) claims.set(id, { variant: where, path: way.path.map((p) => p.step) })
        else if (!way && !run.summary?.complete && !claims.has(id)) claims.set(id, null)
      }
    }
  }

  type Seen = { run: ProgramRun; exploration: Exploration; fixes: string[] }
  const seen: Seen[] = []
  /** The ways that broke something as it is; the run with the fix walks them again. */
  let ways: NonNullable<Request['replays']> = []
  let allowedBefore: Set<string> | undefined
  for (const variant of after.length > 0 ? ['before', 'after'] as const : ['before'] as const) {
    const fixes = variant === 'after' ? after : []
    if (variant === 'after') tell({ t: 'phase', name: 'recheck' })
    clockOfRun = performance.now()
    const run = await play({ fixes, examples: examplesOf(doc, variant), replays: ways, sample: opts.sample ?? 1500 }, true)
    learnForbidden(run)
    const evidence: Evidence = { doc, variant, fixes, run, canFail, claims, allowedBefore, silentBounds: [], uncheckedBounds: [] }
    if (run.ending === 'crash') evidence.crash = await findCrash(play, fixes, run.message)
    const clean = run.ending === 'finished' && run.summary?.complete && run.found.size + run.summary.stuck + run.summary.hopeless === 0
    const final = variant === 'after' || after.length === 0
    const table = run.summary?.complete && (clean || (final && opts.tables !== false)) ? await raiseBounds(play, doc, fixes, run, maxStates) : []
    evidence.silentBounds = table.filter((r) => r.silent).map((r) => r.bound)
    evidence.uncheckedBounds = table.filter((r) => r.unknown).map((r) => r.bound)
    if (opts.tables !== false) result.boundTable = table.map(({ unknown: _, ...row }) => row)
    const exploration = decide(evidence)
    seen.push({ run, exploration, fixes })
    result.explorations.push(exploration)
    if (variant === 'before') {
      const lost = run.places.get('stuck') ?? run.places.get('hopeless')
      ways = [...run.found, ...(lost ? [['stuck', lost] as const] : [])].map(([key, raw]) => ({ key, root: raw.root, steps: raw.path.map((s) => s.step) }))
      const bad = new Set(badAllowed(run.examples).map((b) => b.rule)); allowedBefore = new Set(doc.rules.map((r) => r.id).filter((id) => !bad.has(id))) }
    if (exploration.verdict === 'BROKEN_MAP' || run.ending === 'stopped') break
  }

  const base = seen[seen.length - 1]
  if (opts.tables !== false && base.exploration.verdict !== 'BROKEN_MAP' && !opts.signal?.aborted) {
    const sameMap = (run: ProgramRun) => run.summary !== null && run.summary.complete && base.run.summary?.complete === true
      && run.summary.states === base.run.summary.states && run.summary.print === base.run.summary.print
    tell({ t: 'phase', name: 'safeguards' })
    for (const id of [...existing, ...base.fixes]) {
      const run = await play({ fixes: base.fixes, off: [id] })
      const noEffect = sameMap(run)
      for (const rule of doc.rules) {
        const alarm = run.found.has(rule.id)
        result.safeguardTable.push({ safeguard: id, rule: rule.id, alarm, ...(alarm && base.run.found.has(rule.id) ? { alreadyBroken: true } : {}), ...(noEffect ? { noEffect } : {}) })
      }
      if (unfinished(run)) result.safeguardTable.push({ safeguard: id, rule: 'stuck', alarm: true, ...(unfinished(base.run) ? { alreadyBroken: true } : {}) })
    }
    tell({ t: 'phase', name: 'assumptions' })
    for (const id of believed) {
      const run = await play({ fixes: base.fixes, off: [id] })
      result.assumptionTable.push({ assumption: id, withoutIt: plainVerdict(doc, run), brokenRules: [...run.found.keys()], ...(sameMap(run) ? { noEffect: true } : {}) })
    }
  }
  if (seen.length === 2 && !opts.signal?.aborted && seen.every((s) => s.run.summary?.complete && s.run.summary.states <= EXPORT_LIMIT)) {
    const [a, b] = [await play({ exportUpTo: EXPORT_LIMIT }), await play({ fixes: after, exportUpTo: EXPORT_LIMIT })]
    result.fixDiff = compareVariants(doc, a, b)
  }
  tell({ t: 'phase', name: 'report' })
  result.findings = findingsOf(doc, result.explorations)
  if (seen.length === 2 && !opts.signal?.aborted) {
    const without = new Map<string, ProgramRun>()
    for (const id of after) without.set(id, await play({ mode: 'examples', fixes: after.filter((x) => x !== id), replays: ways }))
    for (const f of result.findings) {
      const now = seen[1].run.replays.get(f.ruleId), walked = ways.find((w) => w.key === f.ruleId)
      if (now && walked && f.path.length === walked.steps.length) { const told = afterFixOf(doc, f, now, without); if (told) f.afterFix = told }
    }
  }
  return finish()
}

/** Which engine a stored map last compiled with. Beside the map, not in it: it must not change the hash. */
export type EngineStamp = { version: string; mapHash: string; at: string }
export async function readStamp(mapDir: string): Promise<EngineStamp | null> {
  try { return JSON.parse(await readFile(join(mapDir, 'engine.json'), 'utf8')) } catch { return null }
}
async function writeStamp(map: LoadedMap, version: string): Promise<void> {
  // Only for maps stored in a project; the template and the examples stay as they are.
  if (!map.dir.includes(join(names.dir, 'maps'))) return
  const old = await readStamp(map.dir)
  if (old?.version === version && old.mapHash === map.hash) return
  await writeFile(join(map.dir, 'engine.json'), `${JSON.stringify({ version, mapHash: map.hash, at: new Date().toISOString() } satisfies EngineStamp)}\n`)
}

/** A map that compiled with an older engine and is unchanged since is not the author's mistake; say so. */
async function compileFault(map: LoadedMap, engine: string, error: string): Promise<Gate> {
  const stamp = await readStamp(map.dir)
  if (stamp && stamp.version !== engine && stamp.mapHash === map.hash) {
    const way = isKnownEngine(stamp.version) ? `It can still be explored with the old one: --engine ${stamp.version}.` : `Engine ${stamp.version} is no longer listed in engine/engine.json.`
    return { code: 'engine-changed', ids: [stamp.version, engine], text: `this map compiled with engine ${stamp.version} and does not compile with engine ${engine}. This says nothing about the code. ${way}\n${error}` }
  }
  return { code: 'compile', ids: [], text: `map.blood does not compile with engine ${engine}:\n${error}` }
}

/**
 * A forbidden example is usually impossible while everything holds. These are the looser variants it is
 * also played in: safeguards off, assumptions off, and each planned fix alone, because half a fix often
 * opens the very way a rule forbids.
 */
function loosened(doc: MapDoc): Pick<Request, 'off' | 'fixes'>[] {
  const existing = doc.safeguards.filter((s) => !s.planned).map((s) => s.id), believed = doc.assumptions.map((a) => a.id)
  const planned = doc.safeguards.filter((s) => s.planned).map((s) => s.id)
  return [{ off: existing }, { off: [...existing, ...believed] }, { off: believed }, ...planned.map((id) => ({ fixes: [id] })), ...planned.map((id) => ({ fixes: [id], off: [...existing, ...believed] }))]
}

/** The written examples as the engine plays them. With the fix, a rule may name another order for its normal use. */
function examplesOf(doc: MapDoc, variant: 'before' | 'after'): NonNullable<Request['examples']> {
  return doc.rules.flatMap((r) => (['allowed', 'forbidden'] as const)
    .map((kind) => ({ rule: r.id, kind, steps: kind === 'allowed' && variant === 'after' ? r.allowedAfter ?? r.allowed : r[kind] })).filter((e) => e.steps.length > 0))
}

type Play = (q: Request, loud?: boolean) => Promise<ProgramRun>

const unfinished = (run: ProgramRun) => (run.summary?.stuck ?? 0) + (run.summary?.hopeless ?? 0) > 0

/** Verdict of a run made only for a table: no gates for empty checks, those belong to the main runs. */
function plainVerdict(doc: MapDoc, run: ProgramRun): Verdict {
  const all = new Set(doc.rules.map((r) => r.id))
  const v = decide({ doc: { ...doc, steps: doc.steps.map((s) => ({ ...s, offReason: 'table' })), rules: doc.rules }, variant: 'before', fixes: [], run, canFail: all, silentBounds: [], uncheckedBounds: [] })
  return v.verdict
}

/** Every bound one larger. A map that grows although no step ever answered `.Full` was cut silently. */
async function raiseBounds(play: Play, doc: MapDoc, fixes: string[], base: ProgramRun, maxStates: number) {
  const s = base.summary!
  const rows: (NonNullable<Result['boundTable']>[number] & { unknown: boolean })[] = []
  for (const bound of doc.bounds) {
    const tried = bound.value + 1
    const run = await play({ fixes, bounds: { [bound.id]: tried }, maxStates: Math.min(maxStates, Math.max(Math.min(s.states * 4, s.states + 1_000_000), 200_000)) })
    const states = run.summary?.states ?? run.progress?.states ?? 0
    const saidFull = (s.boundHits[s.boundIds.indexOf(bound.id)] ?? 0) > 0
    const differs = states > s.states || (run.summary?.complete === true && (states !== s.states || run.summary.edges !== s.edges))
    rows.push({
      bound: bound.id, tried, verdict: plainVerdict(doc, run), brokenRules: [...run.found.keys()], states,
      silent: !saidFull && differs, unknown: !saidFull && !differs && run.summary?.complete !== true,
    })
  }
  return rows
}

/** The engine loses the way to a crash. A slower walk that writes down every step finds it again. */
async function findCrash(play: Play, fixes: string[], message: string): Promise<Evidence['crash']> {
  const run = await play({ mode: 'locate', fixes, maxStates: 200_000 })
  if (run.ending !== 'crash' || !run.trail) return { path: [], step: null, message: `${message} (the way there was not found within 200000 states)` }
  return { ...run.trail, message: run.message }
}

/** One possible bug per broken rule, plus one for stuck work. The agent writes the sentences for people. */
function findingsOf(doc: MapDoc, explorations: Exploration[]): Finding[] {
  const stuck = stuckRule(doc)
  const out: Finding[] = [], had = new Set<string>()
  for (const e of explorations) {
    if (e.verdict !== 'POSSIBLE_BUG') continue
    const add = (ruleId: string, harm: string, text: string, path: Finding['path']) => {
      if (had.has(ruleId)) return
      had.add(ruleId)
      const end = path[path.length - 1]
      const refs = path.flatMap((p) => doc.steps.find((s) => s.id === p.step)?.refs ?? [])
      out.push({
        id: `F${out.length + 1}`, ruleId, status: 'possible', harm, expected: text,
        actual: path.length === 0 ? 'Already at the start.' : `After ${path.length} steps, last "${end.label}": ${end.changed.map((k) => `${k} = ${end.state[k]}`).join(', ') || 'no visible change'}.${e.variant === 'after' ? ' Only with the fix.' : ''}`,
        automatic: ['actual', 'expected'], origin: 'map', path, refs: refs.filter((r, i) => refs.findIndex((q) => q.file === r.file && q.line === r.line) === i),
      })
    }
    for (const r of e.rules) if (r.outcome === 'broken') { const rule = doc.rules.find((d) => d.id === r.id)!; add(r.id, rule.harm ?? rule.text, rule.text, r.path ?? []) }
    if (e.stuck.count > 0) add('stuck', ...stuck, e.stuck.path ?? [])
    else if ((e.recovery?.hopeless ?? 0) > 0) add('stuck', ...stuck, e.recovery?.path ?? [])
  }
  return out
}

/** What becomes of a finding's path on the map with the fix. Every state in it was really walked. */
export function afterFixOf(doc: MapDoc, f: Pick<Finding, 'path'>, now: ReplayRun, without: Map<string, ProgramRun>): AfterFix | null {
  // Out of room is not refused: the map cannot say what the fix does there.
  if (now.full !== null) return null
  const move = (id: string) => { const s = doc.steps.find((x) => x.id === id); return { step: id, actor: s?.actor ?? '', label: s?.label ?? id } }
  const path = toPath(doc, now), stop = path.length < f.path.length ? f.path[path.length] : null
  const differing = (a: PathStep, b: PathStep) => Object.keys(b.state).filter((k) => a.state[k] !== b.state[k])
  const index = path.findIndex((p, i) => differing(f.path[i], p).length > 0)
  // Where the fix first makes itself felt, and which part of it does.
  const at = index >= 0 ? index : path.length
  const because = index < 0 && !stop ? [] : [...without].filter(([, run]) => {
    const r = run.replays.get(now.key)
    if (!r || r.full !== null || r.path.length <= at) return false
    return differing(f.path[at], toPath(doc, r)[at]).length === 0
  }).map(([id]) => doc.safeguards.find((s) => s.id === id)?.label ?? id)
  return {
    path, ...(now.nodes ? { nodes: now.nodes } : {}), refused: stop ? move(stop.step) : null,
    instead: stop ? now.possible.map(move).filter((m) => m.actor === stop.actor) : [],
    ...(stop && doc.steps.find((s) => s.id === stop.step)?.only === 'before' ? { replaced: true as const } : {}),
    ...(index >= 0 ? { differs: { index, fields: differing(f.path[index], path[index]) } } : {}),
    ...(because.length > 0 ? { because } : {}), breaks: now.bad,
  }
}

export type CheckReport = { /** Names and values of the examples that map.json has no words for. */ wordless: string[]; /** Advice, no problem: repairs that no fault cuts. */ uncut?: Uncut; ok: boolean; engine: string; mapHash: string; problems: string[]; notes: string[] }

/** Everything that can be said before the user agreed: does it compile, do the ids match, do the examples hold. No exploration. */
export async function checkMap(mapDir: string, engine = currentEngine): Promise<CheckReport> {
  const map = await loadMap(mapDir)
  const { doc } = map, report: CheckReport = { ok: false, engine, mapHash: map.hash, problems: [...map.problems], notes: [], wordless: [] }
  if (report.problems.length > 0) return report
  for (const rule of doc.rules) if (!rule.harm?.trim()) report.problems.push(`rule ${rule.id}: harm is missing, the damage to a person when it breaks, for example "The customer pays twice."`)
  const compiled = await compileMap(map.source, engine)
  if (!compiled.ok && compiled.interrupted) { report.problems.push(compiled.error); return report }
  if (!compiled.ok) { report.problems.push((await compileFault(map, engine, compiled.error)).text); return report }
  await writeStamp(map, engine)
  const examples = examplesOf(doc, 'before')
  const runs: ProgramRun[] = []
  for (const loose of [{}, ...loosened(doc)]) runs.push(await runProgram(compiled.program, doc, { mode: 'examples', ...loose, examples }))
  const [normal] = runs
  if (normal.declared) report.problems.push(...idProblems(doc, normal.declared))
  if (normal.ending !== 'finished') report.problems.push(`the map crashed while playing the examples: ${normal.message.split('\n')[0]}`)
  report.problems.push(...badAllowed(normal.examples).map((b) => b.text))
  for (const rule of doc.rules) {
    if (rule.cannotBreak !== undefined) { report.notes.push(`rule "${rule.id}" says that nothing can break it; explore checks that, and the rule will not count as passed`); continue }
    const tries = runs.flatMap((r) => r.examples.filter((e) => e.rule === rule.id && e.kind === 'forbidden'))
    if (tries.some((t) => t.alarm && t.played === t.of)) continue
    const best = tries.reduce((a, b) => (b.played > a.played ? b : a), tries[0])
    if (!best) continue
    report.problems.push(best.played < best.of
      ? `the forbidden example of rule "${rule.id}" cannot be played in any variant, not even with every safeguard and assumption off: step ${best.played + 1} ("${rule.forbidden[best.played]}") is refused`
      : `the forbidden example of rule "${rule.id}" can be played, but the rule raises no alarm`)
  }
  const states = runs.flatMap((r) => r.examples.flatMap((e) => [e.start, ...e.path.map((s) => s.state)])).filter(Boolean)
  report.wordless = wordless(doc, states)
  if (states[0]) for (const name of Object.keys(doc.fields ?? {})) if (!(name in states[0])) report.problems.push(`fields: show() in map.blood gives no "${name}"`)
  for (const rule of doc.rules) if (normal.examples.some((e) => e.rule === rule.id && e.kind === 'forbidden' && e.alarm && e.played === e.of)) report.notes.push(`the forbidden example of rule "${rule.id}" is possible in the map as it is`)
  report.uncut = uncutRepairs(doc)
  report.ok = report.problems.length === 0
  return report
}

/** Writes nothing and judges nothing: every transition, for replaying the map on real code. */
export const exportTransitions = async (mapDir: string, opts: ExportOptions = {}): Promise<string[]> => { const { run, hash } = await everyState(mapDir, opts); return transitionLines(run, hash) }

/** The same as a map in memory, many times smaller than its lines. */
export const exportMap = async (mapDir: string, opts: ExportOptions = {}): Promise<ReadMap> => {
  const { run, hash } = await everyState(mapDir, { maxStates: READ_LIMIT, ...opts }), map = transitionMap(run, hash)
  run.states = []
  tidy()
  return map
}

type ExportOptions = { fixes?: string[]; /** Safeguards and assumptions switched off. */ off?: string[]; maxStates?: number; engine?: string }
async function everyState(mapDir: string, opts: ExportOptions): Promise<{ run: ProgramRun; hash: string }> {
  const map = await loadMap(mapDir)
  const compiled = await compileMap(map.source, opts.engine)
  if (!compiled.ok) throw new Error(`map.blood does not compile:\n${compiled.error}`)
  const limit = opts.maxStates ?? EXPORT_LIMIT
  const run = await runProgram(compiled.program, map.doc, { fixes: opts.fixes, off: opts.off, maxStates: limit, exportUpTo: limit })
  if (run.ending === 'memory') throw new TooLarge('the map could not be exported: its states do not fit into the memory')
  if (run.ending === 'finished' && !run.summary?.complete) throw new TooLarge(`the map could not be exported: more than ${limit} states`, limit)
  if (run.ending !== 'finished') throw new Error(`the map could not be exported: ${run.message}`)
  return { run, hash: map.hash }
}
