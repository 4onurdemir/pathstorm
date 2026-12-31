/** All commands as functions. The command line and the MCP server call the same ones. */
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import type { Exploration, Finding, MapDoc } from '../contract.ts'
import { reportHtml } from '../report/html.ts'
import { loadRun, type Context, type FullRun, type Words } from '../report/run.ts'
import { reportText, shortText } from '../report/text.ts'
import { reportWords } from '../report/words.ts'
import { noteText } from '../report/reasons.ts'
import { BadIdeas, coverageText, entryOf, FORMATS, formatEntries, formatScenarios, LEVELS, makeScenarios, mergedText, mergeIdeas, parseIdeas, scenarioWords, topRows, topText, type Idea, type Variant } from '../scenarios/index.ts'
import { parseTransitions } from '../bind/transitions.ts'
import { makeQuestions, questionsNote, questionsText as openQuestionsText, questionWords } from '../questions/index.ts'
import { askAsAgreed } from './agreed.ts'
import { withFrozen, readMap } from './frozen.ts'
import { withLock } from './lock.ts'
import { approve, closeWork, keep, keptMap, markProposed, readRules, rememberBadPaths, requireApproval, standing } from './approval.ts'
import { changeText } from './loosen.ts'
import { judgeNeeded, neededText, questions, questionsText } from './needed.ts'
import { EXIT, Project, readJson, safeId, Stop, writeJson } from './project.ts'
import { proposal, ruleNews } from './propose.ts'
import { bindRun, proveFinding, quickRun, type SavedQuick, type Took } from './realCode.ts'
import { frameLang, languageName, requireLanguage, sameLanguage, type Chosen } from './language.ts'
import { texts, type Lang, type Text } from './text.ts'
import { packageRoot, type EnginePart, type LoadedMap, type Tools } from './tools.ts'

export type Ctx = {
  cwd: string; env: NodeJS.ProcessEnv; home: string; tools: Tools
  /** Progress and remarks that are not the result. */
  log(line: string): void
  /** A result that is known before the command ends. Default: `log`. */
  news?(line: string): void
  /** Prints a result line right away, for commands that keep running. */
  announce(line: string): void
  stdin(): Promise<string>
  /** Asks a person at the terminal; undefined when nobody can be asked. */
  ask?: (question: string) => Promise<string>
  signal?: AbortSignal
}
export type Args = Record<string, unknown>
export type Outcome = { code: number; text: string; data: Record<string, unknown> }
type Setup = { project: Project; lang: Lang; t: Text; engine: EnginePart }

const str = (v: unknown) => (typeof v === 'string' ? v : undefined)
const tellOf = (ctx: Ctx) => (line: string) => (ctx.news ?? ctx.log).call(ctx, line)
const seconds = (ms: number) => (ms < 9950 ? (ms / 1000).toFixed(1) : String(Math.round(ms / 1000)))
const tookText = (t: Text, k: Took) => t.took(seconds(k.total), (['server', 'oneByOne', 'races', 'overlapping'] as const).filter((x) => k[x] !== undefined).map((x) => `${t.tookParts[x]} ${seconds(k[x]!)}`).join(', '))
const words = (v: unknown) => (Array.isArray(v) ? v.map(String) : str(v)?.split(',').map((x) => x.trim()).filter(Boolean))

async function open(ctx: Ctx, args: Args): Promise<Setup> {
  const lang = frameLang(args.lang, ctx)
  return { project: Project.find(ctx.cwd, ctx.home), lang, t: texts[lang], engine: await ctx.tools.engine() }
}

async function load(s: Setup, args: Args): Promise<{ id: string; map: LoadedMap }> {
  const id = s.project.existingMap(str(args.map))
  return { id, map: readMap(s.project.mapDir(id)) }
}

