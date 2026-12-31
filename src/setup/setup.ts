/**
 * Connects the tool to coding agents. Shows every change first and works it out again when it writes. A journal
 * remembers what was there before, so --undo gives the same bytes back, and when the agent has
 * changed its own settings in the meantime, takes out only what was added here.
 */
import { createHash } from 'node:crypto'
import { chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { withLock } from '../cli/lock.ts'
import { moveOver } from '../engine/move.ts'
import { product } from '../product.ts'
import { AGENTS, onPath, type Agent, type Command } from './agents.ts'
import { getRaw, keysAt, removeAt, setRaw } from './jsonEdit.ts'
import { skillFiles } from './skillFiles.ts'
import { clashes, findTable, removeTable, setTable } from './tomlEdit.ts'

const NAME: string = product.bin
export const REMINDER = [
  'For every task, choose the way of checking that fits the risk. If the result depends on how things',
  'interact over time (overlap, interruption, repetition, order, old information) and a mistake would',
  `matter, consider the ${NAME} skill on your own. If a few ordinary tests would settle it, use those.`,
]
const MARK = [`<!-- ${NAME}:start -->`, `<!-- ${NAME}:end -->`] as const

type Bytes = Buffer
const sha = (b: Bytes | string) => createHash('sha256').update(b).digest('hex')

type SettingsNote = { kind: 'settings'; agent: string; file: string; format: 'json' | 'toml'; path: string[]; created: boolean; before: string; after: string | null; backup: string | null; previous: string | null; madeParents: string[][] }
type SkillNote = { kind: 'skill'; dir: string; files: Record<string, string>; /** Files of ours this setup replaces; still there if it dies halfway. */ was?: Record<string, string>; backup: string | null; madeDirs: string[] }
type ReminderNote = { kind: 'reminder'; file: string; created: boolean; block: string; before: string; after: string | null; backup: string | null }
type Note = SettingsNote | SkillNote | ReminderNote
type Journal = { schema: 1; notes: Note[] }

export type Change = { what: string; file: string; action: 'add' | 'update' | 'same' | 'remove' | 'keep' | 'failed'; detail?: string }
/** `note` is what undo needs and is written down first; `write` then makes the change. */
type Planned = Change & { note?: Note; write?: () => void }

export type SetupOptions = {
  home: string; env: NodeJS.ProcessEnv; agents: Agent[]; command: Command
  /** The skill folder that ships with the package. */
  skill: string
  /** Files of a project that get the reminder. Only ever set after a clear yes. */
  reminderIn?: string[]
}

export const stateDir = (home: string) => join(home, '.local/state', NAME, 'setup')
/** Outside of the folder that undo removes, or a waiting process would hold a lock on a file that is gone. */
const lockFile = (home: string) => join(dirname(stateDir(home)), 'setup.lock')
const journalFile = (home: string) => join(stateDir(home), 'journal.json')
function readJournal(home: string): Journal {
  return existsSync(journalFile(home)) ? JSON.parse(readFileSync(journalFile(home), 'utf8')) as Journal : { schema: 1, notes: [] }
}

/** The file is not what the change was worked out from. */
class Changed extends Error {}
const sameBytes = (a: Bytes | null, b: Bytes | null) => (a === null || b === null ? a === b : a.compare(b) === 0)

/**
 * Follows links (settings are often linked from a dotfiles folder), keeps the rights, never leaves half a file.
 * With `from`, the file must still hold these bytes right before it is replaced.
 */
function replaceFile(path: string, content: Bytes | string, from?: Bytes | null): void {
  const target = existsSync(path) ? realpathSync(path) : path, folder = dirname(target), ours = `.${basename(target)}.${NAME}.`
  mkdirSync(folder, { recursive: true })
  // Only one setup runs at a time, so a half file with our name was left by one that died.
  for (const f of readdirSync(folder)) if (f.startsWith(ours) && f.endsWith('.tmp')) rmSync(join(folder, f), { force: true })
  const temp = join(folder, `${ours}${process.pid}.tmp`)
  writeFileSync(temp, content, { mode: 0o600, flag: 'wx' })
  try {
    if (existsSync(target)) chmodSync(temp, statSync(target).mode & 0o7777)
    if (from !== undefined && !sameBytes(read(path), from)) throw new Changed('the file keeps changing; try again when the agent is closed')
    moveOver(temp, target)
  } catch (e) { rmSync(temp, { force: true }); throw e }
}
/** Settings hold secrets, so copies are readable by their owner only. */
function saveBackup(home: string, label: string, content: Bytes): string {
  const dir = join(stateDir(home), 'backups')
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const file = join(dir, `${label}.${sha(content).slice(0, 12)}`)
  if (!existsSync(file)) writeFileSync(file, content, { mode: 0o600 })
  return file
}
function put(home: string, journal: Journal, note: Note): void {
  const same = (n: Note) => n.kind === note.kind && (n.kind === 'skill' ? n.dir === (note as SkillNote).dir : n.file === (note as SettingsNote).file)
  journal.notes = [...journal.notes.filter((n) => !same(n)), note]
  mkdirSync(stateDir(home), { recursive: true, mode: 0o700 })
  replaceFile(journalFile(home), `${JSON.stringify(journal, null, 2)}\n`)
}
const read = (path: string): Bytes | null => (existsSync(path) ? readFileSync(path) : null)

const tomlBody = (entry: Record<string, unknown>) => Object.entries(entry).map(([k, v]) => `${k} = ${JSON.stringify(v)}`)

function planServer(a: Agent, o: SetupOptions, journal: Journal): Planned {
  const file = a.config(o), old = read(file), text = old?.toString('utf8') ?? '', path = a.path(text, NAME), entry = a.entry(o.command)
  if (old && Buffer.from(text, 'utf8').compare(old) !== 0) throw new Error('the file is not valid UTF-8')
  let next: string, previous: string | null, isSame: boolean
  const madeParents: string[][] = []
  if (a.format === 'toml') {
    const name = path.join('.')
    if (clashes(text, path[0]!, NAME)) throw new Error(`"${path[0]}" is written in a form this tool does not change. Add by hand:\n[${name}]\n${tomlBody(entry).join('\n')}`)
    previous = findTable(text, name)?.text ?? null
    next = setTable(text, name, tomlBody(entry))
    isSame = previous !== null && previous.trim().replace(/\r/g, '') === [`[${name}]`, ...tomlBody(entry)].join('\n')
  } else {
    previous = getRaw(text, path)
    isSame = previous !== null && sameJson(previous, entry)
    for (let i = 1; i < path.length; i++) if (keysAt(text, path.slice(0, i)) === null) madeParents.push(path.slice(0, i))
    next = setRaw(text, path, JSON.stringify(entry, null, 2))
  }
  const what = `${a.name}: MCP`, detail = a.format === 'toml' ? [`[${path.join('.')}]`, ...tomlBody(entry)].join('\n') : `${path.join('.')} = ${JSON.stringify(entry)}`
  if (isSame) return { what, file, action: 'same' }
  return {
    what, file, action: previous === null ? 'add' : 'update', detail,
    get note(): Note {
      const before = old ?? Buffer.alloc(0), known = journal.notes.find((n): n is SettingsNote => n.kind === 'settings' && n.file === file)
      // On a second run the first "before" stays the one to go back to, as long as nobody else wrote in between.
      // If the file still is that "before", the first run died before it changed anything and does not count.
      if (known && known.before !== sha(before)) return { ...known, path, after: known.after === sha(before) ? sha(next) : null }
      return { kind: 'settings', agent: a.id, file, format: a.format, path, created: old === null, before: sha(before), after: sha(next), backup: old ? saveBackup(o.home, `${a.id}-${basename(file)}`, old) : null, previous, madeParents }
    },
    write: () => replaceFile(file, next, old),
  }
}
function sameJson(raw: string, entry: unknown): boolean {
  try { return JSON.stringify(JSON.parse(raw)) === JSON.stringify(entry) } catch { return false }
}

/** Paths with "/" on every system: they are compared with the names in the package and kept in the journal. */
function filesIn(dir: string, base = dir): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) => d.isDirectory() ? filesIn(join(dir, d.name), base) : d.isFile() && !d.name.startsWith('.') ? [relative(base, join(dir, d.name)).split(sep).join('/')] : []).sort()
}

