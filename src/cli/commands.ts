/** All commands as functions. The command line and the MCP server call the same ones. */
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import type { Exploration, Finding, MapDoc, Result } from '../contract.ts'
import { product } from '../product.ts'
import { reportHtml } from '../report/html.ts'
import { loadRun, unproven, type Context, type FullRun, type Words } from '../report/run.ts'
import { reportText, shortText, workNotes } from '../report/text.ts'
import { saveWork, withWork } from '../report/workStore.ts'
import { reportWords } from '../report/words.ts'
import { noteText } from '../report/reasons.ts'
import { coverageText, FORMATS, formatScenarios, LEVELS, makeScenarios, mapOfWays, scenarioWords, type Level, type Variant } from '../scenarios/index.ts'
import type { ReadMap } from '../bind/transitions.ts'
import { TooLarge } from '../room.ts'
import { makeQuestions, questionsNote, questionsText as openQuestionsText, questionWords } from '../questions/index.ts'
import { briefText, makeBrief } from '../scenarios/brief.ts'
import { basisOf, heavyWords, requireDraft } from './draft.ts'
import { askAsAgreed } from './agreed.ts'
import { withFrozen, readMap } from './frozen.ts'
import { withLock } from './lock.ts'
import { approve, closeWork, keep, keptMap, markProposed, readRules, rememberBadPaths, requireApproval, standing } from './approval.ts'
import { changeText } from './loosen.ts'
import { judgeNeeded, neededText, questions, questionsText } from './needed.ts'
import { EXIT, Project, readJson, safeId, Stop, writeJson } from './project.ts'
import { proposal, ruleNews } from './propose.ts'
import { checkedText, checkTest, recipeOf, recipesText, recipeWords, resultLines, testWords, type Recipe, type Stepped } from '../tests-out/index.ts'
import { BadSettings, guessLanguage, holds as playOrders, holdsText, holdsWords, LANGUAGES, newHoldsId, readSettings, saveHolds, sideText, writeSkeleton } from '../holds/index.ts'
import { bindRun, proveFinding, quickRun, readTestConfig, testRun, type SavedQuick, type Took } from './realCode.ts'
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
  const heavy = heavyWords(map.doc)
  if (heavy.length) words.push(s.t.heavyWords(heavy.join(', ')))
  const extra = { stakes: map.doc.stakes ?? null, heavyWords: heavy, language: chosen.code, wordless, uncutRepairs: uncut.uncut, unmarkedRepairs: uncut.unmarked, reminder: remind(s.t, chosen) }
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
  ...(run.context?.draft ? { draft: true } : {}),
  runId: run.runId, state: run.state, map: run.mapId, binding: run.result.binding, loosened: run.result.loosened, changed: run.changed, notCovered: run.result.notCovered,
  explorations: run.result.explorations.map(({ variant, verdict, reason, states, edges, depth, rules, stuck, boundsHit, steps }) => ({
    variant, verdict, reason, states, edges, depth, rules: rules.map((r) => ({ id: r.id, outcome: r.outcome, path: r.path?.map((p) => p.step) })), stuck: stuck.count, boundsHit, idleSteps: steps.filter((x) => x.changedState === 0).map((x) => x.id),
  })),
  findings: run.result.findings.map((f) => ({ id: f.id, ruleId: f.ruleId, status: f.status, path: f.path.map((p) => p.step), refs: f.refs })),
})