export async function needed(ctx: Ctx, args: Args): Promise<Outcome> {
  const lang = frameLang(args.lang, ctx)
  if (args.answers === undefined) return { code: EXIT.ok, text: questionsText(lang), data: { questions: questions(lang) } }
  let input: unknown = args.answers
  if (typeof input === 'string') {
    const raw = input === '-' ? await ctx.stdin() : input.trimStart().startsWith('{') ? input : readFileSync(resolve(ctx.cwd, input), 'utf8')
    try { input = JSON.parse(raw) } catch (e) { throw new Stop(`the answers are not valid JSON: ${(e as Error).message}`) }
  }
  const n = judgeNeeded(input, Project.find(ctx.cwd, ctx.home), lang)
  return { code: n.verdict === 'NOT_ENOUGH_INFO' ? EXIT.undecided : EXIT.ok, text: neededText(n, lang), data: { ...n } }
}

const templateDir = join(packageRoot, 'engine/template')

export async function newMap(ctx: Ctx, args: Args): Promise<Outcome> {
  const { project, t, lang } = await open(ctx, args), id = safeId(str(args.map), 'map'), dir = project.mapDir(id), chosen = requireLanguage(ctx, project, lang)
  if (existsSync(dir)) throw new Stop(t.exists(id))
  mkdirSync(dir, { recursive: true })
  cpSync(templateDir, dir, { recursive: true })
  const doc = readJson<MapDoc>(join(dir, 'map.json'))!
  writeJson(join(dir, 'map.json'), { ...doc, id, language: chosen.code })
  return { code: EXIT.ok, text: [t.made(dir), remind(t, chosen)].join('\n'), data: { map: id, dir, language: chosen.code } }
}

const remind = (t: Text, chosen: Chosen) => t.writeIn(languageName(chosen.code), chosen.code)

/** Compiles and plays the examples, and looks at the places in the code. Says nothing about bugs. */
async function inspect(s: Setup, map: LoadedMap, chosen: Chosen): Promise<{ problems: string[]; wordless: string[]; uncut: { uncut: string[]; unmarked: string[] } }> {
  const report = await withFrozen(map, (dir) => s.engine.checkMap(dir)), problems = [...report.problems]
  if (map.problems.length === 0) {
    const folder = basename(map.dir)
    if (!sameLanguage(map.doc.language, chosen.code)) problems.unshift(s.t.otherLanguage(map.doc.language, chosen.code))
    if (map.doc.id !== folder) problems.push(s.t.idIsFolder(map.doc.id, folder))
    const refs = [...map.doc.steps, ...map.doc.safeguards].flatMap((x) => x.refs.map((r) => ({ id: x.id, ...r })))
      .concat(map.doc.rules.flatMap((r) => r.source.flatMap((q) => (q.ref ? [{ id: r.id, ...q.ref }] : []))))
    for (const r of refs) { const wrong = s.project.refProblem(r.file, r.line); if (wrong) problems.push(`${r.id}: ${wrong}`) }
  }
  if (existsSync(join(templateDir, 'map.blood')) && readFileSync(join(templateDir, 'map.blood'), 'utf8') === map.source) problems.push(s.t.stillTemplate)
  return { problems, wordless: report.wordless ?? [], uncut: report.uncut ?? { uncut: [], unmarked: [] } }
}

export async function check(ctx: Ctx, args: Args): Promise<Outcome> {
  const s = await open(ctx, args), chosen = requireLanguage(ctx, s.project, s.lang), { id, map } = await load(s, args), { problems, wordless, uncut } = await inspect(s, map, chosen)
  const named = (id: string) => `- ${id}: ${map.doc.steps.find((x) => x.id === id)?.label ?? ''}`
  const words = [...(wordless.length ? [s.t.wordless, ...wordless.map((w) => `- ${w}`)] : []), ...(uncut.uncut.length ? [s.t.uncut, ...uncut.uncut.map(named)] : []), ...(uncut.unmarked.length ? [s.t.unmarkedRepairs, ...uncut.unmarked.map(named)] : [])]
  const extra = { language: chosen.code, wordless, uncutRepairs: uncut.uncut, unmarkedRepairs: uncut.unmarked, reminder: remind(s.t, chosen) }
  // The engine also notes which forbidden example the map can already do. That is a result, and results wait for the "ok".
  return problems.length === 0 ? { code: EXIT.ok, text: [s.t.checkOk, ...words, extra.reminder].join('\n'), data: { ok: true, map: id, mapHash: map.hash, problems, ...extra } }
    : { code: EXIT.broken, text: [s.t.checkBad, ...problems.map((p) => `- ${p}`), ...words, extra.reminder].join('\n'), data: { ok: false, map: id, mapHash: map.hash, problems, ...extra } }
}

