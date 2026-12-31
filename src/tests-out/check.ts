/**
 * Runs a test somebody else wrote, with the project's own command, and says what its result is worth.
 * Knows no language and no test framework: it reads the exit code and the lines the recipe asks for.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { exitOnSignals } from '../bind/onExit.ts'
import { carryOver, copySource } from '../bind/prove.ts'
import type { Recipe } from './recipe.ts'
import { recipeWords, type RecipeWords } from './recipeWords.ts'

export type Kind = 'right-reason' | 'other-reason' | 'not-built' | 'unstable' | 'green' | 'uncertain'
export type Judged = { kind: Kind; why?: string }
export type Side = Judged & { runs: number; output: string }
export type Checked = Judged & { id: string; old: Side; /** Missing: not needed, or the first runs were not red for the right reason. */ alone?: Side; fixed?: Side; good: boolean }
export type CheckOptions = {
  recipe: Recipe; command: string
  /** A folder is used as it is. Anything else is a commit of `repo`, unpacked into a temporary folder. */
  old: string; fixed?: string; repo: string
  /** Files put over an unpacked commit: path in it to the real file. */
  carry?: Record<string, string>
  /** Default 3. */ repeats?: number; /** Default 120000. */ timeoutMs?: number
  env?: NodeJS.ProcessEnv; onRun?: (side: 'old' | 'alone' | 'fixed', r: Judged) => void
}
type Ran = { code: number | null; signal: string | null; late: boolean; text: string; lines: string[] }

const live = new Set<ChildProcess>()
/**
 * The command runs in a shell and may start a server: the whole group ends with it. Windows has no groups; there the
 * tree is ended, which can be found only while the shell still runs. What gets away must not hold this program open
 * through the pipes it inherited, so those are closed.
 */
function stop(child: ChildProcess) {
  try {
    if (process.platform !== 'win32') process.kill(-child.pid!, 'SIGKILL')
    else if (child.exitCode === null && child.signalCode === null) spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
  } catch { /* gone already */ }
  child.stdout?.destroy(); child.stderr?.destroy()
}
process.on('exit', () => { for (const child of live) stop(child) })

export type Finished = { code: number | null; signal: string | null; late: boolean; text: string }
/** One run of a shell command that may start others. Nothing it started is left behind. */
export async function runCommand(command: string, cwd: string, env: NodeJS.ProcessEnv, limitMs: number, abort?: AbortSignal): Promise<Finished> {
  // A test runner inside a test runner of Node would report to the outer one.
  const { NODE_TEST_CONTEXT: _, ...clean } = env
  exitOnSignals()
  const child = spawn(command, { shell: true, cwd, detached: process.platform !== 'win32', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: clean })
  live.add(child)
  let text = '', late = false
  for (const out of [child.stdout, child.stderr]) out.on('data', (d) => { text = (text + String(d)).slice(-200_000) })
  const timer = setTimeout(() => { late = true; stop(child) }, limitMs), given = () => stop(child)
  abort?.addEventListener('abort', given, { once: true })
  if (abort?.aborted) given()
  const [code, signal] = await new Promise<[number | null, string | null]>((done) => {
    child.on('error', (e) => { text += e.message; done([null, null]) })
    child.on('close', (c, s) => done([c, s]))
    // What the command left running would hold the pipes open.
    child.on('exit', (c, s) => { setTimeout(() => { stop(child); done([c, s]) }, 500).unref() })
  })
  clearTimeout(timer); abort?.removeEventListener('abort', given)
  // Also after an ordinary end: a process left behind would meddle with the next run.
  stop(child); live.delete(child)
  return { code, signal, late, text }
}

