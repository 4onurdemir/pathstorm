/** `setup`, `doctor`, `selftest`, `blood` and `open`: everything about this computer rather than a map. */
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cacheRoot } from '../engine/cache.ts'
import { kitRoot, lockFile } from '../engine/version.ts'
import { startServer } from '../server/server.ts'
import { expectWindow, pageArrived, rememberServer, runningServer } from '../server/running.ts'
import { hasDisplay, openWindow, type How } from '../server/window.ts'
import { loadRun, unproven } from '../report/run.ts'
import { isClosed } from './approval.ts'
import { AGENTS, isPresent, type AgentId } from '../setup/agents.ts'
import { diagnose, lookAround, packageVersion } from '../setup/doctor.ts'
import { look, manifestUrl, switchTo, tryWith } from '../setup/update.ts'
import { launcher, planSetup, planUndo, reminderFiles, REMINDER, stateDir, type Change } from '../setup/setup.ts'
import { product } from '../product.ts'
import type { Args, Ctx, Outcome } from './commands.ts'
import { moveOver } from '../engine/move.ts'
import { EXIT, Project, Stop } from './project.ts'
import { holdsIds } from '../holds/store.ts'
import { chosenLanguage, forgetLanguage, frameLang, languageCode, languageName, projectSettings, userLanguage, userSettings, writeLanguage } from './language.ts'
import { pickLang, texts } from './text.ts'
import { packageRoot } from './tools.ts'

const ending = import.meta.url.endsWith('.ts') ? 'ts' : 'js'
/** The program itself, for agents and for the page's own process. */
export const mainScript = fileURLToPath(new URL(`./main.${ending}`, import.meta.url))

const SIGN: Record<Change['action'], string> = { add: '+', update: '~', same: '=', remove: '-', keep: '=', failed: '!' }
const showChange = (c: Change) => [`${SIGN[c.action]} ${c.what}: ${c.file}`, ...(c.detail ? c.detail.split('\n').map((l) => `    ${l}`) : [])].join('\n')

export async function setup(ctx: Ctx, args: Args): Promise<Outcome> {
  let t = texts[frameLang(args.lang, ctx)]
  const out: string[] = []
  const agree = async () => {
    if (args.yes) return true
    // Nobody at the terminal: showing is all that may happen without --yes.
    if (!ctx.ask) return false
    ctx.log(out.splice(0).join('\n'))
    return /^\s*(y|yes|e|evet)\s*$/i.test(await ctx.ask(t.ask))
  }
  const finish = (changes: Change[], written: boolean): Outcome => ({ code: changes.some((c) => c.action === 'failed') ? EXIT.found : EXIT.ok, text: out.join('\n'), data: { written, changes } })

  if (args.undo) {
    const plan = planUndo(ctx.home), choice: Change[] = existsSync(userSettings(ctx.home)) ? [{ what: 'language', file: userSettings(ctx.home), action: 'remove' }] : []
    plan.changes.push(...choice)
    if (plan.changes.length === 0) { out.push(t.nothingToUndo); return finish([], false) }
    out.push(t.willChange, ...plan.changes.map(showChange))
    if (args['dry-run']) { out.push(t.dryRun); return finish(plan.changes, false) }
    if (!await agree()) { out.push(t.addYes); return finish(plan.changes, false) }
    const done = [...plan.apply(), ...choice]
    forgetLanguage(ctx.home)
    out.push(t.undone, ...done.map(showChange))
    return finish(done, true)
  }

  // Asked once and never guessed: what an agent writes for people depends on it.
  const before = existsSync(userSettings(ctx.home)) && args.language !== undefined ? safely(() => userLanguage(ctx.home)) : userLanguage(ctx.home)
  const language = args.language !== undefined ? codeFrom(String(args.language), t.notALanguage) : before ?? await askLanguage(ctx, t)
  // From here on in that language, also when it was chosen a moment ago.
  if (args.lang === undefined && !ctx.env.PATHSTORM_LANG) t = texts[pickLang(language, {})]
  const choice: Change = { what: t.languageLine(languageName(language)), file: userSettings(ctx.home), action: before === language ? 'same' : before ? 'update' : 'add' }

  const wanted = typeof args.agent === 'string' ? args.agent.split(',').map((a) => a.trim()).filter(Boolean) : null
  const unknown = wanted?.filter((w) => !AGENTS.some((a) => a.id === w)) ?? []
  if (unknown.length > 0) throw new Stop(`${unknown.join(', ')}: ${t.noAgents}`)
  const here = { home: ctx.home, env: ctx.env }, agents = AGENTS.filter((a) => (wanted ? wanted.includes(a.id satisfies AgentId) : isPresent(a, here)))
  if (agents.length === 0) throw new Stop(t.noAgents, EXIT.missing)
  const files = reminderFiles(Project.find(ctx.cwd, ctx.home).root, agents)
  const plan = planSetup({
    ...here, agents, command: launcher(mainScript, ctx.env, packageVersion(packageRoot)), skill: join(packageRoot, 'skills', product.bin),
    ...(args['write-reminder'] ? { reminderIn: files } : {}),
  })
  const engine = args['no-engine'] ? null : await ctx.tools.engine(), needsEngine = engine !== null && await engine.findEngine() === null
  plan.changes.unshift(choice)
  const news = plan.changes.some((c) => c.action === 'add' || c.action === 'update')
  out.push(news || needsEngine ? t.willChange : t.nothingToChange, ...plan.changes.map(showChange))
  if (needsEngine) out.push(`+ ${t.engineToInstall(product.engineVersion, cacheRoot())}`)
  // The reminder is shown and never written on the strength of a general yes.
  if (!args['write-reminder']) out.push('', t.reminder, ...REMINDER.map((l) => `    ${l}`), t.reminderHow(files.join(', ')))
  if (args['dry-run']) { out.push('', t.dryRun); return finish(plan.changes, false) }
  if (!news && !needsEngine) return finish(plan.changes, false)
  if (!await agree()) { out.push('', t.addYes); return finish(plan.changes, false) }
  if (choice.action !== 'same') writeLanguage(userSettings(ctx.home), language)
  const done = [choice, ...plan.apply()]
  out.push('', t.changed, ...done.filter((c) => c.action !== 'same').map(({ detail, ...c }) => showChange(c.action === 'failed' ? { ...c, detail } : c)))
  if (needsEngine) { await engine!.ensureEngine({ log: ctx.log }); out.push(`+ Blood ${product.engineVersion}`) }
  out.push('', t.backups(join(stateDir(ctx.home), 'backups')), t.restart)
  return finish(done, true)
}

