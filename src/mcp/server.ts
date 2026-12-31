/**
 * MCP over standard input and output: one JSON-RPC message per line, no library. The tools are the
 * commands. Answers stay short; the rest of a long one, and the end of a slow one, is read with "more".
 */
import { createInterface } from 'node:readline'
import type { Readable, Writable } from 'node:stream'
import type { Args, Ctx, Outcome } from '../cli/commands.ts'
import { EXIT, Stop } from '../cli/project.ts'
import { COMMANDS } from '../cli/registry.ts'
import { packageRoot } from '../cli/tools.ts'
import { product } from '../product.ts'
import { packageVersion } from '../setup/doctor.ts'

const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']
/** How long further findings may still join the first one. */
const NEWS_MS = 1500
type Id = string | number
type Message = { jsonrpc?: string; id?: Id; method?: string; params?: Record<string, unknown> }
type Tool = { name: string; description: string; inputSchema: object; annotations?: object }
export type McpOptions = { /** Letters in one answer. */ page?: number; /** How long a slow command may keep the caller waiting. */ waitMs?: number }

const WHERE = { type: 'string', description: 'Project folder (absolute path). Default: the folder the server was started in.' }

export function tools(): Tool[] {
  const own = Object.entries(COMMANDS).filter(([, k]) => k.mcp).map(([name, k]): Tool => {
    const properties: Record<string, object> = {}
    for (const t of k.takes) properties[t] = { type: 'string' }
    for (const [f, v] of Object.entries(k.flags)) properties[f] = { type: v.type, description: v.en }
    if (k.rest) properties[k.rest] = { type: 'array', items: { type: 'string' }, description: 'for example ["guide", "list"]' }
    if (name === 'needed') properties.answers = { type: 'object', description: 'the answers; leave out to get the questions' }
    if (name === 'report') properties.words = { type: 'object', description: COMMANDS.report!.flags.words!.en }
    if (name === 'report') properties.work = { type: 'object', description: COMMANDS.report!.flags.work!.en }
    return {
      name, description: k.en + (k.mcp!.slow ? ' May answer "still running" with a number for "more".' : ''),
      inputSchema: { type: 'object', properties: { ...properties, project: WHERE, lang: { type: 'string', enum: ['en', 'tr'] } }, required: name === 'approve' ? ['reply'] : k.takes.includes('finding') || name === 'new' || name === 'holds' ? k.takes : k.rest ? [k.rest] : [], additionalProperties: false },
      annotations: { readOnlyHint: k.mcp!.readOnly === true, destructiveHint: false, openWorldHint: false },
    }
  })
  return [...own, {
    name: 'more', description: 'Read the rest of a long answer, or wait for a command that is still running.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' }, offset: { type: 'number', description: 'where to go on; given in the earlier answer' } }, required: ['id'], additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  }]
}

type Job = { done: boolean; code: number; text: string; notes: string[]; /** Results known before the end, and how many of them the caller has seen. */ news: string[]; told: number; wake: () => void; finished: Promise<void>; stop: AbortController }

export class McpServer {
  private jobs = new Map<string, Job>()
  private count = 0
  private readonly ctx: Ctx
  private readonly page: number
  private readonly waitMs: number
  private readonly send: (m: object) => void

  constructor(ctx: Ctx, send: (m: object) => void, o: McpOptions = {}) {
    this.ctx = ctx; this.send = send; this.page = o.page ?? 6000; this.waitMs = o.waitMs ?? 40_000
  }