export async function propose(ctx: Ctx, args: Args): Promise<Outcome> {
  const s = await open(ctx, args), chosen = requireLanguage(ctx, s.project, s.lang), { id, map } = await load(s, args), { problems } = await inspect(s, map, chosen)
  if (problems.length > 0) return { code: EXIT.broken, text: [s.t.checkBad, ...problems.map((p) => `- ${p}`)].join('\n'), data: { ok: false, map: id, problems } }
  const { t } = s, spoken = sameLanguage(chosen.code, s.lang)
  const now = standing(s.project, id, map)
  if (now.state === 'go' && now.sameMeaning) return { code: EXIT.ok, text: t.announceOnly, data: { ok: true, map: id, mapHash: map.hash, approvalNeeded: false, message: t.announceOnly } }
  const news = ruleNews(map.doc, id, readRules(s.project)), message = proposal(map.doc, news, t, heaviestAssumption(s.project, id))
  const name = markProposed(s.project, id, map, message, [...news.fresh, ...news.changed, ...news.gone].map((r) => r.id))
  const loose = (now.state === 'go' ? now.changes : []).filter((c) => c.weight !== 'other').map((c) => changeText(c, s.lang))
  ctx.log(s.t.sendAsIs)
  if (!spoken) ctx.log(t.translateFrame(languageName(chosen.code)))
  ctx.log(remind(t, chosen))
  ctx.log(s.t.messageName(name))
  if (loose.length) ctx.log([s.t.looserHere, ...loose.map((l) => `- ${l}`)].join('\n'))
  return { code: EXIT.ok, text: message, data: { ok: true, map: id, mapHash: map.hash, approvalNeeded: true, message, messageId: name, loosened: loose, language: chosen.code, next: spoken ? s.t.sendAsIs : `${s.t.sendAsIs} ${t.translateFrame(languageName(chosen.code))}` } }
}

/** From the last run that switched every assumption off: the one that broke most rules. Else the first the agent wrote. */
function heaviestAssumption(p: Project, id: string): string | undefined {
  for (const run of p.runs()) {
    if (readJson<Context>(join(p.runDir(run), 'context.json'))?.mapId !== id) continue
    const table = readJson<{ assumptionTable?: { assumption: string; brokenRules: string[] }[] }>(join(p.runDir(run), 'result.json'))?.assumptionTable
    if (table?.length) return [...table].sort((a, b) => b.brokenRules.length - a.brokenRules.length)[0]!.assumption
  }
  return undefined
}

export async function approveMap(ctx: Ctx, args: Args): Promise<Outcome> {
  const s = await open(ctx, args), reply = str(args.reply)
  if (reply === undefined) throw new Stop(s.t.needReply)
  const { id, map } = await load(s, args), { approval, plain } = approve(s.project, id, map, reply, s.t, { message: str(args.message), relayedBy: str(args['relayed-by']) })
  return { code: EXIT.ok, text: [s.t.approved, ...(plain ? [] : [s.t.notPlain])].join('\n'), data: { ok: true, map: id, mapHash: map.hash, at: approval.at, plainOk: plain, note: plain ? undefined : s.t.notPlain } }
}

/** The worst exploration decides: a fix that works on the map does not make the code of today clean. */
export function exitOf(list: Exploration[]): number {
  if (list.some((e) => e.verdict === 'POSSIBLE_BUG')) return EXIT.found
  if (list.length === 0 || list.some((e) => e.verdict === 'BROKEN_MAP')) return EXIT.broken
  return list.every((e) => e.verdict === 'NO_BUG_PATH') ? EXIT.ok : EXIT.undecided
}

