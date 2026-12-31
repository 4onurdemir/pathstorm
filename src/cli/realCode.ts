/** `bind` and `prove`: reads the agent's settings file, runs the binding part, stores the outcome beside the run. */
import { existsSync } from 'node:fs'
import { isAbsolute, join, resolve } from 'node:path'
import type { Finding } from '../contract.ts'
import type { BindingInput, RaceFit, CallSpec, DbTarget, KnownWrites, ProofOptions, RaceResult, RaceSpec, Source } from '../bind/index.ts'
import type { FullRun, RaceRow, SavedBinding, SavedProof } from '../report/run.ts'
import { withFrozen } from './frozen.ts'
import { EXIT, readJson, Stop, writeJson, type Project } from './project.ts'
import { settingsProblems, type QuickResult, type SteppedNews, type SteppedOptions, type SteppedResult } from '../bind/stepped.ts'
import type { ReadMap } from '../bind/transitions.ts'
import { withDatabase as onDatabase } from '../bind/withDatabase.ts'
import type { Scenario } from '../scenarios/index.ts'
import { caseOf, runCases, testWords, type CaseResult, type Texts } from '../tests-out/index.ts'
import { guideTo, type BindPart, type EnginePart, type LoadedMap } from './tools.ts'
import type { Lang, Text } from './text.ts'

type Driver = { command: string[]; cwd?: string; env?: Record<string, string>; timeoutMs?: number }
type Database = {
  /** "temporary": the tool starts its own MySQL server and removes it afterwards. */
  database?: 'temporary' | DbTarget
  /** SQL file that makes the tables. Only for a temporary server. */
  schema?: string
  allowDatabase?: string
}
export type BindConfig = Database & {
  driver: Driver
  calls?: Record<string, CallSpec>; skip?: string[]; notObserved?: string[]
  /** Default: the `writes` of the steps in map.json. */
  writes?: KnownWrites
  /** `a` and `b` in `steps` are the steps of the map behind the two racing calls; default: from `calls`. */
  races?: { name: string; race: RaceSpec; steps?: { a: string[]; b: string[] } }[]
  /** Planned safeguards that are in this code already. */
  fixes?: string[]
  /** Overlapping requests walked step by step, each step compared: the fields of `steppedReplay` in src/bind/stepped.ts. */
  stepped?: Pick<SteppedOptions, 'requests' | 'byHand' | 'nothingToDo' | 'skip' | 'notObserved' | 'maxMs' | 'patienceMs'>
}
export type ProveConfig = Database & Pick<ProofOptions, 'carry' | 'race' | 'holdFixed' | 'repeats'> & { driver: Driver; old: Source; fixed?: Source; fix?: { summary: string; diff?: string } }

export const BIND_HELP = {
  driver: { command: ['php', 'driver.php'], cwd: '.', env: {} },
  database: 'temporary', schema: 'tests/schema.sql',
  calls: { buy: { steps: ['read', 'write'], when: { request: 'Idle' } } },
  skip: ['process_dies'], notObserved: ['request'],
  races: [{ name: 'two buyers', race: { a: 'buy_a', b: 'buy_b', holdA: { before: '^update items' }, rule: { id: 'never_oversold', text: '...', holds: [{ left: { name: 'stock' }, op: '>=', right: { value: 0 } }] } } }],
}
export const PROVE_HELP = {
  old: { repo: '.', ref: 'HEAD' }, fixed: { folder: '.' }, carry: { 'driver.php': 'tests/driver.php' },
  driver: { command: ['php', 'driver.php'] }, database: 'temporary', schema: 'tests/schema.sql',
  race: BIND_HELP.races[0]!.race, fix: { summary: 'what the fix does' },
}

