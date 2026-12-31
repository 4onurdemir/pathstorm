/** `example`: puts an example that ships with the tool into this project, code included, and explores it. */
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { MapDoc, Ref } from '../contract.ts'
import { loadRun, type Context, type FullRun, type Words } from '../report/run.ts'
import { shortText } from '../report/text.ts'
import { saveWork } from '../report/workStore.ts'
import { keep } from './approval.ts'
import { exitOf, type Args, type Ctx, type Outcome } from './commands.ts'
import { readMap, withFrozen } from './frozen.ts'
import { chosenLanguage, frameLang, requireLanguage, sameLanguage } from './language.ts'
import { EXIT, Project, readJson, Stop, writeJson } from './project.ts'
import { bindRun, proveFinding, type BindConfig, type ProveConfig } from './realCode.ts'
import { texts, type Lang, type Text } from './text.ts'
import { product } from '../product.ts'
import { packageRoot, type EnginePart } from './tools.ts'

const shelf = join(packageRoot, 'examples')
export const exampleNames = () => readdirSync(shelf, { withFileTypes: true }).filter((d) => d.isDirectory() && existsSync(join(shelf, d.name, 'map.json'))).map((d) => d.name).sort()
/** The file in the reader's language, else the English one. */
export function inLanguage(dir: string, name: string, code: string): string {
  const own = join(dir, `${name}.${code.split('-')[0]}.json`)
  return existsSync(own) ? own : join(dir, `${name}.json`)
}
/** An empty folder, also after an example was put into it. */
const nothingOfTheirs = (p: Project, examples: string[]) => (!existsSync(p.root) || readdirSync(p.root).every((x) => ['.git', '.DS_Store', product.dir].includes(x))) && p.maps().every((id) => examples.includes(id))
type Sentences = { fix?: string; findings: Record<string, { summary: string; actual: string; expected: string }> }

export async function example(ctx: Ctx, args: Args): Promise<Outcome> {
  const project = Project.find(ctx.cwd, ctx.home), lang = frameLang(args.lang, ctx), t = texts[lang], all = exampleNames()
  // Whoever leaves the name out in a project of their own wants to see what there is.
  if (args.example === undefined && !nothingOfTheirs(project, all)) {
    const examples = all.map((id) => ({ id, title: readJson<MapDoc>(inLanguage(join(shelf, id), 'map', chosenLanguage(ctx.home, project)?.code ?? lang))!.title }))
    return { code: EXIT.ok, data: { examples }, text: [...examples.map((e) => `${e.id}  ${e.title}`), '', t.exampleList].join('\n') }
  }
  const chosen = requireLanguage(ctx, project, lang), name = args.example === undefined ? 'file-upload' : String(args.example)
  if (!all.includes(name)) throw new Stop(t.noExample(name, all.join(', ')))
  if (args.proof && !existsSync(join(shelf, name, 'story/prove.json'))) throw new Stop(t.noProof)
  const engine = await ctx.tools.engine(), told: string[] = []
  // Asked for again with --proof, the run that is there goes on.
  let runId = args.proof ? project.runs().find((r) => { const c = readJson<Context>(join(project.runDir(r), 'context.json')); return c?.example && c.mapId === name }) : undefined
  if (!runId) {
    if (existsSync(project.mapDir(name))) throw new Stop(t.exampleExists(name))
    runId = await place(project, engine, name, chosen.code, ctx, t)
    told.push(t.exampleReady(project.mapDir(name)), ...(sameLanguage(chosen.code, 'en') || existsSync(join(shelf, name, `map.${chosen.code.split('-')[0]}.json`)) ? [] : [t.exampleOnlyEnglish]))
  }
  if (args.proof) told.push(...await proof(ctx, args, project, engine, await loadRun(project, engine, runId, lang), name, chosen.code, lang))
  const run = await loadRun(project, engine, runId, lang)
  return {
    code: exitOf(run.result.explorations), data: { example: name, map: name, dir: project.mapDir(name), runId, language: chosen.code, findings: run.result.findings.map((f) => ({ id: f.id, ruleId: f.ruleId, status: f.status })), binding: run.result.binding.state },
    text: [...told, '', shortText(run, lang), '', ...(args.proof || !existsSync(join(shelf, name, 'story/prove.json')) ? [] : [t.proofHint(name)]), t.exampleNext(runId), t.otherExamples(all.filter((x) => x !== name).join(', '))].join('\n'),
  }
}