const brief = (run: FullRun) => ({
  runId: run.runId, state: run.state, map: run.mapId, binding: run.result.binding, loosened: run.result.loosened, changed: run.changed, notCovered: run.result.notCovered,
  explorations: run.result.explorations.map(({ variant, verdict, reason, states, edges, depth, rules, stuck, boundsHit, steps }) => ({
    variant, verdict, reason, states, edges, depth, rules: rules.map((r) => ({ id: r.id, outcome: r.outcome, path: r.path?.map((p) => p.step) })), stuck: stuck.count, boundsHit, idleSteps: steps.filter((x) => x.changedState === 0).map((x) => x.id),
  })),
  findings: run.result.findings.map((f) => ({ id: f.id, ruleId: f.ruleId, status: f.status, path: f.path.map((p) => p.step), refs: f.refs })),
})

export async function explore(ctx: Ctx, args: Args): Promise<Outcome> {
  const from = performance.now(), s = await open(ctx, args), { id, map } = await load(s, args), ok = requireApproval(s.project, id, map, s.t), { approval, changes, askAgain } = ok
  if (changes.length > 0) ctx.log(s.t.mapChanged(changes.length))
  else if (s.project.runs().some((r) => readJson<Context>(join(s.project.runDir(r), 'context.json'))?.mapId === id)) ctx.log(s.t.announceOnly)
  const max = args['max-states'] ?? args.maxStates
  if (max !== undefined && !(Number.isInteger(Number(max)) && Number(max) > 0)) throw new Stop('--max-states must be a whole number above 0')
  const runId = str(args.runId) ?? s.engine.newRunId(), runDir = s.project.runDir(runId)
  keep(s.project, id, map)
  writeJson(join(runDir, 'context.json'), {
    mapId: id, mapHash: map.hash, approval: { userReply: approval.userReply, at: approval.at, ...(approval.relayedBy ? { relayedBy: approval.relayedBy } : {}) },
    changes, askAgain: askAgain.map((a) => a.rule),
  } satisfies Context)
  let told = 0, withFix = false
  const label = (step: string) => map.doc.steps.find((x) => x.id === step)?.label ?? step
  const fix = words(args.fix), limits = { signal: ctx.signal, ...(fix ? { after: fix } : {}), ...(max === undefined ? {} : { maxStates: Number(max) }) }
  // Before the run itself: whoever follows it takes its last line for the end, so everything has to be there by then.
  if (askAgain.length > 0) {
    ctx.log(s.t.askingAgreed(askAgain.length))
    writeJson(join(runDir, 'agreed.json'), await askAsAgreed(s.engine, askAgain.map((a) => ({ rule: a.rule, from: keptMap(s.project, id, a.mapHash) })), map, limits))
  }
  const result = await withFrozen(map, (dir) => s.engine.exploreMap(dir, {
    ...limits, runDir, runId, ...(args.quick ? { tables: false, notTried: [s.t.exploreQuick] } : {}),
    onEvent: (e) => {
      if (e.t === 'phase' && e.name === 'recheck') withFix = true
      if (e.t === 'found') tellOf(ctx)(s.t.newsFound(map.doc.rules.find((r) => r.id === e.ruleId)?.text ?? e.ruleId, (e.path ?? []).map(label).join(' > '), withFix))
      if (e.t === 'progress' && e.elapsedMs - told > 3000) { told = e.elapsedMs; ctx.log(s.t.exploring(e.states, e.depth, Math.round(e.elapsedMs / 1000))) }
    },
  }))
  if (result.mapHash !== map.hash) throw new Stop('the engine explored another map than the one that was checked', EXIT.broken)
  rememberBadPaths(s.project, id, runId, result.explorations.filter((e) => e.variant === 'before').flatMap((e) => e.rules.filter((r) => r.path?.length).map((r) => ({ ruleId: r.id, steps: r.path!.map((p) => p.step) }))))
  // Read back from disk, so that what is shown is what a later report will show.
  const run = await loadRun(s.project, s.engine, runId, s.lang)
  const partial = run.result.explorations.some((e) => e.verdict === 'PARTIAL'), tookMs = Math.round(performance.now() - from)
  return { code: exitOf(run.result.explorations), data: { ...brief(run), quick: args.quick === true, tookMs }, text: [shortText(run, s.lang), ...(partial ? [s.t.partialNote] : []), ...(args.quick ? [s.t.exploreQuick] : []), '', s.t.took(seconds(tookMs), ''), s.t.runName(runId), nextStep(s.t, id, run)].join('\n') }
}