function readConfig<T>(p: Project, path: string, t: Text, doc: string): T {
  const full = isAbsolute(path) ? path : resolve(p.root, path)
  if (!existsSync(full)) throw new Stop(t.needConfig(full, doc), EXIT.missing)
  return readJson<T>(full)!
}
const at = (p: Project, path: string) => (isAbsolute(path) ? path : join(p.root, path))
const requireCommand = (d: Driver | undefined) => {
  if (!Array.isArray(d?.command) || d.command.length === 0) throw new Stop('driver.command is missing, for example ["php", "driver.php"]')
}

export { statementsOf } from '../bind/withDatabase.ts'

/** Runs `work` with the database the settings name, and always stops a server started here. */
function withDatabase<T>(p: Project, bind: BindPart, c: Database, work: (db: DbTarget | undefined) => Promise<T>): Promise<T> {
  if (c.database !== 'temporary' && c.schema) throw new Stop('"schema" is only run on a temporary server; set "database": "temporary"')
  return c.database === undefined ? work(undefined) : onDatabase(c.database, c.schema && at(p, c.schema), work, bind.startTempMysql)
}

/** The scenarios on the real code, with the settings of `bind`. The outcome is not stored with a run: it is about the code of this moment. */
export async function testRun(p: Project, map: LoadedMap, scenarios: Scenario[], forms: ReadMap[], path: string, lang: Lang, t: Text, onResult: (r: CaseResult) => void): Promise<{ texts: Texts; results: CaseResult[] }> {
  const c = readTestConfig(p, map, path, t), { requests, byHand, nothingToDo, skip, notObserved, patienceMs } = c.stepped!
  const stepped = { requests, byHand, nothingToDo, skip, notObserved, patienceMs }, driver = { ...c.driver, cwd: at(p, c.driver.cwd ?? '.') }
  const cases = scenarios.map((s) => caseOf(s, map.doc, forms, stepped)), texts = { rules: Object.fromEntries(map.doc.rules.map((r) => [r.id, r.text])), steps: Object.fromEntries(map.doc.steps.map((s) => [s.id, s.label])) }
  return { texts, results: await runCases(cases, { driver, stepped, allowDatabase: c.allowDatabase, texts, words: testWords[lang] }, c.database!, c.schema && at(p, c.schema), onResult) }
}
/** Everything that can be wrong with the settings is said before the maps are read, which takes a while. */
export function readTestConfig(p: Project, map: LoadedMap, path: string, t: Text): BindConfig {
  const c = readConfig<BindConfig>(p, path, t, guideTo('binding'))
  requireCommand(c.driver)
  if (!c.stepped || !c.database) throw new Stop(t.testsNeedStepped(path))
  if (c.database !== 'temporary' && c.schema) throw new Stop('"schema" is only run on a temporary server; set "database": "temporary"')
  const wrong = settingsProblems(map.doc.steps.map((s) => s.id), c.stepped)
  if (wrong.length) throw new Stop(`"stepped" in ${path}:\n${wrong.map((w) => `- ${w}`).join('\n')}`)
  return c
}

/** Milliseconds per part of the work, for whoever decides whether more of it is worth the time. */
export type Took = { total: number; server?: number; oneByOne?: number; races?: number; overlapping?: number }
const clock = (took: Took) => async <T>(part: Exclude<keyof Took, 'total'>, work: () => Promise<T>): Promise<T> => {
  const from = performance.now()
  try { return await work() } finally { took[part] = Math.round((took[part] ?? 0) + performance.now() - from) }
}

function checkedStepped(bind: BindPart, map: LoadedMap, stepped: NonNullable<BindConfig['stepped']>, path: string): void {
  const wrong = bind.settingsProblems(map.doc.steps.map((s) => s.id), stepped)
  if (wrong.length) throw new Stop(steppedSlips(path, wrong))
}
const steppedSlips = (path: string, wrong: string[]) => `"stepped" in ${path}:\n${wrong.map((w) => `- ${w}`).join('\n')}`