const safely = <T>(work: () => T): T | null => { try { return work() } catch { return null } }
function codeFrom(input: string, say: (s: string) => string): string {
  const code = languageCode(input)
  if (!code) throw new Stop(say(input))
  return code
}
async function askLanguage(ctx: Ctx, t: (typeof texts)['en']): Promise<string> {
  if (!ctx.ask) throw new Stop(t.setupNeedsLanguage)
  for (let i = 0; i < 3; i++) {
    const answer = await ctx.ask(t.askLanguage), code = answer.trim() ? languageCode(answer) : null
    if (code) return code
    ctx.log(t.notALanguage(answer.trim()))
  }
  throw new Stop(t.setupNeedsLanguage)
}

/** Shows the language, or changes it for the user or with --this-project for this project alone. */
export async function language(ctx: Ctx, args: Args): Promise<Outcome> {
  const project = Project.find(ctx.cwd, ctx.home)
  if (args.code !== undefined) writeLanguage(args['this-project'] ? projectSettings(project) : userSettings(ctx.home), codeFrom(String(args.code), texts[frameLang(args.lang, ctx)].notALanguage))
  const t = texts[frameLang(args.lang, ctx)], chosen = chosenLanguage(ctx.home, project)
  if (!chosen) throw new Stop(t.noLanguage, EXIT.missing)
  const { code } = chosen, name = languageName(code)
  const lines = [t.languageIs(name, code, chosen.from === 'project'), ...(/^(en|tr)\b/.test(code) ? [] : [t.frameInEnglish]), ...(args.code !== undefined && project.maps().length ? [t.mapsStay] : [])]
  return { code: EXIT.ok, text: lines.join('\n'), data: { language: code, name, from: chosen.from } }
}

export async function doctor(ctx: Ctx, args: Args): Promise<Outcome> {
  const lang = frameLang(args.lang, ctx), t = texts[lang]
  const engine = await ctx.tools.engine()
  if (args.install) await engine.ensureEngine({ log: ctx.log })
  const { findMysqld } = await import('../bind/tempMysql.ts')
  const checks = diagnose(await lookAround(packageRoot, async () => await engine.findEngine() !== null, findMysqld), lang)
  const lines = checks.map((c) => `${c.ok ? 'ok  ' : c.required ? 'FAIL' : '--  '} ${c.text}${!c.ok && !c.required ? ` (${t.optional})` : ''}${c.fix ? `\n       ${t.fix}: ${c.fix}` : ''}`)
  const ok = checks.every((c) => c.ok || !c.required)
  // Only when asked: nothing here goes to the network by itself.
  if (args.online) {
    try { const n = await lookForEngine(ctx); lines.push(n.state === 'newer' ? `--   ${t.engineNewer(n.have, n.offered)}\n       ${t.fix}: ${product.bin} update` : n.state === 'tool-too-old' ? `--   ${t.toolTooOld(n.offered, n.needsTool)}` : `ok   ${t.engineCurrent(n.have)}`) } catch (e) { lines.push(`--   ${(e as Error).message}`) }
  }
  return { code: ok ? EXIT.ok : EXIT.missing, text: [...lines, ...(ok ? [t.allGood] : [])].join('\n'), data: { ok, checks } }
}