/** What the agent does now. The page is not mentioned: it is for the end. */
function nextStep(t: Text, id: string, run: FullRun): string {
  const open = run.result.findings.filter((f) => f.status === 'possible').map((f) => f.id), verdicts = run.result.explorations.map((e) => e.verdict)
  if (open.length) return t.nextBugs(id, run.runId, open.join(', '))
  return verdicts.every((v) => v === 'NO_BUG_PATH') ? t.nextClean(id, run.runId) : t.nextRepair
}

/** Orders worth testing, from the map of the code as it is. They show which rules can break, so they wait for the ok like every result. */
export async function scenarios(ctx: Ctx, args: Args): Promise<Outcome> {
  const s = await open(ctx, args), one = <T extends string>(name: string, all: readonly T[], or: T): T => {
    const v = args[name] ?? or
    if (!all.includes(v as T)) throw new Stop(s.t.oneOf(`--${name}`, all.join(', ')))
    return v as T
  }
  const level = one('level', LEVELS, 'step'), format = one('format', FORMATS, 'table'), count = args.count === undefined ? undefined : Number(args.count)
  if (count !== undefined && !(Number.isInteger(count) && count > 0)) throw new Stop(s.t.wholeNumber('--count'))
  const topCount = args.top === undefined ? 10 : Number(args.top)
  if (!(Number.isInteger(topCount) && topCount > 0)) throw new Stop(s.t.wholeNumber('--top'))
  const { id, map } = await load(s, args), file = str(args.ideas)
  let ideas: Idea[] | undefined
  if (file !== undefined) {
    const path = resolve(ctx.cwd, file)
    if (!existsSync(path)) throw new Stop(s.t.noIdeas(path))
    try { ideas = parseIdeas(readFileSync(path, 'utf8'), map.doc) } catch (e) { if (e instanceof BadIdeas) throw new Stop(`${path}\n${e.message}`); throw e }
  }
  // An example that ships with the tool was explored without an ok; its unchanged map needs none here either.
  if (!s.project.runs().some((r) => { const c = readJson<Context>(join(s.project.runDir(r), 'context.json')); return c?.example && c.mapId === id && c.mapHash === map.hash })) requireApproval(s.project, id, map, s.t)
  const w = scenarioWords[s.lang], { set, merged } = await withFrozen(map, async (dir) => {
    const full = parseTransitions(await s.engine.exportTransitions(dir)), without: Variant[] = []
    for (const guard of [...map.doc.safeguards.filter((g) => !g.planned), ...map.doc.assumptions]) {
      // A looser map can be too large, or show too little. That is said in the result and does not end the command.
      try { without.push({ id: guard.id, map: parseTransitions(await s.engine.exportTransitions(dir, { off: [guard.id] })) }) } catch (e) { without.push({ id: guard.id, reason: (e as Error).message }) }
    }
    // With ideas the limit is for the merged list.
    const set = makeScenarios(full, map.doc, w, { level, without, ...(ideas ? {} : { count }) })
    return { set, merged: ideas && mergeIdeas(ideas, set, full, map.doc, w, without, count) }
  })
  const list = merged ? formatEntries(merged, map.doc, w, format) : formatScenarios(set, map.doc, w, format), about = merged ? mergedText(merged, map.doc, w) : coverageText(set, map.doc, w)
  const top = topRows(merged?.entries ?? set.scenarios.map(entryOf), map.doc, w, topCount)
  // A file for another program holds the scenarios only; what is not covered is said beside it.
  if (format !== 'table') for (const line of about) ctx.log(line)
  return { code: EXIT.ok, text: format === 'table' ? [topText(top, w), '', list, '', ...about].join('\n') : list, data: { map: id, mapHash: map.hash, top, ...(merged ?? set) } }
}