export async function explore(ctx: Ctx, args: Args): Promise<Outcome> {
  const from = performance.now(), s = await open(ctx, args), { id, map } = await load(s, args), pick = args.pick === true, draft = pick || args.draft === true
  if (draft) requireDraft(s.project, id, map, s.t, pick)
  const ok = draft ? null : requireApproval(s.project, id, map, s.t), changes = ok?.changes ?? [], askAgain = ok?.askAgain ?? [], approval = ok?.approval
  if (draft) ctx.log(s.t.draft)
  else if (changes.length > 0) ctx.log(s.t.mapChanged(changes.length))
  else if (s.project.runs().some((r) => { const c = readJson<Context>(join(s.project.runDir(r), 'context.json')); return c?.mapId === id && !c.draft })) ctx.log(s.t.announceOnly)
  const max = args['max-states'] ?? args.maxStates
  if (max !== undefined && !(Number.isInteger(Number(max)) && Number(max) > 0)) throw new Stop('--max-states must be a whole number above 0')
  const runId = str(args.runId) ?? s.engine.newRunId(), runDir = s.project.runDir(runId)
  keep(s.project, id, map)
  writeJson(join(runDir, 'context.json'), {
    mapId: id, mapHash: map.hash, ...(approval ? { approval: { userReply: approval.userReply, at: approval.at, ...(approval.relayedBy ? { relayedBy: approval.relayedBy } : {}) } } : { draft: true as const }),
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
  // The stored rules are the ones the user agreed to.
  if (!draft) rememberBadPaths(s.project, id, runId, result.explorations.filter((e) => e.variant === 'before').flatMap((e) => e.rules.filter((r) => r.path?.length).map((r) => ({ ruleId: r.id, steps: r.path!.map((p) => p.step) }))))
  // Read back from disk, so that what is shown is what a later report will show.
  const run = await loadRun(s.project, s.engine, runId, s.lang)
  const heavy = heavyWords(map.doc), partial = run.result.explorations.some((e) => e.verdict === 'PARTIAL'), tookMs = Math.round(performance.now() - from)
  return { code: exitOf(run.result.explorations), data: { ...brief(run), quick: args.quick === true, tookMs }, text: [...(draft ? [s.t.draft, ...(heavy.length ? [s.t.heavyWords(heavy.join(', '))] : []), ''] : []), shortText(run, s.lang), ...(partial ? [s.t.partialNote] : []), ...(args.quick ? [s.t.exploreQuick] : []), '', s.t.took(seconds(tookMs), ''), s.t.runName(runId), draft ? s.t.draftNext(id) : nextStep(s.t, id, run)].join('\n') }
}

/** What the agent does now. The page is not mentioned: it is for the end. */
function nextStep(t: Text, id: string, run: FullRun): string {
  const open = run.result.findings.filter((f) => f.status === 'possible').map((f) => f.id), verdicts = run.result.explorations.map((e) => e.verdict)
  if (open.length) return t.nextBugs(id, run.runId, open.join(', '))
  return verdicts.every((v) => v === 'NO_BUG_PATH') ? t.nextClean(id, run.runId) : t.nextRepair
}

/** What the engine found, in short, for the agent; the other formats write whole scenarios. The orders show which rules can break, so they wait for the ok like every result. */
export async function scenarios(ctx: Ctx, args: Args): Promise<Outcome> {
  const s = await open(ctx, args), one = <T extends string>(name: string, all: readonly T[], or: T): T => {
    const v = args[name] ?? or
    if (!all.includes(v as T)) throw new Stop(s.t.oneOf(`--${name}`, all.join(', ')))
    return v as T
  }
  const level = one('level', LEVELS, 'step'), format = one('format', ['brief', ...FORMATS], 'brief'), count = args.count === undefined ? undefined : Number(args.count)
  if (count !== undefined && !(Number.isInteger(count) && count > 0)) throw new Stop(s.t.wholeNumber('--count'))
  const { id, map } = await load(s, args), rule = str(args.rule)
  if (rule !== undefined && ![...map.doc.rules.map((r) => r.id), 'stuck'].includes(rule)) throw new Stop(s.t.oneOf('--rule', [...map.doc.rules.map((r) => r.id), 'stuck'].join(', ')))
  if (format !== 'brief' && rule !== undefined) throw new Stop(s.t.briefOnly)
  const draft = basisOf(s.project, id, map, s.t) === 'draft', w = scenarioWords[s.lang], about = { map: id, mapHash: map.hash, ...(draft ? { draft } : {}) }
  const { set, brief, partial } = await withFrozen(map, async (dir) => {
    const { full, without, partial } = await formsOf(ctx, s, id, map, dir)
    return format === 'brief' ? { partial, brief: makeBrief(full, map.doc, w, without, { level, rule, count, partial }) } : { partial, set: makeScenarios(full, map.doc, w, { level, without, count, partial: partial !== undefined }) }
  })
  const code = partial === undefined ? EXIT.ok : EXIT.undecided
  if (format === 'brief' || !set) return { code, text: withDraft(s, draft, briefText(brief!, w)), data: { ...about, ...brief } }
  // In every scenario, because a CSV or JSON file leaves this place without the words around it.
  if (draft) for (const one of set.scenarios) one.why = `${s.t.draftWhy} ${one.why}`
  const list = formatScenarios(set, map.doc, w, format), covered = [...(partial === undefined ? [] : [partial]), ...coverageText(set, map.doc, w)]
  // A file for another program holds the scenarios only; what is not covered is said beside it.
  if (format !== 'table') for (const line of [...(draft ? [s.t.draft] : []), ...covered]) ctx.log(line)
  return { code, text: format === 'table' ? withDraft(s, draft, [...(partial === undefined ? [] : [partial, '']), list, '', ...coverageText(set, map.doc, w)].join('\n')) : list, data: { ...about, ...(partial === undefined ? {} : { partial }), ...set } }
}
const withDraft = (s: Setup, draft: boolean, text: string) => (draft ? `${s.t.draft}\n\n${text}` : text)

/** The map as it is, and with each protection switched off. A map that is too large comes as its shortest ways to a broken rule, and `partial` says so. */
async function formsOf(ctx: Ctx, s: Setup, id: string, map: LoadedMap, dir: string): Promise<{ full: ReadMap; without: Variant[]; partial?: string }> {
  try {
    const full = await s.engine.exportMap(dir)
    return { full, without: await looser(s, dir, [...map.doc.safeguards.filter((g) => !g.planned), ...map.doc.assumptions].map((g) => g.id)) }
  } catch (e) {
    if (!(e instanceof TooLarge)) throw e
    ctx.log(s.t.partReading)
    return { full: mapOfWays(map.doc, map.hash, await waysOf(ctx, s, id, map, dir)), without: [], partial: scenarioWords[s.lang].partial(s.t.tooLarge(e.states)) }
  }
}
/** A looser map can be too large, or show too little. That is said in the result and does not end the command. */
async function looser(s: Setup, dir: string, ids: string[]): Promise<Variant[]> {
  const out: Variant[] = []
  for (const id of ids) try { out.push({ id, map: await s.engine.exportMap(dir, { off: [id] }) }) } catch (e) { out.push({ id, reason: e instanceof TooLarge ? s.t.tooLarge(e.states) : (e as Error).message }) }
  return out
}
/** The map as it is, explored: by an earlier run of exactly this map, or now. */
async function waysOf(ctx: Ctx, s: Setup, id: string, map: LoadedMap, dir: string): Promise<Exploration> {
  const today = (r: Result | null) => r?.explorations.find((e) => e.variant === 'before')
  for (const run of s.project.runs()) {
    const c = readJson<Context>(join(s.project.runDir(run), 'context.json')), old = c?.mapId === id && c.mapHash === map.hash ? today(readJson<Result>(join(s.project.runDir(run), 'result.json'))) : undefined
    if (old && (old.verdict === 'POSSIBLE_BUG' || old.verdict === 'NO_BUG_PATH')) return old
  }
  const now = today(await s.engine.exploreMap(dir, { runDir: null, runId: s.engine.newRunId(), after: [], tables: false, signal: ctx.signal }))
  if (!now) throw new Error('the map could not be explored')
  return now
}

type SavedRecipes = { mapHash: string; recipes: Recipe[] }
/** In the folder that may be deleted at any time. */
const recipesFile = (s: Setup, id: string) => join(s.project.dir, 'runs', `recipes.${id}.json`)

/** What an agent needs to write the test of a scenario; with --run the scenario itself on the real code, for projects with a driver. */
export async function tests(ctx: Ctx, args: Args): Promise<Outcome> {
  const s = await open(ctx, args), wanted = words(args.scenario), top = args.top === undefined ? 5 : Number(args.top), level = (str(args.level) ?? 'step') as Level
  if (!LEVELS.includes(level)) throw new Stop(s.t.oneOf('--level', LEVELS.join(', ')))
  if (!(Number.isInteger(top) && top > 0)) throw new Stop(s.t.wholeNumber('--top'))
  const { id, map } = await load(s, args), config = str(args.config) ?? join(map.dir, 'bind.json')
  const draft = basisOf(s.project, id, map, s.t) === 'draft', about = { map: id, mapHash: map.hash, ...(draft ? { draft } : {}) }
  let stepped: Stepped | null = null
  try { stepped = readTestConfig(s.project, map, config, s.t).stepped ?? null } catch (e) { if (args.run || args.config !== undefined || !(e instanceof Stop)) throw e; ctx.log(s.t.testsNoSettings) }
  ctx.log(s.t.testsReading)
  const { all, full, repaired, forms, partial } = await withFrozen(map, async (dir) => {
    const { full, without, partial } = await formsOf(ctx, s, id, map, dir), planned = map.doc.safeguards.filter((g) => g.planned).map((g) => g.id), repaired: ReadMap[] = []
    // All planned repairs together, and for a run also each alone: the code may have only one of them.
    for (const fixes of [...(planned.length ? [planned] : []), ...(args.run && planned.length > 1 ? planned.map((f) => [f]) : [])]) {
      // Without the repaired form a recipe only lacks its last line; a run needs every form to judge.
      try { repaired.push(await s.engine.exportMap(dir, { fixes })) } catch (e) { if (args.run || !(e instanceof TooLarge)) throw e }
    }
    return { all: makeScenarios(full, map.doc, scenarioWords[s.lang], { level, without, partial: partial !== undefined }).scenarios, partial, full, repaired: repaired[0] ?? null, forms: [full, ...without.flatMap((v) => ('map' in v ? [v.map] : [])), ...repaired] }
  })
  const unknown = wanted?.filter((x) => !all.some((y) => y.id === x)) ?? []
  if (unknown.length) throw new Stop(s.t.noScenario(unknown.join(', '), all.map((x) => x.id).join(', ')))
  const chosen = wanted ? all.filter((x) => wanted.includes(x.id)) : all.slice(0, top)
  if (!args.run) {
    const recipes = all.map((x) => recipeOf(x, map.doc, map.hash, full, repaired, stepped, s.lang)), mine = recipes.filter((x) => chosen.some((y) => y.id === x.id))
    writeJson(recipesFile(s, id), { mapHash: map.hash, recipes } satisfies SavedRecipes)
    return { code: EXIT.ok, text: withDraft(s, draft, [...(partial === undefined ? [] : [partial]), recipesText(mine), s.t.testsNext(id)].join('\n\n')), data: { ...about, ...(partial === undefined ? {} : { partial }), recipes: mine, others: all.length - mine.length } }
  }
  const w = testWords[s.lang], { texts: names, results } = await testRun(s.project, map, chosen, forms, config, s.lang, s.t, (r) => ctx.log(`${r.id}  ${w.outcome[r.outcome]}`)), count = (o: string) => results.filter((r) => r.outcome === o).length
  return {
    code: count('failed') ? EXIT.found : count('uncertain') + count('not-built') ? EXIT.undecided : EXIT.ok, data: { ...about, ...(partial === undefined ? {} : { partial }), results },
    text: [...(draft ? [s.t.draft] : []), ...(partial === undefined ? [] : [partial]), ...results.map((r) => resultLines(r, names, w).join('\n')), s.t.testsCount(count('passed'), count('failed'), count('uncertain'), count('not-built'), all.length - results.length)].join('\n\n'),
  }
}

export async function testcheck(ctx: Ctx, args: Args): Promise<Outcome> {
  const s = await open(ctx, args), { id, map } = await load(s, args), wanted = str(args.scenario), command = str(args.command)
  const draft = basisOf(s.project, id, map, s.t) === 'draft'
  if (!wanted) throw new Stop(s.t.needOne('--scenario'))
  if (!command?.trim()) throw new Stop(s.t.needOne('--command'))
  const number = (name: string, or: number) => { const n = args[name] === undefined ? or : Number(args[name]); if (!(Number.isInteger(n) && n > 0)) throw new Stop(s.t.wholeNumber(`--${name}`)); return n }
  const repeats = number('repeats', 3), seconds = number('timeout', 120), saved = readJson<SavedRecipes>(recipesFile(s, id))
  if (saved?.mapHash !== map.hash) throw new Stop(s.t.noRecipe(id), EXIT.missing)
  const recipe = saved.recipes.find((r) => r.id === wanted)
  if (!recipe) throw new Stop(s.t.noScenario(wanted, saved.recipes.map((r) => r.id).join(', ')))
  const { root } = s.project, place = (x: string) => (existsSync(resolve(ctx.cwd, x)) ? resolve(ctx.cwd, x) : x), said = recipeWords[recipe.lang]
  const c = await checkTest({
    recipe, command, repo: root, old: args.old === undefined ? root : place(String(args.old)), fixed: args.fixed === undefined ? undefined : place(String(args.fixed)),
    carry: Object.fromEntries((words(args.carry) ?? []).map((f) => [f, join(root, f)])), repeats, timeoutMs: seconds * 1000, env: ctx.env, onRun: (side, r) => ctx.log(`${said[side]}: ${said.verdict[r.kind]}`),
  })
  return { code: c.good ? EXIT.ok : ['green', 'other-reason', 'right-reason'].includes(c.kind) ? EXIT.found : EXIT.undecided, text: withDraft(s, draft, checkedText(c, recipe)), data: { map: id, mapHash: map.hash, ...(draft ? { draft } : {}), ...c } }
}

/** Decisions nobody has made yet. They show what can break, so they wait for the ok like the scenarios. */
export async function openQuestions(ctx: Ctx, args: Args): Promise<Outcome> {
  const s = await open(ctx, args), count = args.count === undefined ? undefined : Number(args.count)
  if (count !== undefined && !(Number.isInteger(count) && count > 0)) throw new Stop(s.t.wholeNumber('--count'))
  const { id, map } = await load(s, args), draft = basisOf(s.project, id, map, s.t) === 'draft'
  const w = questionWords[s.lang], set = await withFrozen(map, async (dir) => {
    let full: ReadMap
    try { full = await s.engine.exportMap(dir) } catch (e) { if (!(e instanceof TooLarge)) throw e; throw new Stop(s.t.questionsTooLarge(s.t.tooLarge(e.states), id), EXIT.undecided) }
    const without = await looser(s, dir, map.doc.assumptions.map((a) => a.id))
    return makeQuestions(full, map.doc, w, without, count)
  })
  // The list goes to the user; what it does not hold is said beside it, to the agent.
  const note = questionsNote(set, map.doc, w)
  for (const line of note) ctx.log(line)
  return { code: EXIT.ok, text: withDraft(s, draft, openQuestionsText(set, w)), data: { map: id, mapHash: map.hash, ...(draft ? { draft } : {}), ...set, note } }
}

/** Everything that ties a run to the real code or ends the work stops here. */
function noDraft(s: Setup, run: string): void {
  const c = readJson<Context>(join(s.project.runDir(run), 'context.json'))
  if (c?.draft) throw new Stop(s.t.draftCannot(run, c.mapId), EXIT.notApproved)
}

async function runFor(s: Setup, map: LoadedMap, id: string, wanted?: string): Promise<FullRun> {
  if (wanted) noDraft(s, s.project.existingRun(wanted, 'write', s.t.whichRun))
  const fitting: FullRun[] = []
  for (const runId of wanted ? [s.project.existingRun(wanted, 'write', s.t.whichRun)] : s.project.runs()) {
    const c = readJson<Context>(join(s.project.runDir(runId), 'context.json'))
    if (c?.mapHash !== map.hash || c.draft) continue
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
  noDraft(s, run.runId)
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

/** The other runs a summary speaks of; a single file has nobody to ask for them later. */
async function others(s: Setup, run: FullRun): Promise<Record<string, Result>> {
  const out: Record<string, Result> = {}
  for (const [id, there] of Object.entries(run.result.work?.runs ?? {})) if (there && id !== run.runId) out[id] = (await loadRun(s.project, s.engine, id, s.lang)).result
  return out
}

export async function report(ctx: Ctx, args: Args): Promise<Outcome> {
  const s = await open(ctx, args), runId = s.project.existingRun(str(args.run), args.words !== undefined || args.work !== undefined || args.final ? 'write' : 'read', s.t.whichRun)
  const given = async (input: unknown): Promise<unknown> => {
    if (typeof input !== 'string') return input
    const raw = input === '-' ? await ctx.stdin() : readFileSync(resolve(ctx.cwd, input), 'utf8')
    try { return JSON.parse(raw) } catch (e) { throw new Stop(`not valid JSON: ${(e as Error).message}`) }
  }
  if (args.words !== undefined) addWords(s, runId, await given(args.words))
  if (args.work !== undefined) {
    const done = await saveWork(s.project, s.engine, await loadRun(s.project, s.engine, runId, s.lang), await given(args.work), s.lang, ctx.signal)
    for (const line of workNotes(done, s.lang)) ctx.log(line)
  }
  const run = await withWork(s.project, s.engine, await loadRun(s.project, s.engine, runId, s.lang), s.lang), html = str(args.html)
  if (args.final) {
    noDraft(s, runId)
    if (run.state !== 'finished' || !run.mapId) throw new Stop(s.t.noRunForMap(run.mapId ?? '?'), EXIT.missing)
    if (run.context?.example) throw new Stop(s.t.exampleNext(runId))
    const missing = missingSentences(run)
    if (missing.length) throw new Stop(s.t.needSentences(missing.map((m) => `- ${m.id}: ${m.fields.join(', ')}`).join('\n')), EXIT.undecided)
    if (!run.context?.approval || !closeWork(s.project, run.mapId, runId, { mapHash: run.result.mapHash, approvedAt: run.context.approval.at })) throw new Stop(s.t.newerOk, EXIT.notApproved)
    ctx.log(s.t.closed)
    const left = unproven(run)
    if (left.length) ctx.log(s.t.closedOpen(left.join(', ')))
    ctx.log(s.t.openAtEnd(runId))
  }
  if (html !== undefined) { const file = resolve(ctx.cwd, html); writeFileSync(file, reportHtml(run.result, undefined, await others(s, run))); return { code: EXIT.ok, text: file, data: { runId, file } } }
  return { code: exitOf(run.result.explorations), text: reportText(run, s.lang), data: { runId, state: run.state, result: run.result as unknown, changed: run.changed, bound: run.bound, ...(run.context?.draft ? { draft: true } : {}), approval: run.context?.approval ?? null } }
}


const HOLDS_EXIT = { held: EXIT.ok, 'not-held': EXIT.found, unknown: EXIT.undecided } as const
/** Needs no map and no ok: it only runs the project's own test on the old and the new code. */
export async function holds(ctx: Ctx, args: Args): Promise<Outcome> {
  const lang = frameLang(args.lang, ctx), w = holdsWords[lang], given = str(args.settings), project = Project.find(ctx.cwd, ctx.home), { root } = project
  try {
    if (args.init !== undefined) {
      const language = str(args.init) || guessLanguage(root)
      if (!language) throw new Stop(w.whichLanguage(Object.keys(LANGUAGES).join(', ')))
      const made = writeSkeleton(root, language, join(packageRoot, 'templates/holds'))
      return { code: EXIT.ok, text: w.initDone(made.files.join('\n  '), `${product.bin} holds ${made.settings}`), data: made }
    }
    if (!given) throw new Stop(texts[lang].needOne('<settings.json>'))
    const settings = readSettings(resolve(ctx.cwd, given)), only = words(args.only), startedAt = new Date(), runId = newHoldsId(startedAt), again = `${product.bin} holds ${given}`
    const r = await playOrders({ settings, root, ...(only ? { only } : {}), env: ctx.env, ...(ctx.signal ? { signal: ctx.signal } : {}), onSide: (id, code, side) => ctx.log(`${id}, ${w[code]}: ${sideText(w, side)}`) })
    const { mustNotHappen, whyNotOneConstraint, command, writes, writers, notWriters, notPossible, repeats, sample } = settings
    saveHolds(project.dir, { schema: 1, runId, startedAt: startedAt.toISOString(), finishedAt: new Date().toISOString(), again, settings: { mustNotHappen, whyNotOneConstraint, old: settings.old, new: settings.new, command, writes, writers, notWriters, notPossible, repeats, ...(sample ? { sample } : {}) }, result: r })
    return { code: HOLDS_EXIT[r.verdict], text: `${holdsText(r, settings, lang, again)}\n\n${w.show(`${product.bin} open ${runId}`)}`, data: { runId, mustNotHappen, ...r, notPossible, notWriters, notChecked: w.claim } }
  } catch (e) { if (e instanceof BadSettings) throw new Stop(e.message); throw e }
}
