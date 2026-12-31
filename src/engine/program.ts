/** Runs a compiled map once and collects what it says. The protocol is described in engine/kit/engine.blood. */
import { execFile, spawn } from 'node:child_process'
import { totalmem } from 'node:os'
import type { MapDoc, SampleNode, StateView } from '../contract.ts'
import { hasRoom } from '../room.ts'

export type RawPath = { /** Which start state, counted without doubles. */ root: number; start: StateView; path: { step: string; state: StateView }[] }
export type Declared = {
  steps: string[]; rules: string[]; when: string[]; safeguards: string[]; planned: string[]; assumptions: string[]; bounds: string[]; missingBounds: string[]; hidden: string[]
}
export type ExampleRun = Omit<RawPath, 'root'> & { rule: string; kind: 'allowed' | 'forbidden'; played: number; of: number; alarm: boolean }
/** A way of another variant, walked again. `full`: the map ran out of room there, which is no refusal. */
export type ReplayRun = RawPath & { key: string; played: number; full: string | null; bad: string[]; possible: string[]; /** Its states in the sample, the start first; missing if the run did not get that far. */ nodes?: number[] }
export type Progress = { states: number; edges: number; depth: number }
export type Summary = Progress & {
  complete: boolean; bounded: boolean; mismatch: boolean; /** Fingerprint of all transitions; equal for equal maps, whatever the order. */ print: string; expanded: number; changed: number[]; when: number[]; control: boolean; open: number
  boundIds: string[]; boundHits: number[]; stuck: number; stuckAtBound: number; hopeless: number; hopelessAtBound: number
}
export type ExportedState = { id: number; depth: number; parent: number | null; step: string | null; done: boolean; /** Rules broken in this state. */ bad: string[]; /** Conditional rules whose condition holds in it. */ when: string[]; state: StateView; moves: (number | string | null)[] }

export type Request = {
  mode?: 'explore' | 'examples' | 'locate'
  /** Safeguards and assumptions switched off. */
  off?: string[]
  /** Planned safeguards switched on. */
  fixes?: string[]
  bounds?: Record<string, number>
  examples?: { rule: string; kind: 'allowed' | 'forbidden'; steps: string[] }[]
  replays?: { key: string; root: number; steps: string[] }[]
  maxStates?: number
  sample?: number
  /** Export every transition if the map has at most this many states. */
  exportUpTo?: number
}

/** How the process ended. Only `finished` can lead to a clean verdict. */
export type Ending = 'finished' | 'crash' | 'killed' | 'memory' | 'stopped'

export type ProgramRun = {
  ending: Ending
  message: string
  declared: Declared | null
  examples: ExampleRun[]
  replays: Map<string, ReplayRun>
  found: Map<string, RawPath>
  controlCaught: boolean
  progress: (Progress & { layers: [number, number][] }) | null
  summary: Summary | null
  places: Map<'stuck' | 'stuck-at-bound' | 'hopeless', RawPath>
  nodes: SampleNode[]
  states: ExportedState[]
  /** Filled in `locate` mode: the way to the step that stopped the program. */
  trail: { path: string[]; step: string | null } | null
  elapsedMs: number
}

export type RunOptions = {
  signal?: AbortSignal
  /** Resident memory after which the program is stopped. */
  memoryBytes?: number
  onProgress?: (p: Progress & { layers: { depth: number; states: number; bad: number }[] }) => void
  onFound?: (rule: string, length: number, path: string[]) => void
}

export const defaultMemoryBytes = () => Math.floor(totalmem() / 2)
/** Measured with 7 to 16 byte states: 450 to 510 bytes per state at the peak. */
export const BYTES_PER_STATE = 600

export function requestText(doc: MapDoc, q: Request): string {
  const lines = [`mode ${q.mode ?? 'explore'}`]
  for (const id of q.off ?? []) lines.push(`off ${id}`)
  for (const id of q.fixes ?? []) lines.push(`fix ${id}`)
  for (const b of doc.bounds) lines.push(`bound ${b.id} ${q.bounds?.[b.id] ?? b.value}`)
  if (q.maxStates) lines.push(`max_states ${q.maxStates}`)
  if (q.sample) lines.push(`sample ${q.sample}`)
  if (q.exportUpTo) lines.push(`export ${q.exportUpTo}`)
  for (const e of q.examples ?? []) lines.push(`${e.kind} ${e.rule} ${e.steps.join(' ')}`)
  for (const r of q.replays ?? []) if (r.steps.length > 0) lines.push(`replay ${r.key} ${r.root} ${r.steps.join(' ')}`)
  return `${lines.join('\n')}\n`
}

/** The deepest layer of a cut stage is still growing; all layers above it are complete and exact. */
const finishedLayers = (p: { layers: [number, number][]; whole: boolean }) =>
  (p.whole ? p.layers : p.layers.slice(0, -1)).map(([states, bad], depth) => ({ depth, states, bad }))