function planSkill(dir: string, who: string[], o: SetupOptions, journal: Journal): Planned {
  const what = `${who.join(', ')}: skill`
  if (!existsSync(join(o.skill, 'SKILL.md'))) return { what, file: dir, action: 'failed', detail: `the package has no skill at ${o.skill}` }
  let there = false
  try { there = true; if (lstatSync(dir).isSymbolicLink()) return { what, file: dir, action: 'keep', detail: 'a link; left as it is' } } catch { there = false }
  const ship = skillFiles(o.skill)
  const have = there ? filesIn(dir) : []
  const known = journal.notes.find((n): n is SkillNote => n.kind === 'skill' && n.dir === dir)
  const isForeign = (f: string) => { const now = sha(readFileSync(join(dir, f))); return known?.files[f] !== now && known?.was?.[f] !== now }
  const differs = have.length !== ship.size || [...ship].some(([f, b]) => { const old = read(join(dir, f)); return !old || old.compare(b) !== 0 })
  if (there && !differs) return { what, file: dir, action: 'same' }
  return {
    what, file: dir, action: there ? 'update' : 'add', detail: [...ship.keys()].join(', '),
    get note(): Note {
      const madeDirs: string[] = [...known?.madeDirs ?? []]
      if (!there) for (let d = dir; !existsSync(d); d = dirname(d)) madeDirs.push(d)
      let backup = known?.backup ?? null
      // Files that are not ours, or that somebody changed, are copied away before they are replaced.
      const foreign = have.filter(isForeign)
      if (foreign.length > 0) {
        backup ??= join(stateDir(o.home), 'backups', `skill-${sha(dir).slice(0, 8)}-${Date.now()}`)
        for (const f of foreign) if (!existsSync(join(backup, f))) { mkdirSync(dirname(join(backup, f)), { recursive: true, mode: 0o700 }); writeFileSync(join(backup, f), readFileSync(join(dir, f)), { mode: 0o600 }) }
      }
      const was = Object.fromEntries(have.filter((f) => !isForeign(f)).map((f) => [f, sha(readFileSync(join(dir, f)))]))
      return { kind: 'skill', dir, files: Object.fromEntries([...ship].map(([f, b]) => [f, sha(b)])), was, backup, madeDirs }
    },
    write: () => {
      const old = have.filter((f) => !ship.has(f) && !isForeign(f))
      for (const [f, b] of ship) replaceFile(join(dir, f), b)
      for (const f of old) rmSync(join(dir, f), { force: true })
    },
  }
}