/** Said while the rest still runs. */
const newsOf = (t: Text, tell: (line: string) => void) => (n: SteppedNews) => {
  if (n.kind === 'difference') tell(t.newsDifference(n.difference.step, n.difference.kind, n.difference.path))
  else if (n.walk.reached) tell(t.newsPath(n.walk.rule))
}

export type SavedQuick = QuickResult & { mapHash: string; at: string; took: Took }

/** The ways of the findings and the named steps only. Kept apart from binding.json: it never counts as a comparison. */
export async function quickRun(p: Project, engine: EnginePart, bind: BindPart, map: LoadedMap, run: FullRun, path: string, steps: string[], t: Text, tell: (line: string) => void): Promise<SavedQuick> {
  const from = performance.now(), took: Took = { total: 0 }, time = clock(took)
  const c = readConfig<BindConfig>(p, path, t, guideTo('binding'))
  requireCommand(c.driver)
  if (!c.stepped) throw new Stop(t.quickNeedsStepped)
  checkedStepped(bind, map, c.stepped, path)
  const strange = steps.filter((s) => !map.doc.steps.some((x) => x.id === s))
  if (strange.length) throw new Stop(t.unknownSteps(strange.join(', ')))
  const bugPaths = bugPathsOf(run), stepped = c.stepped
  if (!Object.keys(bugPaths).length && !steps.length) throw new Stop(t.quickNeedsSteps)
  const driver = { ...c.driver, cwd: at(p, c.driver.cwd ?? '.') }
  const transitions = await withFrozen(map, (dir) => engine.exportTransitions(dir, { fixes: c.fixes ?? [] }))
  const { maxMs: _, ...settings } = stepped, begun = performance.now()
  const result = await withDatabase(p, bind, c, async (db) => {
    took.server = Math.round(performance.now() - begun)
    if (!db) throw new Stop('"stepped" needs a database')
    return time('overlapping', () => bind.quickLook({ driver, transitions, ...settings, bugPaths, db, allowDatabase: c.allowDatabase, onNews: newsOf(t, tell) }, steps))
  })
  took.total = Math.round(performance.now() - from)
  const saved: SavedQuick = { mapHash: map.hash, at: new Date().toISOString(), ...result, took }
  writeJson(join(p.runDir(run.runId), 'quick.json'), saved)
  return saved
}

/** The engine's shortest way to every broken rule of the code as it is. */
function bugPathsOf(run: FullRun): Record<string, string[]> {
  const before = run.result.explorations.find((e) => e.variant === 'before')
  return Object.fromEntries((before?.rules ?? []).filter((r) => r.outcome === 'broken' && r.path?.length).map((r) => [r.id, r.path!.map((s) => s.step)]))
}