/** Decisions nobody has made yet. They show what can break, so they wait for the ok like the scenarios. */
export async function openQuestions(ctx: Ctx, args: Args): Promise<Outcome> {
  const s = await open(ctx, args), count = args.count === undefined ? undefined : Number(args.count)
  if (count !== undefined && !(Number.isInteger(count) && count > 0)) throw new Stop(s.t.wholeNumber('--count'))
  const { id, map } = await load(s, args)
  // The same exception as for scenarios: an untouched example needs no ok.
  if (!s.project.runs().some((r) => { const c = readJson<Context>(join(s.project.runDir(r), 'context.json')); return c?.example && c.mapId === id && c.mapHash === map.hash })) requireApproval(s.project, id, map, s.t)
  const w = questionWords[s.lang], set = await withFrozen(map, async (dir) => {
    const full = parseTransitions(await s.engine.exportTransitions(dir)), without: Variant[] = []
    for (const a of map.doc.assumptions) {
      try { without.push({ id: a.id, map: parseTransitions(await s.engine.exportTransitions(dir, { off: [a.id] })) }) } catch (e) { without.push({ id: a.id, reason: (e as Error).message }) }
    }
    return makeQuestions(full, map.doc, w, without, count)
  })
  // The list goes to the user; what it does not hold is said beside it, to the agent.
  const note = questionsNote(set, map.doc, w)
  for (const line of note) ctx.log(line)
  return { code: EXIT.ok, text: openQuestionsText(set, w), data: { map: id, mapHash: map.hash, ...set, note } }
}

async function runFor(s: Setup, map: LoadedMap, id: string, wanted?: string): Promise<FullRun> {
  const fitting: FullRun[] = []
  for (const runId of wanted ? [s.project.existingRun(wanted, 'write', s.t.whichRun)] : s.project.runs()) {
    if (readJson<Context>(join(s.project.runDir(runId), 'context.json'))?.mapHash !== map.hash) continue
    const run = await loadRun(s.project, s.engine, runId, s.lang)
    if (run.state === 'finished') fitting.push(run)
  }
  if (fitting.length > 1) throw new Stop(s.t.whichRun(fitting.map((r) => r.runId).join(', ')))
  if (!fitting[0]) throw new Stop(s.t.noRunForMap(id), EXIT.missing)
  return fitting[0]
}

export async function bind(ctx: Ctx, args: Args): Promise<Outcome> {
  const s = await open(ctx, args), { id, map } = await load(s, args)
  requireApproval(s.project, id, map, s.t)
  const steps = words(args.steps)
  if (steps && !args.quick) throw new Stop(s.t.stepsNeedQuick)
  const run = await runFor(s, map, id, str(args.run))
  if (args.quick) return quickOutcome(s.t, id, run.runId, await quickRun(s.project, s.engine, await ctx.tools.bind(), map, run, str(args.config) ?? join(map.dir, 'bind.json'), steps ?? [], s.t, tellOf(ctx)), s.lang)
  const saved = await bindRun(s.project, s.engine, await ctx.tools.bind(), map, run, str(args.config) ?? join(map.dir, 'bind.json'), s.t, tellOf(ctx))
  const now = await loadRun(s.project, s.engine, run.runId, s.lang)
  const good = saved.outcome === 'match' && saved.binding.state !== 'UNBOUND' && saved.races.every((r) => r.fits === true) && !(saved.binding as { unmappedWrites?: string[] }).unmappedWrites?.length && !saved.splitWrites?.length
  return { code: good ? EXIT.ok : saved.outcome === 'difference' || saved.outcome === 'match' ? EXIT.found : EXIT.undecided, data: { runId: run.runId, ...saved }, text: [tieText(now, s.lang), tookText(s.t, saved.took)].join('\n') }
}