/** 0 where it cannot be measured. A closed environment may forbid `ps`, and Node then throws at once instead of calling back; that must never end a run. */
export const residentBytes = (pid: number) => new Promise<number>((done) => {
  if (process.platform === 'win32') execFile('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], { windowsHide: true }, (error, out) => done(error ? 0 : Number(out.trim().split('","').at(-1)!.replace(/\D/g, '')) * 1024))
  else execFile('ps', ['-o', 'rss=', '-p', String(pid)], (error, out) => done(error ? 0 : Number(out.trim()) * 1024))
}).catch(() => 0)

export function runProgram(program: string, doc: MapDoc, q: Request, opts: RunOptions = {}): Promise<ProgramRun> {
  return new Promise((done) => {
    const startedAt = performance.now()
    const run: ProgramRun = {
      ending: 'killed', message: '', declared: null, examples: [], replays: new Map(), found: new Map(), controlCaught: false, progress: null, summary: null,
      places: new Map(), nodes: [], states: [], trail: null, elapsedMs: 0,
    }
    const child = spawn(program, [], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {} })
    let ended = false, stop: Ending | null = null, errors = '', rest = '', closed = false
    const parents: { parent: number; step: string }[] = []
    let trying: { state: number; step: string | null } | null = null
    const halt = (why: Ending) => { stop ??= why; child.kill('SIGKILL') }

    // Each line brings its own copy of every word in it. Thousands of states say the same few words.
    const said = new Map<string, string>()
    const shared = (state: StateView): StateView => {
      for (const k in state) { const v = state[k]; if (typeof v === 'string') { const old = said.get(v); if (old === undefined) said.set(v, v); else state[k] = old } }
      return state
    }

    const take = (line: string) => {
      if (stop === 'memory') return
      const m = JSON.parse(line)
      switch (m.t) {
        case 'map': run.declared = m; break
        case 'example': run.examples.push(m); break
        case 'replay': run.replays.set(m.key, m); break
        case 'places': {
          // One number per state of all ways, in the order the ways were asked; 0 means not found.
          let at = 0
          for (const r of run.replays.values()) { const own = m.nodes.slice(at, at += r.played + 1) as number[]; if (own.every((n) => n > 0)) r.nodes = own.map((n) => n - 1) }
          break
        }
        case 'found':
          if (m.rule === null) run.controlCaught = true
          else { run.found.set(m.rule, m); opts.onFound?.(m.rule, m.length, m.path.map((p: { step: string }) => p.step)) }
          break
        case 'progress': run.progress = m; opts.onProgress?.({ ...m, layers: finishedLayers(m) }); break
        case 'place': run.places.set(m.kind, m); break
        case 'node': run.nodes.push({ id: m.id, depth: m.depth, parent: m.parent, step: m.step, bad: m.bad }); break
        case 'state':
          run.states.push({ ...m, state: shared(m.state) })
          if (run.states.length % 1000 === 0 && !hasRoom()) { run.states = []; halt('memory') }
          break
        case 'summary': run.summary = m; break
        case 'asking': trying = { state: m.state, step: null }; break
        case 'trying': trying = { state: m.state, step: m.step }; break
        case 'new': if (trying?.step) parents[m.id] = { parent: trying.state, step: trying.step }; break
        case 'end': ended = true; break
      }
    }
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (text: string) => {
      rest += text
      const lines = rest.split('\n')
      rest = lines.pop()!
      for (const line of lines) {
        try { take(line) } catch { errors += `unreadable line from the map: ${line.slice(0, 200)}\n`; halt('crash') }
      }
    })
    child.stderr.on('data', (d) => { if (errors.length < 20000) errors += d })
    child.stdin.on('error', () => {})
    child.stdin.end(requestText(doc, q))

    const limit = opts.memoryBytes ?? defaultMemoryBytes()
    const watch = setInterval(async () => { if (child.pid && !closed && await residentBytes(child.pid) > limit) halt('memory') }, 400)
    const onAbort = () => halt('stopped')
    if (opts.signal?.aborted) onAbort()
    opts.signal?.addEventListener('abort', onAbort)

    const finish = (code: number | null, signal: string | null, error?: string) => {
      if (closed) return
      closed = true
      clearInterval(watch)
      opts.signal?.removeEventListener('abort', onAbort)
      run.elapsedMs = Math.round(performance.now() - startedAt)
      if (stop) run.ending = stop
      else if (code === 0 && ended) run.ending = 'finished'
      // Windows has no signals: a process ended from outside has an ordinary exit code. A crash explains itself or has a system code.
      else if (process.platform === 'win32' && code !== null && code !== 0 && code < 0x80000000 && !errors.trim()) run.ending = 'killed'
      else if (code !== null || /^SIG(TRAP|ILL|SEGV|BUS|ABRT|FPE)$/.test(signal ?? '') || error) run.ending = 'crash'
      run.message = error ?? (errors.trim() || (signal ? `ended by ${signal}` : code !== 0 ? `exit code ${code}` : ended ? '' : 'the map ended without its last line'))
      if (trying) {
        const path: string[] = []
        for (let at = parents[trying.state]; at; at = parents[at.parent]) path.unshift(at.step)
        run.trail = { path, step: trying.step }
      }
      done(run)
    }
    child.on('error', (e) => finish(null, null, e.message))
    child.on('close', (code, signal) => finish(code, signal))
  })
}