export async function bindRun(p: Project, engine: EnginePart, bind: BindPart, map: LoadedMap, run: FullRun, path: string, t: Text, tell: (line: string) => void = () => {}): Promise<SavedBinding & { took: Took }> {
  const from = performance.now(), took: Took = { total: 0 }, time = clock(took)
  const c = readConfig<BindConfig>(p, path, t, guideTo('binding'))
  requireCommand(c.driver)
  const driver = { ...c.driver, cwd: at(p, c.driver.cwd ?? '.') }
  const transitions = await withFrozen(map, (dir) => engine.exportTransitions(dir, { fixes: c.fixes ?? [] }))
  const known = Object.fromEntries(map.doc.steps.flatMap((s) => { const w = (s as { writes?: string[] }).writes; return w ? [[s.id, w]] : [] }))
  const writes = c.writes ?? (Object.keys(known).length > 0 ? known : undefined)

  // Before a server starts: the walk over whole requests can take minutes, and a slip here would only show after it.
  if (c.stepped) checkedStepped(bind, map, c.stepped, path)

  const begun = performance.now()
  const saved = await withDatabase(p, bind, c, async (db): Promise<SavedBinding> => {
    took.server = Math.round(performance.now() - begun)
    // The driver may lack a call that only the last part needs.
    if (c.stepped && db && (c.calls || c.races?.length)) {
      const wrong = await bind.driverProblems({ driver, transitions, db, allowDatabase: c.allowDatabase, stepped: c.stepped })
      if (wrong.length) throw new Stop(steppedSlips(path, wrong))
    }
    const notes: string[] = [], races: RaceRow[] = [], raced: NonNullable<BindingInput['races']> = []
    // With "stepped" alone, whole requests are only driven step by step; "calls" asks for the other walk too.
    const settings = { calls: c.calls, skip: c.skip, notObserved: c.notObserved }
    const r = c.stepped && !c.calls ? undefined : await time('oneByOne', () => bind.replay({ driver, transitions, ...settings, db, allowDatabase: c.allowDatabase, writes: db ? writes : undefined }))
    if (r) notes.push(...r.notes)
    if (r?.difference) tell(t.newsDifference(r.difference.step, 'one at a time', r.difference.path.filter((x) => x.accepted).map((x) => x.step)))
    if (c.races?.length) {
      const bench = await bind.Bench.open(db, c.allowDatabase), list = c.races
      try {
        await time('races', async () => {
          for (const one of list) {
            const { row, result, fit } = compareRace(bind, transitions, c, one, await bind.race(bench, driver, one.race))
            races.push(row); raced.push({ result, fit })
            if (row.fits === false) tell(t.newsRace(row.name))
          }
        })
      } finally { await bench.close() }
    }
    let w: SteppedResult | undefined
    if (c.stepped) {
      if (!db) throw new Stop('"stepped" needs a database')
      const stepped = c.stepped
      w = await time('overlapping', () => bind.steppedReplay({ driver, transitions, ...stepped, bugPaths: bugPathsOf(run), db, allowDatabase: c.allowDatabase, onNews: newsOf(t, tell) }))
      if (r) notes.push(`one request at a time: ${r.outcome}, ${r.binding.checked}/${r.binding.total}${r.reason ? `, ${r.reason}` : ''}`)
      notes.push(...w.notes, ...w.notDriven.map((n) => `${n.transitions} transition(s) not driven: ${n.reason}`), `neighbouring steps of different requests: ${w.pairs.covered}/${w.pairs.total}`,
        ...w.bugPaths.map((b) => `path to ${b.rule}: ${b.reached ? 'the real code goes there' : `${b.walked} of ${b.steps.length} steps walked${b.reason ? `, ${b.reason}` : ''}`}`))
      // All of them at once, so that one repair can answer more than one.
      const others = w.differences.slice(1), seen = others.slice(0, 5).map((d) => `${d.step}: ${d.kind}${d.differs.length ? ` (${d.differs.join(', ')})` : ''}, ${d.times} time(s)`)
      if (others.length) notes.push(`${others.length} more kind(s) of difference; some may follow from the first: ${seen.join('; ')}`)
      if (c.stepped.byHand?.length) notes.push(`done by hand in the driver: ${c.stepped.byHand.join(', ')}`)
    }
    if (!r?.writeLog) notes.push('the writes of the code were not compared with the map')
    const { unmappedWrites, ...binding } = bind.bindingOf({ ...(r ? { replay: { options: settings, result: r } } : {}), ...(w ? { stepped: { options: c.stepped!, result: w } } : {}), races: raced })
    const worse = w && w.outcome !== 'match' ? w : r && r.outcome !== 'match' ? r : w ?? r!, difference = w?.differences[0] ?? r?.difference, tamperCheck = w?.tamperCheck ?? r?.tamperCheck
    return {
      mapHash: map.hash, at: new Date().toISOString(), outcome: worse.outcome, notes, races,
      // An empty list means "compared, nothing unknown", so it is only given when the writes were compared.
      binding: { ...binding, ...(r?.writeLog ? { unmappedWrites } : {}) },
      ...(worse.reason ? { reason: worse.reason } : {}), ...(difference ? { difference } : {}), ...(tamperCheck ? { tamperCheck } : {}),
      ...(r?.writeLog?.split.length ? { splitWrites: r.writeLog.split.map((x) => `${x.call}: ${x.commits} commits, ${x.mapSteps} steps in the map`) } : {}),
    }
  })
  took.total = Math.round(performance.now() - from)
  writeJson(join(p.runDir(run.runId), 'binding.json'), { ...saved, took })
  return { ...saved, took }
}

