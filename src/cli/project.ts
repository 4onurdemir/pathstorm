/** Files of the tool inside the user's project. */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { product } from '../product.ts'
import { moveOver } from '../engine/move.ts'

export const EXIT = { ok: 0, found: 1, usage: 2, notApproved: 3, undecided: 4, broken: 5, missing: 6 } as const

/** An error that is meant for the reader: no stack, a fixed exit code. */
export class Stop extends Error {
  readonly code: number
  constructor(message: string, code: number = EXIT.usage) { super(message); this.code = code }
}

const ID = /^[A-Za-z][A-Za-z0-9_-]*$/
/** Ids become folder names, so nothing that could leave the folder is accepted. */
export function safeId(id: string | undefined, what: string): string {
  if (!id || !ID.test(id)) throw new Stop(`${what}: "${id ?? ''}" is not a usable name (letters, digits, _ and -)`)
  return id
}
export function safeRunId(id: string): string {
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(id)) throw new Stop(`"${id}" is not a run`)
  return id
}

export class Project {
  readonly root: string
  constructor(root: string) { this.root = root }

  /** The nearest folder above that already has maps, else the repository, else the folder itself. */
  static find(cwd: string, home = homedir()): Project {
    let repo: string | null = null
    for (let at = resolve(cwd); ; at = dirname(at)) {
      if (at !== home && existsSync(join(at, product.dir))) return new Project(at)
      if (!repo && existsSync(join(at, '.git'))) repo = at
      if (repo || dirname(at) === at) return new Project(repo ?? resolve(cwd))
    }
  }

  get dir() { return join(this.root, product.dir) }
  /** In the folder that may be deleted at any time; the file is empty. */
  get lockFile() { return join(this.dir, 'runs', '.lock') }
  get rulesFile() { return join(this.dir, 'rules.json') }
  mapDir(id: string) { return join(this.dir, 'maps', safeId(id, 'map')) }
  runDir(id: string) { return join(this.dir, 'runs', safeRunId(id)) }
  maps(): string[] { return folders(join(this.dir, 'maps')) }
  /** Newest first; run ids begin with the time. */
  /** A folder without events belongs to a run that never began. */
  runs(): string[] { return folders(join(this.dir, 'runs')).filter((id) => existsSync(join(this.dir, 'runs', id, 'events.ndjson'))).sort().reverse() }

  existingMap(id: string | undefined): string {
    const all = this.maps()
    if (id === undefined) {
      if (all.length === 1) return all[0]!
      throw new Stop(all.length === 0 ? `there is no map in ${this.dir}; make one with: ${product.bin} new <name>` : `say which map: ${all.join(', ')}`)
    }
    if (!existsSync(join(this.mapDir(id), 'map.json'))) throw new Stop(`there is no map "${id}"${all.length ? `; there are: ${all.join(', ')}` : ''}`)
    return id
  }
  /**
   * The run a command is about. Without a name it is never guessed: another agent's run may be the newest.
   * Reading may leave the name out while all runs are of one map, writing only while there is one run.
   */
  existingRun(id: string | undefined, use: 'read' | 'write', say: (list: string) => string): string {
    const all = this.runs()
    if (id) { if (!all.includes(safeRunId(id))) throw new Stop(`there is no run "${id}"`); return id }
    if (all.length === 0) throw new Stop('there is no run yet')
    const mapOf = (run: string) => { try { return readJson<{ mapId: string }>(join(this.runDir(run), 'context.json'))?.mapId ?? run } catch { return run } }
    const newest = new Map<string, string>()
    for (const run of all) if (!newest.has(mapOf(run))) newest.set(mapOf(run), run)
    if (use === 'read' ? newest.size > 1 : all.length > 1) throw new Stop(say([...newest].map(([map, run]) => `${run} (${map})`).join(', ')))
    return all[0]!
  }

  /** Null when `file:line` names a line with text in this project, else what is wrong with it. */
  refProblem(file: string, line: number): string | null {
    const path = isAbsolute(file) ? file : join(this.root, file), at = `${file}:${line}`
    const inside = relative(this.root, path)
    if (inside.startsWith('..') || isAbsolute(inside)) return `${at} is outside the project`
    if (!existsSync(path) || !statSync(path).isFile()) return `${at}: there is no such file`
    if (!Number.isInteger(line) || line < 1) return `${at}: not a line number`
    const lines = readFileSync(path, 'utf8').split('\n')
    if (line > lines.length) return `${at}: the file has only ${lines.length} lines`
    if (lines[line - 1]!.trim() === '') return `${at}: that line is empty`
    return null
  }
}

const folders = (dir: string) => existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith('.')).map((d) => d.name).sort() : []

export function readJson<T>(path: string): T | null {
  let text: string
  try { text = readFileSync(path, 'utf8') } catch { return null }
  try { return JSON.parse(text) as T } catch (e) { throw new Stop(`${path} is not valid JSON: ${(e as Error).message}`, EXIT.broken) }
}
/** Written beside and renamed, so a crash never leaves half a file. */
export function writeText(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true })
  const temp = `${path}.${process.pid}.tmp`
  writeFileSync(temp, text)
  moveOver(temp, path)
}
export const writeJson = (path: string, value: unknown) => writeText(path, `${JSON.stringify(value, null, 2)}\n`)