/** Never exit code 0: a quick look is not a comparison, and a script must not take it for one. */
function quickOutcome(t: Text, map: string, runId: string, q: SavedQuick, lang: Lang): Outcome {
  const seen = t.quickSeen
  return {
    code: q.outcome === 'difference' ? EXIT.found : EXIT.undecided, data: { runId, ...q },
    text: [
      t.quickHead[q.outcome], ...(q.reason ? [noteText(q.reason, lang)] : []), t.quickNot,
      ...q.paths.map((p) => t.quickPath(p.rule, p.reached ? t.quickReached : p.closed ? t.quickClosed : `${p.walked}/${p.steps.length}, ${noteText(p.reason ?? '', lang)}`)),
      ...q.steps.map((x) => t.quickStep(x.step, seen[x.allowed], seen[x.refused])),
      ...q.differences.map((d) => `- ${d.step}: ${d.kind}${d.differs.length ? ` (${d.differs.join(', ')})` : ''}: ${[...d.path, d.step].join(' > ')}`),
      t.quickLeft(q.tried, q.tried + q.notTried, q.pairs.notWalked, q.stepsNotTried.join(', ')), ...q.notes.map((n) => noteText(n, lang)), ...(q.timeUp ? [t.quickTimeUp] : []),
      tookText(t, q.took), t.quickRaise(map, runId),
    ].join('\n'),
  }
}
/** The part of the report about the real code. */
function tieText(run: FullRun, lang: Lang): string {
  const lines = reportText(run, lang).split('\n'), w = reportWords[lang]
  return lines.slice(lines.findIndex((l) => l.startsWith(`${w.binding}:`)), lines.findIndex((l) => l.startsWith(`${w.notCovered}:`))).join('\n')
}

export async function prove(ctx: Ctx, args: Args): Promise<Outcome> {
  const s = await open(ctx, args), run = await loadRun(s.project, s.engine, s.project.existingRun(str(args.run), 'write', s.t.whichRun), s.lang)
  if (run.state !== 'finished' || !run.mapId) throw new Stop(s.t.noRunForMap(run.mapId ?? '?'), EXIT.missing)
  const finding = run.result.findings.find((f) => f.id === str(args.finding))
  if (!finding) throw new Stop(s.t.noFinding(str(args.finding) ?? '', run.result.findings.map((f) => f.id).join(', ')))
  const saved = await proveFinding(s.project, await ctx.tools.bind(), run, finding, str(args.config) ?? join(s.project.mapDir(run.mapId), `prove.${finding.id}.json`), s.t)
  const w = reportWords[s.lang], p = saved.proof
  const status = (await loadRun(s.project, s.engine, run.runId, s.lang)).result.findings.find((f) => f.id === finding.id)!.status
  return {
    code: saved.verdict === 'proven' ? EXIT.ok : saved.verdict === 'cannot-compare' || saved.verdict === 'unstable' || saved.verdict === 'not-shown' ? EXIT.undecided : EXIT.found,
    data: { runId: run.runId, status, ...saved },
    text: [`${finding.id}: ${w.status[status]}. ${noteText(saved.why, s.lang)}`, ...[p.overlappedOld, p.serialOld, p.overlappedFixed].map((c, i) => `- ${w.proofRuns[i]}: ${w.colours[c]}`), s.t.proofSaved].join('\n'),
  }
}

const AGENT_STATUS = ['possible', 'masked', 'env-insufficient', 'map-wrong', 'rule-wrong', 'accepted', 'unknown']