function compareRace(bind: BindPart, transitions: string | readonly string[], c: BindConfig, one: NonNullable<BindConfig['races']>[number], result: RaceResult): { row: RaceRow; result: RaceResult; fit: RaceFit | null } {
  const row: RaceRow = { name: one.name, outcome: result.outcome, ending: result.ending, heldAt: result.heldAt, fits: null, ...(result.reason ? { reason: result.reason } : {}) }
  if (result.outcome === 'invalid') return { row, result, fit: null }
  const stepsOf = (call: string) => { const s = c.calls?.[call]; return s ? (Array.isArray(s) ? s : s.steps) : [call] }
  try {
    const fit = bind.raceFitsMap(bind.parseTransitions(transitions), one.steps?.a ?? stepsOf(one.race.a), one.steps?.b ?? stepsOf(one.race.b), result, c.notObserved)
    row.fits = fit.fits
    if (!fit.fits) row.reason = `the code ended at ${JSON.stringify(fit.actual)}, the map allows ${JSON.stringify(fit.allowed)}`
    return { row, result, fit }
  } catch (e) { row.reason = (e as Error).message; return { row, result, fit: null } }
}

export async function proveFinding(p: Project, bind: BindPart, run: FullRun, finding: Finding, path: string, t: Text): Promise<SavedProof> {
  const c = readConfig<ProveConfig>(p, path, t, guideTo('binding'))
  requireCommand(c.driver)
  if (!c.race?.rule) throw new Stop('race.rule is missing')
  if (c.race.rule.id !== finding.ruleId) throw new Stop(t.otherRule(c.race.rule.id, finding.ruleId))
  if (!c.old) throw new Stop('"old" is missing: { "repo": ".", "ref": "<commit>" } or { "folder": "<folder>" }')
  if (c.database === undefined) throw new Stop('"database" is missing; use "temporary"')
  const place = (s: Source): Source => ('folder' in s ? { folder: at(p, s.folder) } : { repo: at(p, s.repo), ref: s.ref })
  const { cwd: _, ...driver } = c.driver
  const r = await withDatabase(p, bind, c, (db) => bind.prove({
    old: place(c.old), fixed: place(c.fixed ?? c.old), carry: Object.fromEntries(Object.entries(c.carry ?? {}).map(([to, from]) => [to, at(p, from)])),
    driver, race: c.race, holdFixed: c.holdFixed, repeats: c.repeats, allowDatabase: c.allowDatabase, db: db!,
  }))
  const output = [r.why, ...new Set([r.overlappedOld, r.serialOld, r.overlappedFixed].flatMap((s) => s.reasons)), ...(c.fixed ? [] : ['no fixed code was given'])].join('; ')
  const proof = {
    overlappedOld: r.overlappedOld.colour, serialOld: r.serialOld.colour,
    // Without a fix the third run is the old code again and says nothing about a fix.
    overlappedFixed: c.fixed ? r.overlappedFixed.colour : 'invalid', verdict: r.verdict,
    holds: r.sweepFixed.map((s) => ({ before: s.at, colour: s.result.outcome })), output,
  } as unknown as SavedProof['proof']
  const saved: SavedProof = { mapHash: run.result.mapHash, at: new Date().toISOString(), findingId: finding.id, verdict: r.verdict, why: r.why, proof, ...(c.fix ? { fix: { summary: c.fix.summary, diff: c.fix.diff ?? '' } } : {}) }
  writeJson(join(p.runDir(run.runId), 'proofs', `${finding.id}.json`), saved)
  return saved
}