async function place(p: Project, engine: EnginePart, name: string, code: string, ctx: Ctx, t: Text): Promise<string> {
  const from = join(shelf, name), dir = p.mapDir(name), doc = readJson<MapDoc>(inLanguage(from, 'map', code))!
  // The code the map talks about comes along; a map may use the code of another example.
  const own = (r: Ref): Ref => {
    const m = /^examples\/([\w-]+)\/([\w-]+)\//.exec(r.file)
    if (!m) return r
    const to = join(p.dir, 'examples', m[1]!, m[2]!)
    if (!existsSync(to)) cpSync(join(shelf, m[1]!, m[2]!), to, { recursive: true })
    return { ...r, file: `${p.dir.slice(p.root.length + 1)}/${r.file}` }
  }
  for (const item of [...doc.steps, ...doc.safeguards]) item.refs = item.refs.map(own)
  if (existsSync(join(from, 'code-fixed'))) cpSync(join(from, 'code-fixed'), join(p.dir, 'examples', name, 'code-fixed'), { recursive: true })
  mkdirSync(dir, { recursive: true })
  writeJson(join(dir, 'map.json'), doc)
  cpSync(join(from, 'map.blood'), join(dir, 'map.blood'))

  const map = readMap(dir), runId = engine.newRunId(), runDir = p.runDir(runId)
  keep(p, name, map)
  writeJson(join(runDir, 'context.json'), { mapId: name, mapHash: map.hash, approval: { userReply: '', at: '' }, changes: [], askAgain: [], example: true } satisfies Context)
  let last = 0
  const result = await withFrozen(map, (d) => engine.exploreMap(d, { runDir, runId, signal: ctx.signal, onEvent: (e) => { if (e.t === 'progress' && e.elapsedMs - last > 3000) { last = e.elapsedMs; ctx.log(t.exploring(e.states, e.depth, Math.round(e.elapsedMs / 1000))) } } }))
  const say = readJson<Sentences>(inLanguage(from, 'words', code))
  if (say) writeJson(join(runDir, 'words.json'), { findings: result.findings.flatMap((f) => (say.findings[f.ruleId] ? [{ id: f.id, ...say.findings[f.ruleId] }] : [])) } satisfies Words)
  const work = inLanguage(from, 'work', code), frame = code.startsWith('tr') ? 'tr' as const : 'en' as const
  // The list is an extra. An example whose list does not fit its run is still an example, and it says so.
  if (existsSync(work)) try { await saveWork(p, engine, await loadRun(p, engine, runId, frame), readJson(work), frame, ctx.signal) } catch (e) { ctx.log(`${work}\n${(e as Error).message}`) }
  return runId
}

/** The same bugs in the real code. Everything it needs lives in a temporary folder and goes away with it. */
async function proof(ctx: Ctx, args: Args, p: Project, engine: EnginePart, run: FullRun, name: string, code: string, lang: Lang): Promise<string[]> {
  const t = texts[lang], bind = await ctx.tools.bind(), from = join(shelf, name)
  if (!bind.findMysqld()) throw new Stop(t.noMysql, EXIT.missing)
  if (!args.yes && !ctx.env.PATHSTORM_MYSQL2) {
    if (!ctx.ask) throw new Stop(t.proofNeedsYes)
    if (!/^\s*(y|yes|e|evet)\s*$/i.test(await ctx.ask(t.proofAsk))) return [t.addYes]
  }
  ctx.log(t.proofRuns)
  const work = realpathSync(mkdtempSync(join(tmpdir(), 'example-')))
  try {
    const client = ctx.env.PATHSTORM_MYSQL2 ?? fetchClient(work), env = { TEST_NODE_CLIENT: client }
    const loop = fileURLToPath(new URL('../bind/drivers/pathstorm.ts', import.meta.url)), bound = join(work, 'bound')
    const map = readMap(p.mapDir(name)), settings = readJson<BindConfig>(join(from, 'story/bind.json'))!, file = join(work, 'settings.json')
    for (const part of ['code', 'story/bound']) cpSync(join(from, part), bound, { recursive: true })
    cpSync(loop, join(bound, 'pathstorm.ts'))

    const { races, ...common } = readJson<Omit<ProveConfig, 'race' | 'old'> & { races: Record<string, ProveConfig['race']> }>(join(from, 'story/prove.json'))!
    const fix = { summary: readJson<Sentences>(inLanguage(from, 'words', code))?.fix ?? '', diff: readFileSync(join(from, 'story/fix.diff'), 'utf8') }
    for (const finding of run.result.findings) {
      const race = races[finding.ruleId]
      if (!race) continue
      writeJson(file, {
        ...common, driver: { ...common.driver, env }, race, fix, old: { folder: join(from, 'code') }, fixed: { folder: join(from, 'code-fixed') },
        carry: { 'driver.ts': join(from, 'story/driver.ts'), 'platform.ts': join(from, 'story/bound/platform.ts'), 'pathstorm.ts': loop },
      } satisfies ProveConfig)
      await proveFinding(p, bind, run, finding, file, t)
    }
    writeJson(file, { ...settings, driver: { ...settings.driver, cwd: bound, env } } satisfies BindConfig)
    await bindRun(p, engine, bind, map, run, file, t)
    return []
  } finally { rmSync(work, { recursive: true, force: true }) }
}

function fetchClient(work: string): string {
  const dir = join(work, 'client')
  mkdirSync(dir)
  writeFileSync(join(dir, 'package.json'), '{"private":true}')
  const done = spawnSync('npm', ['install', 'mysql2@3', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: dir, encoding: 'utf8', shell: process.platform === 'win32' })
  if (done.status !== 0) throw new Stop(`npm install mysql2: ${(done.stderr || done.error?.message || '').trim().split('\n').slice(-3).join('\n')}`, EXIT.missing)
  return dir
}