export async function selftest(ctx: Ctx, args: Args): Promise<Outcome> {
  const t = texts[frameLang(args.lang, ctx)], r = await (await ctx.tools.engine()).selftest()
  return { code: r.ok ? EXIT.ok : EXIT.broken, text: [...r.checks.map((c) => `${c.ok ? 'ok  ' : 'FAIL'} ${c.name}: ${c.got}`), r.ok ? t.selftestGood : t.selftestBad].join('\n'), data: { ...r } }
}

async function lookForEngine(ctx: Ctx) {
  try {
    return await look({ url: manifestUrl(ctx.env), have: product.engineVersion, toolVersion: packageVersion(packageRoot), platform: `${process.platform}-${process.arch}` })
  } catch (e) { throw new Stop((e as Error).message, EXIT.missing) }
}

export async function update(ctx: Ctx, args: Args): Promise<Outcome> {
  const t = texts[frameLang(args.lang, ctx)], news = await lookForEngine(ctx)
  const { manifest: _, ...data } = { manifest: '', ...news }
  if (news.state === 'current') return { code: EXIT.ok, text: t.engineCurrent(news.have), data }
  if (news.state === 'tool-too-old') return { code: EXIT.missing, text: t.toolTooOld(news.offered, news.needsTool), data }
  if (args.check) return { code: EXIT.ok, text: t.engineNewer(news.have, news.offered), data }
  ctx.log(t.engineNewer(news.have, news.offered))
  const done = await switchTo({ manifest: news.manifest, version: news.offered, cache: cacheRoot(), env: ctx.env, attempt: tryWith(mainScript, ctx.log) })
  return done.ok ? { code: EXIT.ok, text: t.engineSwitched(news.have, news.offered), data: { ...data, switched: true } }
    : { code: EXIT.broken, text: t.engineKept(news.have, news.offered, done.why), data: { ...data, switched: false, why: done.why } }
}

const BLOOD_DOCS = ['guide', 'show', 'map']
/** A folder with the map kit and the lock of the engine in use, so that its own checker library is the one looked up. */
export function documentsFolder(): string {
  const lock = lockFile(product.engineVersion), hash = createHash('sha256').update(product.engineVersion)
  const parts = [...readdirSync(join(kitRoot, 'kit')).sort().map((f) => [join(kitRoot, 'kit', f), `kit/${f}`]), ...['main.blood', 'package.blood'].map((f) => [join(kitRoot, f), f]), [join(kitRoot, 'template/map.blood'), 'map.blood'], ...(lock ? [[lock, 'package.lock']] : [])] as [string, string][]
  for (const [from] of parts) hash.update(readFileSync(from))
  // Named by content and put in place in one move: a second process sees the whole folder or none.
  const all = join(cacheRoot(), 'documents'), dir = join(all, `${product.engineVersion}-${hash.digest('hex').slice(0, 12)}`)
  if (existsSync(dir)) return dir
  mkdirSync(all, { recursive: true })
  const half = mkdtempSync(join(all, '.half-'))
  try {
    mkdirSync(join(half, 'kit'))
    for (const [from, to] of parts) copyFileSync(from, join(half, to))
    try { moveOver(half, dir) } catch (e) { if (!existsSync(dir)) throw e }
  } finally { rmSync(half, { recursive: true, force: true }) }
  return dir
}
/** The documents of the engine version in use. */
export async function blood(ctx: Ctx, args: Args): Promise<Outcome> {
  const words = (args.words as string[] | undefined) ?? []
  if (!BLOOD_DOCS.includes(words[0] ?? '')) throw new Stop(`usage: ${product.bin} blood ${BLOOD_DOCS.join('|')} ..., for example: ${product.bin} blood guide list`)
  const engine = await (await ctx.tools.engine()).ensureEngine({ log: ctx.log })
  const r = spawnSync(engine.blood, words, { cwd: documentsFolder(), env: engine.env, encoding: 'utf8', windowsHide: true, timeout: 60_000, maxBuffer: 1 << 26 })
  if (r.error) throw new Stop(r.error.message, EXIT.missing)
  return { code: r.status === 0 ? EXIT.ok : EXIT.usage, text: (r.stdout + r.stderr).trimEnd(), data: { command: words, output: r.stdout, errors: r.stderr } }
}

