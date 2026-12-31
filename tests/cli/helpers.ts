/** A project in a temporary folder, a fake home and a fake engine. Nothing here touches the real home folder. */
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { after } from 'node:test'
import type { Ctx } from '../../src/cli/commands.ts'
import { userSettings, writeLanguage } from '../../src/cli/language.ts'
import { run } from '../../src/cli/main.ts'
import type { EnginePart, ExploreCall, Tools } from '../../src/cli/tools.ts'
import { realTools } from '../../src/cli/tools.ts'
import type { Exploration, MapDoc, Result, Verdict } from '../../src/contract.ts'
import { loadMap } from '../../src/engine/mapFile.ts'
import { readRun } from '../../src/engine/readRun.ts'

/**
 * What a program under test may see of this computer. Windows takes the home folder from USERPROFILE and
 * would fall back to the real one; without SystemRoot programs do not start there.
 */
export function cleanEnv(home: string, more: Record<string, string> = {}): NodeJS.ProcessEnv {
  const keep = ['PATH', 'SystemRoot', 'TEMP', 'TMP', 'PATHEXT', 'COMSPEC'].flatMap((k) => (process.env[k] === undefined ? [] : [[k, process.env[k]]]))
  return { ...Object.fromEntries(keep), HOME: home, USERPROFILE: home, LANG: 'en_US.UTF-8', ...more }
}

export const root = join(import.meta.dirname, '../..')
const made: string[] = []
after(() => { for (const dir of made) rmSync(dir, { recursive: true, force: true }) })
export function tempDir(name = 'cli-'): string { const dir = realpathSync(mkdtempSync(join(tmpdir(), name))); made.push(dir); return dir }

type Seen = { rule?: string; outcome: 'broken' | 'held' | 'untested' }
export type Script = {
  verdict?: Verdict; variants?: ('before' | 'after')[]
  /** Outcome of a rule, given the rules asked; the agreed form of a rule is asked in a map of its own. */
  outcome?: (rule: string, source: string) => Seen['outcome']
  /** Rows whose way the map does not take. */
  refuse?: string[]
  /** Stop before the last line, as a killed run does. */
  dieAfter?: { found?: string[]; withFix?: string[] }
}

export function fakeEngine(script: Script = {}): EnginePart & { explored: string[]; script: Script } {
  let count = 0
  const explored: string[] = []
  return {
    explored, script, readRun,
    newRunId: () => `run-${String(++count).padStart(3, '0')}`,
    checkMap: async (dir) => { const m = await loadMap(dir); return { ok: m.problems.length === 0, mapHash: m.hash, problems: m.problems, notes: ['the forbidden example of rule "one_discount" is possible in the map as it is'] } },
    exportTransitions: async () => '', exportMap: async () => { throw new Error('the fake engine has no map') },
    // Takes every step, except in the rows the script names; the picture is not drawn again.
    walkWays: async (_dir, ways) => ways.map(({ key, steps }) => ({
      key, steps, root: 0, side: 'before' as const, start: { x: 0 }, path: steps.map((s) => ({ step: s, actor: 'a', label: s, state: { x: 1 }, changed: ['x'] })), breaks: [], ends: false,
      ...(script.refuse?.includes(key) ? { stop: { at: 1, step: steps[0]! } } : {}),
    })),
    drawWays: async () => null,
    selftest: async () => ({ ok: true, checks: [] }),
    findEngine: async () => ({ blood: '/nowhere/blood', env: {} }), ensureEngine: async () => ({ blood: '/nowhere/blood', env: {} }),
    exploreMap: async (dir: string, o: ExploreCall) => {
      const m = await loadMap(dir), at = new Date().toISOString()
      explored.push(m.source)
      const say = (e: object) => { if (o.runDir) { mkdirSync(o.runDir, { recursive: true }); appendFileSync(join(o.runDir, 'events.ndjson'), `${JSON.stringify(e)}\n`) } }
      say({ t: 'started', runId: o.runId, mapHash: m.hash, at })
      say({ t: 'progress', states: 5, edges: 9, depth: 2, elapsedMs: 4 })
      const explorations = (script.variants ?? ['before']).map((variant): Exploration => {
        const rules = m.doc.rules.map((r) => ({ id: r.id, outcome: script.outcome?.(r.id, m.source) ?? 'held' as const, whenSeen: null, ...(script.outcome?.(r.id, m.source) === 'broken' ? { path: [step(m.doc)] } : {}) }))
        const verdict = script.verdict ?? (rules.some((r) => r.outcome === 'broken') ? 'POSSIBLE_BUG' : rules.some((r) => r.outcome === 'untested') ? 'UNDECIDED' : 'NO_BUG_PATH')
        return { variant, verdict, states: 5, edges: 9, depth: 2, elapsedMs: 4, layers: [], sample: { nodes: [], total: 5 }, rules, steps: m.doc.steps.map((s) => ({ id: s.id, changedState: 1 })), boundsHit: [], stuck: { count: 0 }, controlRuleCaught: true }
      })
      if (script.dieAfter) { for (const ruleId of script.dieAfter.found ?? []) say({ t: 'found', ruleId, length: 3 }); if (script.dieAfter.withFix) { say({ t: 'phase', name: 'recheck' }); for (const ruleId of script.dieAfter.withFix) say({ t: 'found', ruleId, length: 3 }) } }
      const result: Result = {
        schema: 1, runId: o.runId, map: m.doc, mapHash: m.hash, startedAt: at, finishedAt: new Date().toISOString(), explorations, binding: { state: 'UNBOUND', checked: 0, total: 0 },
        safeguardTable: [], assumptionTable: [], loosened: [], pendingDecisions: [], notCovered: m.doc.notCovered,
        findings: explorations[0]!.rules.filter((r) => r.outcome === 'broken').map((r, i) => ({ id: `F${i + 1}`, ruleId: r.id, status: 'possible', harm: 'h', expected: 'e', actual: 'a', origin: 'map', path: r.path ?? [], refs: [] })),
      } as Result
      if (o.runDir && !script.dieAfter) { writeFileSync(join(o.runDir, 'result.json'), JSON.stringify(result)); say({ t: 'finished', mapHash: m.hash, at }) }
      return result
    },
  }
}
const step = (doc: MapDoc) => ({ step: doc.steps[0]!.id, actor: doc.steps[0]!.actor, label: doc.steps[0]!.label, state: { x: 1 }, changed: ['x'] })