/** The agent's own words about findings. It can neither confirm nor accept a bug this way. */
function addWords(s: Setup, runId: string, input: unknown): void {
  const w = input as Words, file = join(s.project.runDir(runId), 'words.json')
  if (typeof w !== 'object' || w === null || (w.findings !== undefined && !Array.isArray(w.findings))) throw new Stop('expected { "findings": [...], "pendingDecisions": [...] }')
  for (const f of w.findings ?? []) {
    safeId(f?.id, 'finding')
    if (f.status === 'confirmed') throw new Stop(s.t.cannotConfirm)
    if (f.status !== undefined && !AGENT_STATUS.includes(f.status)) throw new Stop(`${f.id}: status must be one of ${AGENT_STATUS.join(', ')}`)
    if (f.status === 'accepted' && !f.userReply?.trim()) throw new Stop(s.t.acceptNeedsWords)
    if (f.origin !== undefined && !['map', 'reading', 'test', 'reviewer'].includes(f.origin)) throw new Stop(`${f.id}: origin must be map, reading, test or reviewer`)
    for (const list of ['path', 'refs'] as const) if (f[list] !== undefined && !Array.isArray(f[list])) throw new Stop(`${f.id}: ${list} must be a list`)
  }
  withLock(s.project.lockFile, () => {
    const old = readJson<Words>(file) ?? {}, merged = new Map((old.findings ?? []).map((f) => [f.id, f]))
    for (const f of w.findings ?? []) { const { proof: _, ...rest } = f as Partial<Finding> & { id: string }; merged.set(f.id, { ...merged.get(f.id), ...rest }) }
    writeJson(file, { findings: [...merged.values()], pendingDecisions: w.pendingDecisions?.map(String) ?? old.pendingDecisions ?? [] } satisfies Words)
  })
}

/** Sentences only the agent can write. Findings that were set aside need none. */
function missingSentences(run: FullRun): { id: string; fields: string[] }[] {
  return run.result.findings.filter((f) => ['possible', 'confirmed', 'unknown', 'accepted'].includes(f.status)).map((f) => ({
    id: f.id, fields: (['summary', 'actual', 'expected'] as const).filter((k) => !f[k]?.trim() || (k !== 'summary' && f.automatic?.includes(k))),
  })).filter((m) => m.fields.length > 0)
}

export async function report(ctx: Ctx, args: Args): Promise<Outcome> {
  const s = await open(ctx, args), runId = s.project.existingRun(str(args.run), args.words !== undefined || args.final ? 'write' : 'read', s.t.whichRun)
  if (args.words !== undefined) {
    let input = args.words
    if (typeof input === 'string') { const raw = input === '-' ? await ctx.stdin() : readFileSync(resolve(ctx.cwd, input), 'utf8'); try { input = JSON.parse(raw) } catch (e) { throw new Stop(`not valid JSON: ${(e as Error).message}`) } }
    addWords(s, runId, input)
  }
  const run = await loadRun(s.project, s.engine, runId, s.lang), html = str(args.html)
  if (args.final) {
    if (run.state !== 'finished' || !run.mapId) throw new Stop(s.t.noRunForMap(run.mapId ?? '?'), EXIT.missing)
    if (run.context?.example) throw new Stop(s.t.exampleNext(runId))
    const missing = missingSentences(run)
    if (missing.length) throw new Stop(s.t.needSentences(missing.map((m) => `- ${m.id}: ${m.fields.join(', ')}`).join('\n')), EXIT.undecided)
    if (!run.context || !closeWork(s.project, run.mapId, runId, { mapHash: run.result.mapHash, approvedAt: run.context.approval.at })) throw new Stop(s.t.newerOk, EXIT.notApproved)
    ctx.log(s.t.closed)
    ctx.log(s.t.openAtEnd(runId))
  }
  if (html !== undefined) { const file = resolve(ctx.cwd, html); writeFileSync(file, reportHtml(run.result)); return { code: EXIT.ok, text: file, data: { runId, file } } }
  return { code: exitOf(run.result.explorations), text: reportText(run, s.lang), data: { runId, state: run.state, result: run.result as unknown, changed: run.changed, bound: run.bound, approval: run.context?.approval ?? null } }
}