const blockOf = (nl: string) => [MARK[0], ...REMINDER, MARK[1]].join(nl)
function planReminder(file: string, o: SetupOptions): Planned {
  const old = read(file), text = old?.toString('utf8') ?? '', nl = text.includes('\r\n') ? '\r\n' : '\n', what = 'reminder'
  if (text.includes(MARK[0])) return { what, file, action: 'same' }
  const block = (text === '' ? '' : text.endsWith('\n') ? nl : nl + nl) + blockOf(nl) + nl, next = text + block
  return {
    what, file, action: 'add', detail: REMINDER.join('\n'),
    get note(): Note { return { kind: 'reminder', file, created: old === null, block, before: sha(old ?? ''), after: sha(next), backup: old ? saveBackup(o.home, `project-${basename(file)}`, old) : null } },
    write: () => replaceFile(file, next, old),
  }
}

export type Plan = { changes: Change[]; apply(): Change[] }

export function planSetup(o: SetupOptions): Plan {
  const work: (() => Planned)[] = []
  const guard = (what: string, file: string, make: (journal: Journal) => Planned) => work.push(() => { try { return make(readJournal(o.home)) } catch (e) { return { what, file, action: 'failed', detail: (e as Error).message } } })
  for (const a of o.agents) guard(`${a.name}: MCP`, a.config(o), (journal) => planServer(a, o, journal))
  const places = new Map<string, string[]>()
  for (const a of o.agents) places.set(join(a.skills(o), NAME), [...places.get(join(a.skills(o), NAME)) ?? [], a.name])
  for (const [dir, who] of places) guard(`${who.join(', ')}: skill`, dir, (journal) => planSkill(dir, who, o, journal))
  for (const file of o.reminderIn ?? []) guard('reminder', file, () => planReminder(file, o))
  const plain = (p: Planned): Change => ({ what: p.what, file: p.file, action: p.action, ...(p.detail === undefined ? {} : { detail: p.detail }) })
  return {
    changes: work.map((make) => plain(make())),
    apply: () => withLock(lockFile(o.home), () => work.map((make) => untilStill(() => {
      // Worked out again now: the person may have thought about it for minutes, and the agents save to these files too.
      const p = make()
      if (!p.write) return plain(p)
      // What undo needs is on disk before the change, so a death in between can still be undone.
      try { put(o.home, readJournal(o.home), p.note!); p.write(); return plain(p) } catch (e) { if (e instanceof Changed) throw e; return { ...plain(p), action: 'failed', detail: (e as Error).message } }
    }, () => { const p = make(); return { ...plain(p), action: 'failed', detail: 'the file keeps changing; try again when the agent is closed' } }))),
  }
}