export type Bench = {
  dir: string; home: string; engine: ReturnType<typeof fakeEngine>; ctx: Ctx; log: string[]
  cli(...argv: string[]): Promise<{ code: number; out: string; err: string; json: Record<string, any> }>
  map: string; edit(change: (doc: MapDoc) => void): void; blood(find: string, put: string): void
}
/** A project whose map is the template's coupon map with a comment more, so it does not count as untouched. */
export function project(script: Script = {}, real = false): Bench {
  const dir = tempDir(), home = tempDir('home-'), engine = fakeEngine(script), log: string[] = []
  if (home === homedir()) throw new Error('refusing to use the real home folder')
  mkdirSync(join(dir, '.git'))
  writeFileSync(join(dir, 'CouponController.php'), Array.from({ length: 30 }, (_, i) => `// line ${i + 1}`).join('\n'))
  const map = join(dir, '.pathstorm/maps/coupon')
  mkdirSync(map, { recursive: true })
  cpSync(join(root, 'engine/template'), map, { recursive: true })
  const edit = (change: (doc: MapDoc) => void) => { const f = join(map, 'map.json'), doc = JSON.parse(readFileSync(f, 'utf8')) as MapDoc; change(doc); writeFileSync(f, JSON.stringify(doc, null, 2)) }
  const blood = (find: string, put: string) => { const f = join(map, 'map.blood'), s = readFileSync(f, 'utf8'); if (!s.includes(find)) throw new Error(`not in map.blood: ${find}`); writeFileSync(f, s.replace(find, () => put)) }
  edit((d) => { d.id = 'coupon' })
  // The user chose English once; tests about the choice itself remove it.
  writeLanguage(userSettings(home), 'en')
  writeFileSync(join(map, 'map.blood'), `${readFileSync(join(map, 'map.blood'), 'utf8')}\n// ours\n`)
  const tools: Tools = real ? realTools : { engine: async () => engine, bind: realTools.bind }
  const ctx: Ctx = { cwd: dir, env: { LANG: 'en_US.UTF-8', PATH: '' }, home, tools, log: (l) => { log.push(l) }, announce: (l) => { log.push(l) }, stdin: async () => '' }
  return {
    dir, home, engine, ctx, log, map, edit, blood,
    cli: async (...argv) => {
      const out: string[] = [], err: string[] = []
      const code = await run(argv, ctx, (l) => out.push(l), (l) => err.push(l)), text = out.join('\n')
      let json: Record<string, any> = {}
      if (argv.includes('--json')) json = JSON.parse(text)
      return { code, out: text, err: err.join('\n'), json }
    },
  }
}
export async function agreed(b: Bench, reply = 'ok'): Promise<void> {
  const p = await b.cli('propose', 'coupon', '--json')
  if (p.code !== 0) throw new Error(`propose: ${p.out}${p.err}`)
  const a = await b.cli('approve', 'coupon', '--reply', reply, ...(p.json.messageId ? ['--message', p.json.messageId] : []))
  if (a.code !== 0) throw new Error(`approve: ${a.err}`)
}
export { existsSync, join, readFileSync, writeFileSync }
