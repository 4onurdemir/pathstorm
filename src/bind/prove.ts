/**
 * Proof is three runs: overlapping on the old code (must be red), the same requests one at a time on
 * the old code (must be green), overlapping on the fixed code (must be green).
 */
import { execFileSync } from 'node:child_process'
import { constants, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { Bench } from './bench.ts'
import { everyStatement, oneAtATime, race, type RaceResult, type RaceSpec } from './race.ts'
import { CannotCompare, messageOf, type DbTarget, type DriverCommand } from './types.ts'

/** `folder`: copied as it is. `repo` and `ref`: that commit, unpacked; the repository is only read. */
export type Source = { folder: string } | { repo: string; ref: string }

export type ProofOptions = {
  old: Source
  fixed: Source
  /** Driver and test files put over both copies: path in the copy to the real file or folder. */
  carry?: Record<string, string>
  /** Runs with the copy as its working folder. */
  driver: Omit<DriverCommand, 'cwd'>
  race: RaceSpec
  /** Point for the fixed code when the fix changed the statement. */
  holdFixed?: RaceSpec['holdA']
  db: DbTarget
  allowDatabase?: string
  /** Default 5. */
  repeats?: number
  /** Parent folder of the copies. Default: the system's temp folder. */
  workDir?: string
}

export type Colour = 'red' | 'green' | 'invalid' | 'unstable'
export type RunSummary = { colour: Colour; runs: number; counts: Record<'red' | 'green' | 'invalid', number>; reasons: string[]; example?: RaceResult }
export type ProofResult = {
  verdict: 'proven' | 'ordinary-bug' | 'not-shown' | 'fix-fails' | 'cannot-compare' | 'unstable'
  why: string
  overlappedOld: RunSummary
  serialOld: RunSummary
  overlappedFixed: RunSummary
  /** The fixed code with the first request held before each of its statements in turn. */
  sweepFixed: { at: string; result: RaceResult }[]
}

export function copySource(source: Source, target: string): void {
  if ('folder' in source) {
    const from = realpathSync(source.folder)
    if ((realpathSync(dirname(target)) + sep).startsWith(from + sep)) throw new CannotCompare('the copy would land inside the code it copies')
    cpSync(from, target, { recursive: true, mode: constants.COPYFILE_FICLONE, verbatimSymlinks: true, filter: (p) => basename(p) !== '.git' && canCopy(p) })
    return
  }
  if (!/^[\w][\w./~^@{}-]*$/.test(source.ref)) throw new CannotCompare(`not a usable commit name: ${source.ref}`)
  mkdirSync(target)
  const tar = execFileSync('git', ['-C', source.repo, 'archive', '--format=tar', source.ref], { maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'pipe'] })
  // On Windows the first tar on the path may be one that takes "C:" for another computer.
  execFileSync(process.platform === 'win32' ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar', ['-xf', '-', '-C', target], { input: tar })
}

export function carryOver(carry: Record<string, string>, target: string) {
  for (const [to, from] of Object.entries(carry)) {
    const path = resolve(target, to)
    if (relative(target, path).startsWith('..')) throw new CannotCompare(`${to} is outside the copy`)
    if (!existsSync(from)) throw new CannotCompare(`${from} does not exist`)
    // Writing through a link would change the user's own files.
    mkdirSync(dirname(path), { recursive: true })
    if (!(realpathSync(dirname(path)) + sep).startsWith(realpathSync(target) + sep)) throw new CannotCompare(`${to} goes through a link out of the copy`)
    rmSync(path, { recursive: true, force: true })
    cpSync(from, path, { recursive: true, dereference: true })
  }
}

function summarize(results: RaceResult[]): RunSummary {
  const counts = { red: 0, green: 0, invalid: 0 }
  for (const r of results) counts[r.outcome]++
  const kinds = (['red', 'green', 'invalid'] as const).filter((k) => counts[k] > 0)
  const colour: Colour = kinds.length === 1 ? kinds[0]! : kinds.length === 0 ? 'invalid' : 'unstable'
  const example = results.find((r) => r.outcome === 'red') ?? results.find((r) => r.outcome === 'invalid') ?? results[0]
  return { colour, runs: results.length, counts, reasons: [...new Set(results.flatMap((r) => (r.reason ? [r.reason] : [])))], example }
}

function conclude(old: Colour, serial: Colour, fixed: Colour, sweep: RaceResult[]): [ProofResult['verdict'], string] {
  if (old === 'invalid' || serial === 'invalid') return ['cannot-compare', 'a run on the old code did not get far enough to judge the rule']
  if (old === 'unstable' || serial === 'unstable') return ['unstable', 'repeats on the old code gave different results']
  if (serial === 'red') return ['ordinary-bug', 'the rule breaks even with one request at a time, so overlap is not the cause']
  if (old === 'green') return ['not-shown', 'the old code passes too: this shows that nothing broke, not that a bug was fixed']
  if (fixed === 'red') return ['fix-fails', 'the rule still breaks on the fixed code']
  if (fixed === 'invalid') return ['cannot-compare', 'the run on the fixed code did not get far enough to judge the rule']
  if (fixed === 'unstable') return ['unstable', 'repeats on the fixed code gave different results']
  if (sweep.some((r) => r.outcome === 'red')) return ['fix-fails', 'the rule holds at the named point but breaks when the first request is held elsewhere']
  if (sweep.some((r) => r.outcome === 'invalid')) return ['cannot-compare', 'the fixed code could not be judged with the first request held elsewhere']
  return ['proven', 'red on the old code only when the requests overlap, green on the fixed code']
}

/** A running project leaves sockets and pipes in its folder. They are not code and cannot be copied. */
function canCopy(path: string): boolean {
  const s = lstatSync(path)
  return s.isFile() || s.isDirectory() || s.isSymbolicLink()
}

export async function prove(options: ProofOptions): Promise<ProofResult> {
  const broken = (e: unknown): RunSummary => ({ colour: 'invalid', runs: 0, counts: { red: 0, green: 0, invalid: 0 }, reasons: [messageOf(e)] })
  const repeats = Math.max(2, options.repeats ?? 5)
  let work: string | null = null, bench: Bench | null = null
  try {
    // Refuses a database that is not temporary before anything is copied or run.
    bench = await Bench.open(options.db, options.allowDatabase)
    const parent = options.workDir ?? tmpdir()
    mkdirSync(parent, { recursive: true })
    work = mkdtempSync(join(realpathSync(parent), 'proof-'))
    const drivers = (['old', 'fixed'] as const).map((name): DriverCommand => {
      const cwd = join(work!, name)
      copySource(options[name], cwd)
      carryOver(options.carry ?? {}, cwd)
      return { ...options.driver, cwd }
    })
    const [old, fixed] = drivers as [DriverCommand, DriverCommand]
    const many = async (one: (i: number) => Promise<RaceResult>) => {
      const results: RaceResult[] = []
      for (let i = 0; i < repeats; i++) results.push(await one(i))
      return summarize(results)
    }
    const overlappedOld = await many(() => race(bench!, old, options.race))
    const serialOld = await many((i) => oneAtATime(bench!, old, options.race, i % 2 ? 'ba' : 'ab'))
    const fixedRace = { ...options.race, holdA: options.holdFixed ?? options.race.holdA }
    const overlappedFixed = await many(() => race(bench!, fixed, fixedRace))
    const sweepFixed = overlappedFixed.colour === 'green' ? await everyStatement(bench, fixed, options.race) : []
    const [verdict, why] = conclude(overlappedOld.colour, serialOld.colour, overlappedFixed.colour, sweepFixed.map((s) => s.result))
    return { verdict, why, overlappedOld, serialOld, overlappedFixed, sweepFixed }
  } catch (e) {
    return { verdict: 'cannot-compare', why: messageOf(e), overlappedOld: broken(e), serialOld: broken(e), overlappedFixed: broken(e), sweepFixed: [] }
  } finally {
    await bench?.close()
    if (work) rmSync(work, { recursive: true, force: true })
  }
}