  async receive(line: string): Promise<void> {
    let m: Message
    try { m = JSON.parse(line) as Message } catch { return this.send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'not valid JSON' } }) }
    if (typeof m !== 'object' || m === null || typeof m.method !== 'string') { if (m && (m.id !== undefined) && !('result' in m) && !('error' in m)) this.send({ jsonrpc: '2.0', id: m.id, error: { code: -32600, message: 'not a request' } }); return }
    if (m.id === undefined) return // notifications need no answer
    try { this.send({ jsonrpc: '2.0', id: m.id, result: await this.answer(m.method, m.params ?? {}) }) } catch (e) {
      this.send({ jsonrpc: '2.0', id: m.id, error: { code: e instanceof NoMethod ? -32601 : -32602, message: (e as Error).message } })
    }
  }

  private async answer(method: string, params: Record<string, unknown>): Promise<object> {
    if (method === 'initialize') {
      const wanted = String(params.protocolVersion)
      return {
        protocolVersion: VERSIONS.includes(wanted) ? wanted : VERSIONS[0], capabilities: { tools: {} }, serverInfo: { name: product.bin, title: product.name, version: packageVersion(packageRoot) },
        instructions: `Checks whether a fix really holds, for bugs that depend on order: something happened twice, got lost or stuck, raced, or fails only sometimes. After such a fix, or when you review one, open the ${product.bin} skill before you say that it holds; it needs no map and no approval. The tool "holds" runs your test on the old and the new code. All other tools are for maps, mostly of a design without code: new, check, propose, then WAIT for the user, approve with the user's own words, explore.`,
      }
    }
    if (method === 'ping') return {}
    if (method === 'tools/list') return { tools: tools() }
    if (method !== 'tools/call') throw new NoMethod(`unknown method ${method}`)
    const name = String(params.name), args = (params.arguments ?? {}) as Args
    if (name === 'more') return this.more(String(args.id), Number(args.offset ?? 0))
    const command = COMMANDS[name]
    if (!command?.mcp) throw new Error(`unknown tool ${name}`)
    const allowed = new Set([...command.takes, ...Object.keys(command.flags), ...(command.rest ? [command.rest] : []), 'project', 'lang'])
    const strange = Object.keys(args).filter((k) => !allowed.has(k))
    if (strange.length > 0) return problem(`unknown argument: ${strange.join(', ')}`)
    const id = String(++this.count), stop = new AbortController(), notes: string[] = [], news: string[] = []
    const { project, ...rest } = args
    const ctx: Ctx = { ...this.ctx, ask: undefined, signal: stop.signal, cwd: typeof project === 'string' ? project : this.ctx.cwd, log: (l) => { notes.push(l) }, news: (l) => { notes.push(l); news.push(l); job.wake() }, announce: (l) => { notes.push(l) }, stdin: async () => { throw new Stop('there is no standard input here; pass the value itself') } }
    if (rest.foreground) return problem('"foreground" is only for the command line')
    const job: Job = { done: false, code: 0, text: '', notes, news, told: 0, wake: () => {}, stop, finished: Promise.resolve() }
    job.finished = command.run(ctx, rest).then((o: Outcome) => { job.code = o.code; job.text = o.text }, (e: unknown) => { job.code = e instanceof Stop ? e.code : EXIT.broken; job.text = (e as Error).message }).then(() => { job.done = true })
    this.jobs.set(id, job)
    // Old answers are let go, running commands never.
    for (const [key, old] of this.jobs) if (this.jobs.size > 50 && old.done) this.jobs.delete(key)
    return this.more(id, 0)
  }

  private async more(id: string, offset: number): Promise<object> {
    const job = this.jobs.get(id)
    if (!job) return problem(`there is no answer "${id}"`)
    let timer: NodeJS.Timeout | undefined
    // A first finding is worth an answer of its own. A short pause lets a quick command end, and more findings come along.
    const news = async () => { if (job.news.length === job.told) await new Promise<void>((done) => { job.wake = done }); await new Promise<void>((done) => { setTimeout(done, NEWS_MS) }) }
    await Promise.race([job.finished, new Promise((done) => { timer = setTimeout(done, this.waitMs) }), news()])
    clearTimeout(timer)
    // Clients differ in how long they wait for a tool, so a long command never holds the line.
    const fresh = job.news.slice(job.told), last = job.notes.at(-1)
    job.told = job.news.length
    if (!job.done) return { content: [{ type: 'text', text: `STILL RUNNING. ${fresh.length ? 'Found so far:' : 'There is no result yet.'}${[...fresh, ...(last && !fresh.includes(last) ? [last] : [])].map((l) => `\n${l}`).join('')}\nCall more with id "${id}".` }] }
    const whole = [...job.notes.filter((n) => !n.startsWith('  ...') && !job.news.includes(n)), job.text].filter(Boolean).join('\n'), start = Number.isInteger(offset) && offset > 0 ? offset : 0
    const part = whole.slice(start, start + this.page), end = start + part.length
    const text = `${start === 0 ? `[exit ${job.code}] ` : ''}${part}${end < whole.length ? `\n[${whole.length - end} more letters: call more with id "${id}", offset ${end}]` : ''}`
    // A bug that was found is a result, not a failed call.
    return { content: [{ type: 'text', text }], isError: job.code === EXIT.usage || job.code === EXIT.notApproved || job.code === EXIT.missing }
  }

  /** The client is gone: what still runs is stopped, and its record stays partial. */
  async close(): Promise<void> {
    const open = [...this.jobs.values()].filter((j) => !j.done)
    for (const job of open) job.stop.abort()
    await Promise.all(open.map((j) => j.finished))
  }
}
class NoMethod extends Error {}
const problem = (text: string) => ({ content: [{ type: 'text', text }], isError: true })

export async function serve(ctx: Ctx, input: Readable, output: Writable, o: McpOptions = {}): Promise<void> {
  const server = new McpServer(ctx, (m) => { output.write(`${JSON.stringify(m)}\n`) }, o), pending = new Set<Promise<void>>()
  const lines = createInterface({ input, crlfDelay: Infinity })
  lines.on('line', (line) => { if (!line.trim()) return; const p = server.receive(line).finally(() => pending.delete(p)); pending.add(p) })
  await new Promise<void>((done) => { lines.once('close', done); ctx.signal?.addEventListener('abort', () => done(), { once: true }) })
  await server.close()
  await Promise.all(pending)
}
export async function serveStdio(ctx: Ctx): Promise<Outcome> {
  await serve(ctx, process.stdin, process.stdout)
  return { code: EXIT.ok, text: '', data: {} }
}