/** Repeats a change whose file was saved by somebody else in the last moment. */
function untilStill<T>(once: () => T, giveUp: () => T): T {
  for (let i = 0; i < 10; i++) try { return once() } catch (e) { if (!(e instanceof Changed)) throw e }
  return giveUp()
}

export function planUndo(home: string): Plan {
  const todo = () => [...readJournal(home).notes].reverse()
  const label = (n: Note): Change => n.kind === 'skill' ? { what: 'skill', file: n.dir, action: 'remove' } : n.kind === 'reminder' ? { what: 'reminder', file: n.file, action: 'remove' }
    : { what: `${AGENTS.find((a) => a.id === n.agent)?.name ?? n.agent}: MCP`, file: n.file, action: n.previous === null ? 'remove' : 'update' }
  return {
    changes: todo().map(label),
    apply: () => withLock(lockFile(home), () => {
      const journal = readJournal(home), out = todo().map((n): Change => {
        try {
          const detail = n.kind === 'skill' ? undoSkill(n) : untilStill(() => undoFile(n), () => { throw new Error('the file keeps changing; try again when the agent is closed') })
          journal.notes = journal.notes.filter((x) => JSON.stringify(x) !== JSON.stringify(n))
          replaceFile(journalFile(home), `${JSON.stringify(journal, null, 2)}\n`)
          return { ...label(n), ...(detail ? { detail } : {}) }
        } catch (e) { return { ...label(n), action: 'failed', detail: (e as Error).message } }
      })
      // The copies hold the user's settings; once everything is back they are not needed.
      if (journal.notes.length === 0) rmSync(stateDir(home), { recursive: true, force: true })
      return out
    }),
  }
}