async function runOnce(o: CheckOptions, cwd: string, order: 'overlap' | 'alone'): Promise<Ran> {
  const dir = mkdtempSync(join(realpathSync(tmpdir()), 'evidence-')), file = join(dir, 'lines')
  try {
    const ran = await runCommand(o.command, cwd, { ...(o.env ?? process.env), PATHSTORM_EVIDENCE: file, PATHSTORM_ORDER: order }, o.timeoutMs ?? 120_000)
    // The file is what counts; the screen only if the test had no use for the file. Quoted source code in an error message does not match.
    const from = existsSync(file) ? readFileSync(file, 'utf8') : ran.text
    const lines = from.split(/\r?\n/).flatMap((l) => /^[#\s>|]*PATHSTORM (\S+ .+?)\s*$/.exec(l)?.[1] ?? []).filter((l) => l.startsWith(`${o.recipe.id} `)).map((l) => l.slice(o.recipe.id.length + 1))
    return { ...ran, lines }
  } finally { rmSync(dir, { recursive: true, force: true }) }
}

/** From the first line that speaks of an error, else the end. */
export function cause(text: string): string {
  const lines = text.trim().split('\n'), at = lines.findIndex((l) => /error|exception|fatal/i.test(l))
  return (at < 0 ? lines.slice(-12) : lines.slice(at, at + 12)).map((l) => l.slice(0, 300)).join('\n')
}

/** One run. "right-reason" here means: the rule of the recipe broke and the overlap was seen. */
export function judge(r: Ran, recipe: Recipe, order: 'overlap' | 'alone', limitMs: number): Judged {
  const w = recipeWords[recipe.lang], ids = recipe.rules.map((x) => x.id), red = r.late || r.code !== 0, crossing = recipe.overlaps.length > 0
  const rule = (how: string) => r.lines.flatMap((l) => (l.startsWith('rule ') && l.endsWith(` ${how}`) ? [l.slice(5, -how.length - 1)] : [])), broken = rule('broken'), holds = rule('holds')
  const said = (word: string) => r.lines.indexOf(word), firstRule = r.lines.findIndex((l) => l.startsWith('rule ')), met = (at: number) => at >= 0 && (firstRule < 0 || at < firstRule)
  if (r.late) return { kind: 'not-built', why: w.timeout(Math.round(limitMs / 1000)) }
  if (said('started') < 0) return red ? { kind: 'not-built', why: w.noStart(r.signal ?? `exit ${r.code}`) } : { kind: 'uncertain', why: w.greenNoStart }
  if (broken.some((x) => holds.includes(x))) return { kind: 'uncertain', why: w.bothWays }
  const overlap = met(said('overlap')), waited = met(said('waited'))
  if (order === 'alone' && (overlap || waited)) return { kind: 'uncertain', why: w.aloneIgnored }
  const seen = order === 'alone' || !crossing || overlap, mine = broken.filter((x) => ids.includes(x))
  if (red) {
    if (mine.length) return seen ? { kind: 'right-reason' } : { kind: 'uncertain', why: w.noOverlap }
    if (broken.length) return { kind: 'other-reason', why: w.otherRule(broken.join(', '), ids.join(', ')) }
    if (holds.length) return { kind: 'other-reason', why: w.heldButRed }
    return seen && crossing && order === 'overlap' ? { kind: 'uncertain', why: w.noVerdict } : { kind: 'not-built', why: w.beforeRule }
  }
  if (broken.length) return { kind: 'uncertain', why: w.brokenButGreen }
  if (!ids.every((x) => x === 'stuck' || holds.includes(x))) return { kind: 'uncertain', why: w.noVerdict }
  return seen || waited ? { kind: 'green' } : { kind: 'uncertain', why: w.noOverlap }
}

export async function checkTest(o: CheckOptions): Promise<Checked> {
  const w = recipeWords[o.recipe.lang], repeats = Math.max(2, o.repeats ?? 3), limit = o.timeoutMs ?? 120_000
  const work = mkdtempSync(join(realpathSync(tmpdir()), 'check-'))
  const place = (source: string, name: string) => {
    if (existsSync(source) && statSync(source).isDirectory()) return source
    const cwd = join(work, name)
    copySource({ repo: o.repo, ref: source }, cwd)
    carryOver(o.carry ?? {}, cwd)
    return cwd
  }
  const side = async (name: 'old' | 'alone' | 'fixed', cwd: string): Promise<Side> => {
    const all: Judged[] = [], order = name === 'alone' ? 'alone' : 'overlap'
    let output = ''
    for (let i = 0; i < repeats; i++) {
      const ran = await runOnce(o, cwd, order), j = judge(ran, o.recipe, order, limit)
      if (i === 0 || j.kind !== all[0]!.kind) output = ran.text
      all.push(j); o.onRun?.(name, j)
    }
    const kinds = [...new Set(all.map((j) => j.kind))]
    return { ...(kinds.length === 1 ? all[0]! : { kind: 'unstable' as const, why: w.differs(kinds.map((k) => `${w.verdict[k]} ${all.filter((j) => j.kind === k).length}`).join(', ')) }), runs: all.length, output: cause(output) }
  }
  try {
    const cwd = place(o.old, 'old'), repairedAt = o.fixed === undefined ? undefined : place(o.fixed, 'fixed'), old = await side('old', cwd)
    let verdict: Judged = { kind: old.kind, ...(old.why ? { why: old.why } : old.kind === 'green' ? { why: o.recipe.expect === 'green' ? w.expectGreen : w.notCaught } : {}) }, alone: Side | undefined
    if (old.kind === 'right-reason' && o.recipe.overlaps.length) {
      alone = await side('alone', cwd)
      if (alone.kind === 'right-reason') verdict = { kind: 'other-reason', why: w.aloneBroken }
      else if (alone.kind !== 'green') verdict = { kind: alone.kind === 'unstable' ? 'unstable' : 'uncertain', why: w.aloneMissing(alone.why ?? w.verdict[alone.kind]) }
    }
    const fixed = repairedAt === undefined ? undefined : await side('fixed', repairedAt)
    return { id: o.recipe.id, ...verdict, old, ...(alone ? { alone } : {}), ...(fixed ? { fixed } : {}), good: verdict.kind === 'right-reason' && (!fixed || fixed.kind === 'green') }
  } finally { rmSync(work, { recursive: true, force: true }) }
}

export function checkedText(c: Checked, recipe: Recipe): string {
  const w: RecipeWords = recipeWords[recipe.lang], row = (name: string, s: Side | undefined) => (s ? [`- ${name}: ${w.verdict[s.kind]}, ${w.runs(s.runs)}${s.why ? `. ${s.why}` : ''}`] : [])
  const bad = [c.old, c.alone, c.fixed].find((s) => s && s.kind !== 'green' && s.kind !== 'right-reason')
  return [
    `${c.id}: ${w.verdict[c.kind]}${c.why ? `. ${c.why}` : ''}`, ...row(w.old, c.old), ...row(w.alone, c.alone), ...row(w.fixed, c.fixed),
    ...(c.kind === 'right-reason' && !c.fixed ? [w.noFixed] : []), ...(bad?.output ? ['', `${w.lastOutput}:`, bad.output] : []), '', w.claim,
  ].join('\n')
}
