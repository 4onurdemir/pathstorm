/** Talks to one project-side driver process over stdin/stdout, one JSON object per line. */
import { spawn, type ChildProcess } from 'node:child_process'
import { createInterface } from 'node:readline'
import { exitOnSignals } from './onExit.ts'
import { CannotCompare, type DriverCommand, type State } from './types.ts'

type Reply = { id: number; ok?: boolean; accepted?: boolean; state?: State; error?: string; steps?: string[]; at?: string }
export type StepAnswer = { accepted: boolean } | { error: string }

const live = new Set<ChildProcess>()
process.on('exit', () => { for (const child of live) child.kill('SIGKILL') })

export class DriverProcess {
  private child: ChildProcess
  private nextId = 0
  private waiting = new Map<number, { resolve: (r: Reply) => void; reject: (e: Error) => void }>()
  private ended: string | null = null
  private closed: Promise<void>
  private spec: DriverCommand
  /** Everything the driver printed that is not protocol, kept for the report. */
  output = ''
  /** Called when the code reaches a marker. Answer by calling `go`. */
  onMarker: (name: string, go: () => void) => void = (_name, go) => go()

  constructor(spec: DriverCommand, env: Record<string, string> = {}) {
    this.spec = spec
    exitOnSignals()
    this.child = spawn(spec.command[0]!, spec.command.slice(1), { cwd: spec.cwd, windowsHide: true, env: { ...process.env, ...spec.env, ...env }, stdio: ['pipe', 'pipe', 'pipe'] })
    live.add(this.child)
    const note = (text: string) => { this.output = (this.output + text).slice(-8000) }
    this.child.stderr!.on('data', (d) => note(String(d)))
    this.child.stdin!.on('error', () => {})
    createInterface({ input: this.child.stdout! }).on('line', (line) => this.read(line, note))
    this.closed = new Promise((done) => {
      const end = (why: string) => {
        live.delete(this.child)
        if (this.ended !== null) return
        this.ended = why
        for (const w of this.waiting.values()) w.reject(new CannotCompare(this.explain(why)))
        this.waiting.clear()
        done()
      }
      this.child.on('error', (e) => end(`driver could not start: ${e.message}`))
      this.child.on('close', (code, signal) => end(`driver stopped (${signal ?? `exit ${code}`})`))
    })
  }

  private explain(why: string) { return this.output.trim() ? `${why}\n${this.output.trim()}` : why }

  private read(line: string, note: (t: string) => void) {
    let reply: Reply | null = null
    try { reply = JSON.parse(line) as Reply } catch { /* the project's own output */ }
    const wait = reply && typeof reply === 'object' ? this.waiting.get(reply.id) : undefined
    if (!reply || !wait) { if (line.trim()) note(line + '\n'); return }
    if (typeof reply.at === 'string') {
      const id = reply.id
      this.onMarker(reply.at, () => this.send({ id, call: 'go' }))
      return
    }
    this.waiting.delete(reply.id)
    wait.resolve(reply)
  }

  private send(message: object) { this.child.stdin!.write(JSON.stringify(message) + '\n') }

  private ask(message: object, timeoutMs: number | null): Promise<Reply> {
    if (this.ended !== null) return Promise.reject(new CannotCompare(this.explain(this.ended)))
    const id = ++this.nextId
    return new Promise((resolve, reject) => {
      const timer = timeoutMs === null ? undefined : setTimeout(() => {
        this.waiting.delete(id)
        reject(new CannotCompare(this.explain(`driver gave no answer in ${timeoutMs} ms to ${JSON.stringify(message)}`)))
      }, timeoutMs)
      this.waiting.set(id, {
        resolve: (r) => { clearTimeout(timer); resolve(r) },
        reject: (e) => { clearTimeout(timer); reject(e) },
      })
      this.send({ id, ...message })
    })
  }

  private get timeout() { return this.spec.timeoutMs ?? 10_000 }

  private async must(message: object): Promise<Reply> {
    const reply = await this.ask(message, this.timeout)
    if (typeof reply.error === 'string') throw new CannotCompare(this.explain(`driver failed in ${JSON.stringify(message)}: ${reply.error}`))
    return reply
  }

  /** `sql` is a harmless statement the driver must run through the code's own connection. */
  async hello(sql: string): Promise<string[]> {
    const reply = await this.must({ call: 'hello', sql })
    if (!Array.isArray(reply.steps)) throw new CannotCompare('driver answered hello without its step list')
    return reply.steps
  }

  async reset(): Promise<void> { await this.must({ call: 'reset' }) }

  async observe(): Promise<State> {
    const { state } = await this.must({ call: 'observe' })
    if (typeof state !== 'object' || state === null || Array.isArray(state)) throw new CannotCompare('observe must return an object')
    return state
  }

  /** No timeout when `timeoutMs` is null: the caller decides how long is too long. */
  async step(step: string, timeoutMs: number | null = this.timeout): Promise<StepAnswer> {
    const reply = await this.ask({ call: 'step', step }, timeoutMs)
    if (typeof reply.error === 'string') return { error: reply.error }
    if (typeof reply.accepted !== 'boolean') throw new CannotCompare(`step "${step}" must answer true or false`)
    return { accepted: reply.accepted }
  }

  async close(): Promise<void> {
    if (this.ended !== null) return
    this.child.stdin!.end()
    const timer = setTimeout(() => this.child.kill('SIGKILL'), 300)
    await this.closed
    clearTimeout(timer)
  }

  async kill(): Promise<void> {
    if (this.ended !== null) return
    this.child.kill('SIGKILL')
    await this.closed
  }
}