function undoFile(n: SettingsNote | ReminderNote): string | undefined {
  const now = read(n.file)
  if (!now) return 'the file is gone already'
  // Setup died after its note and before the change: there is nothing to take back.
  if (!n.created && sha(now) === n.before) return
  if (sha(now) === n.after) {
    if (n.created) { rmSync(n.file); return }
    const old = n.backup ? read(n.backup) : null
    if (old && sha(old) === n.before) { replaceFile(n.file, old, now); return }
  }
  // Somebody wrote to the file since: only our part goes.
  let text = now.toString('utf8')
  if (n.kind === 'reminder') {
    const at = text.indexOf(n.block)
    if (at >= 0) text = text.slice(0, at) + text.slice(at + n.block.length)
    else {
      const from = text.indexOf(MARK[0]), to = text.indexOf(MARK[1])
      if (from < 0 || to < from) return 'the reminder is gone already'
      text = text.slice(0, from) + text.slice(to + MARK[1].length).replace(/^\r?\n/, '')
    }
    if (n.created && text.trim() === '') { rmSync(n.file); return }
  } else if (n.format === 'toml') {
    const name = n.path.join('.')
    if (!findTable(text, name)) return 'the entry is gone already'
    text = n.previous !== null ? text.replace(findTable(text, name)!.text, () => n.previous!) : removeTable(text, name)
    if (n.created && text.trim() === '') { rmSync(n.file); return }
  } else {
    if (getRaw(text, n.path) === null) return 'the entry is gone already'
    text = n.previous !== null ? setRaw(text, n.path, n.previous) : removeAt(text, n.path)
    for (const parent of [...n.madeParents].reverse()) if (keysAt(text, parent)?.length === 0) text = removeAt(text, parent)
    if (n.created && keysAt(text, [])?.length === 0) { rmSync(n.file); return }
  }
  replaceFile(n.file, text, now)
}

function undoSkill(n: SkillNote): string | undefined {
  const kept: string[] = []
  for (const [f, hash] of Object.entries(n.files)) {
    const now = read(join(n.dir, f))
    if (!now) continue
    if (sha(now) === hash || sha(now) === n.was?.[f]) rmSync(join(n.dir, f)); else kept.push(f)
  }
  for (const [f, hash] of Object.entries(n.was ?? {})) if (!(f in n.files)) { const now = read(join(n.dir, f)); if (now && sha(now) === hash) rmSync(join(n.dir, f)) }
  if (n.backup && existsSync(n.backup)) for (const f of filesIn(n.backup)) if (!kept.includes(f)) replaceFile(join(n.dir, f), readFileSync(join(n.backup, f)))
  for (const f of Object.keys(n.files)) for (let d = dirname(join(n.dir, f)); d.startsWith(n.dir) && d !== n.dir; d = dirname(d)) removeEmpty(d)
  for (const d of n.madeDirs) removeEmpty(d)
  return kept.length ? `changed by somebody and kept: ${kept.join(', ')}` : undefined
}
function removeEmpty(dir: string): void { try { rmdirSync(dir) } catch { /* not empty, or gone */ } }

/** The project files that get the reminder: the instruction files that exist, else the one of the first agent. */
export function reminderFiles(root: string, agents: Agent[]): string[] {
  const there = [...new Set(AGENTS.map((a) => a.memory))].map((f) => join(root, f)).filter((f) => existsSync(f))
  // CLAUDE.md is often a link to AGENTS.md; one text is enough.
  const seen = new Set<string>()
  const files = there.filter((f) => { const real = realpathSync(f); return !seen.has(real) && seen.add(real) })
  return files.length > 0 ? files : [join(root, agents[0]?.memory ?? 'AGENTS.md')]
}

/** How an agent starts this very installation: by name when the name leads here, else by full path. */
export function launcher(script: string, env: NodeJS.ProcessEnv, version: string): Command {
  if (/[\\/]_npx[\\/]/.test(script)) {
    const args = ['-y', `${product.name.toLowerCase()}@${version}`, 'mcp']
    // On Windows npx is a .cmd file, which programs cannot start directly.
    return process.platform === 'win32' ? { command: 'cmd', args: ['/c', 'npx', ...args] } : { command: 'npx', args }
  }
  const named = process.platform === 'win32' ? null : onPath(NAME, env)
  if (named && realpathSync(named) === realpathSync(script)) return { command: NAME, args: ['mcp'] }
  return { command: process.execPath, args: [resolve(script), 'mcp'] }
}