const IDLE_MS = 30 * 60_000

/** Why this is not yet the moment for the page, or null when the work is done. Told to the agent, never a refusal. */
async function whyEarly(ctx: Ctx, project: Project, runId: string, lang: 'en' | 'tr'): Promise<string | null> {
  const t = texts[lang], run = await loadRun(project, await ctx.tools.engine(), runId, lang)
  if (run.state === 'running') return t.stillRuns
  if (run.context?.example) return null
  if (run.context?.draft) return t.draftShort
  // The final report may close the work with bugs nobody proved. Then it is done, and the report says which they are.
  if (run.mapId && isClosed(project, run.mapId, { approvedAt: run.context?.approval?.at })) return null
  const open = unproven(run)
  return open.length ? t.stillOpen(open.join(', ')) : t.notClosed
}

/** The page is served by a process of its own, so the command returns at once. `--foreground` stays. */
export async function openPage(ctx: Ctx, args: Args): Promise<Outcome> {
  const lang = frameLang(args.lang, ctx), t = texts[lang], project = Project.find(ctx.cwd, ctx.home)
  const isHeld = typeof args.run === 'string' && holdsIds(project.dir).includes(args.run)
  const runId = args.run === undefined ? undefined : isHeld ? String(args.run) : project.existingRun(String(args.run), 'read', t.whichRun)
  // What the page speaks: the word given here, else the chosen language.
  const language = (args.lang as string | undefined) ?? safely(() => chosenLanguage(ctx.home, project))?.code ?? lang
  if (args.foreground) {
    const server = await startServer({ project, engine: await ctx.tools.engine(), lang, language, idleMs: IDLE_MS }), url = server.url(runId), forget = rememberServer(project.root, server)
    ctx.signal?.addEventListener('abort', () => { void server.close() })
    ctx.announce(args.json ? JSON.stringify({ url }) : t.opened(url, t.notOpened))
    await server.closed
    forget()
    return { code: EXIT.ok, text: '', data: { url } }
  }
  const early = runId && !isHeld ? await whyEarly(ctx, project, runId, lang) : null
  if (early) ctx.log(t.openEarly(early))
  const quiet = args['no-window'] || ctx.env.PATHSTORM_NO_WINDOW || !hasDisplay(ctx.env)
  /** "Opened" is said only after the page itself has called: a browser can start and die at once. */
  const show = async (url: string) => {
    if (quiet) return 'none' as const
    await expectWindow(url)
    const how = await openWindow(url, { profileDir: join(cacheRoot(), 'window'), env: ctx.env, arrived: () => pageArrived(url) })
    if (how === 'none') await expectWindow(url, false)
    return how
  }
  const said = (url: string, how: How) => [t.opened(url, how === 'window' ? t.inWindow : how === 'tab' ? t.inTab : t.notOpened), t.tellOpen(how !== 'none', runId), t.serverEnds].join('\n')
  const running = await runningServer(project.root, runId, language)
  // The live view turns into the report by itself; a second window would only be in the way.
  if (running && running.windows > 0) return { code: EXIT.ok, text: t.shownThere(running.url), data: { url: running.url, opened: 'already', early } }
  if (running) {
    const how = await show(running.url)
    return { code: EXIT.ok, text: said(running.url, how), data: { url: running.url, opened: how, early } }
  }
  const child = spawn(process.execPath, [mainScript, 'open', ...(runId ? [runId] : []), '--foreground', '--json', '--lang', language], { cwd: project.root, env: ctx.env, detached: true, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  const url = await new Promise<string>((done, fail) => {
    let text = '', errors = ''
    child.stdout.on('data', (d) => { text += d; const end = text.indexOf('\n'); if (end > 0) try { done((JSON.parse(text.slice(0, end)) as { url: string }).url) } catch { fail(new Stop(text.trim())) } })
    child.stderr.on('data', (d) => { errors += d })
    child.once('error', fail)
    child.once('exit', () => fail(new Stop(errors.trim() || 'the local server did not start', EXIT.missing)))
  })
  child.removeAllListeners(); child.stdout.destroy(); child.stderr.destroy(); child.unref()
  const how = await show(url)
  return { code: EXIT.ok, text: said(url, how), data: { url, opened: how, pid: child.pid, early } }
}
