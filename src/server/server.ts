/**
 * The local page. Listens on 127.0.0.1 with a random port and token. It reads, and writes one thing: what the user
 * decided about a row of the summary. The addresses are described in ui/server-contract.md.
 */
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { closeSync, existsSync, fstatSync, openSync, readFileSync, readSync, realpathSync, statSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { extname, join, sep } from 'node:path'
import type { Project } from '../cli/project.ts'
import { EXIT, Stop } from '../cli/project.ts'
import type { Lang } from '../cli/text.ts'
import type { EnginePart } from '../cli/tools.ts'
import { uiRoot } from '../report/html.ts'
import { tally, type Tally } from '../report/judge.ts'
import { loadRun, type FullRun } from '../report/run.ts'
import { DECISIONS } from '../report/work.ts'
import { decide, withWork, workBrief } from '../report/workStore.ts'
import { holdsIds, loadHolds, type HoldsRecord } from '../holds/store.ts'
import { Busy } from '../cli/lock.ts'
import type { Decision } from '../contract.ts'

export type LocalServer = { port: number; token: string; url(runId?: string): string; close(): Promise<void>; closed: Promise<void> }
export type ServerOptions = { project: Project; engine: EnginePart; lang: Lang; /** The chosen language, which may be one the tool itself has no words for. */ language?: string; ui?: string; /** Ends by itself after this long without a request. */ idleMs?: number; pollMs?: number }

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' }
const SAFE = {
  'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'cross-origin-resource-policy': 'same-origin', 'cache-control': 'no-store',
}

export async function startServer(o: ServerOptions): Promise<LocalServer> {
  const ui = o.ui ?? uiRoot
  if (!existsSync(join(ui, 'index.html'))) throw new Stop(`${ui} is missing: the interface is not built. In a checkout run: npm run build:ui`, EXIT.missing)
  const token = randomBytes(32).toString('base64url'), want = Buffer.from(`Bearer ${token}`)
  const mayRead = (q: IncomingMessage) => { const got = Buffer.from(q.headers.authorization ?? ''); return got.length === want.length && timingSafeEqual(got, want) }
  let port = 0, streams = 0, lastUse = Date.now(), language = o.language ?? o.lang
  // A window that was started and has not called yet. What it should show is told to it when it does.
  let expected = 0, waiting: string | null = null
  const onItsWay = () => Date.now() - expected < 10_000
  const pages = new Set<ServerResponse>()

  const server = createServer((q, s) => {
    lastUse = Date.now()
    handle(q, s).catch((error: unknown) => {
      if (s.headersSent) return void s.destroy()
      send(s, error instanceof Stop ? 404 : 500, { error: error instanceof Error ? error.message : 'error' })
    })
  })

  async function handle(q: IncomingMessage, s: ServerResponse): Promise<void> {
    // A foreign Host means a name on the web was pointed at this computer.
    const hosts = [`127.0.0.1:${port}`, `localhost:${port}`]
    if (!hosts.includes(q.headers.host ?? '')) return send(s, 403, { error: 'wrong host' })
    const { origin } = q.headers
    if (origin !== undefined && !hosts.some((h) => origin === `http://${h}`)) return send(s, 403, { error: 'wrong origin' })
    let path: string
    try { path = decodeURIComponent(new URL(q.url ?? '/', 'http://x').pathname) } catch { return send(s, 400, { error: 'bad address' }) }
    const about = q.method === 'POST' ? /^\/api\/runs\/([^/]+)\/decisions$/.exec(path) : null
    if (about) return decided(about[1]!, q, s)
    if (q.method !== 'GET' && q.method !== 'HEAD') return send(s, 405, { error: 'read only' })
    if (!path.startsWith('/api')) return file(path === '/' ? '/index.html' : path, s)
    if (!mayRead(q)) return send(s, 401, { error: 'token missing or wrong' })
    if (path === '/api/settings') return send(s, 200, { language })
    if (path === '/api/page') return page(q, s)
    if (path === '/api/expect') { expected = Date.now(); return send(s, 200, {}) }
    // The window never called: nothing is on its way any more, and nothing waits for it.
    if (path === '/api/expect/none') { expected = 0; waiting = null; return send(s, 200, {}) }
    if (path === '/api/pages') return send(s, 200, { pages: pages.size })
    const show = /^\/api\/show\/([^/]*)$/.exec(path)
    if (show) {
      if (show[1] && !runsOf(o.project).includes(show[1]) && !holdsIds(o.project.dir).includes(show[1])) return send(s, 404, { error: 'not found' })
      language = new URL(q.url!, 'http://x').searchParams.get('language') || language
      const message = `event: show\ndata: ${JSON.stringify({ runId: show[1] || null, language })}\n\n`
      for (const one of pages) one.write(message)
      if (!pages.size && onItsWay()) waiting = message
      return send(s, 200, { windows: pages.size || (streams > 0 || onItsWay() ? 1 : 0) })
    }
    if (path === '/api/runs') return send(s, 200, { runs: await summaries(o) })
    const m = /^\/api\/runs\/([^/]+)(\/events)?$/.exec(path), held = m && !m[2] ? loadHolds(o.project.dir, m[1]!) : null
    if (held) return send(s, 200, { state: 'finished', held })
    // Compared with the folder names, never joined as it comes.
    if (!m || !runsOf(o.project).includes(m[1]!)) return send(s, 404, { error: 'not found' })
    if (m[2]) return follow(m[1]!, q, s)
    const run = await withWork(o.project, o.engine, await loadRun(o.project, o.engine, m[1]!, o.lang), o.lang)
    return send(s, 200, run.state === 'finished' ? { state: 'finished', result: run.result }
      : { state: run.state, runId: run.runId, startedAt: run.startedAt, ...(run.result.draft ? { draft: true } : {}), map: run.result.map.steps.length > 0 ? run.result.map : null })
  }

  /** The only address that writes: one decision about one row that is there, into one file. */
  async function decided(id: string, q: IncomingMessage, s: ServerResponse): Promise<void> {
    if (!mayRead(q)) return send(s, 401, { error: 'token missing or wrong' })
    // A page of another origin cannot send this type without asking first, and that question gets no.
    if ((q.headers['content-type'] ?? '').split(';')[0]!.trim().toLowerCase() !== 'application/json') return send(s, 415, { error: 'JSON only' })
    if (!runsOf(o.project).includes(id)) return send(s, 404, { error: 'not found' })
    // Node reads no more than the length that was announced.
    const size = Number(q.headers['content-length'] ?? NaN)
    if (!(size <= 2048)) return send(s, 413, { error: 'too long' })
    const parts: Buffer[] = []
    for await (const part of q) parts.push(part as Buffer)
    let ask: { work?: unknown; row?: unknown; decision?: unknown } | null
    try { ask = JSON.parse(Buffer.concat(parts).toString('utf8')) } catch { ask = null }
    const { work, row, decision } = ask && typeof ask === 'object' ? ask : {}
    if (typeof work !== 'string' || typeof row !== 'string' || !(decision === null || DECISIONS.includes(decision as Decision)) || Object.keys(ask!).length !== 3) return send(s, 400, { error: 'expected {"work","row","decision"}' })
    try {
      const done = decide(o.project, id, { work, row, decision: decision as Decision | null })
      if (done === 'missing') return send(s, 404, { error: 'this run has no summary' })
      return done === 'stale' ? send(s, 409, { error: 'the summary is another one now' }) : send(s, 200, done)
    } catch (e) { if (e instanceof Busy) return send(s, 503, { error: 'busy' }); throw e }
  }

  /** Every open page holds this line. It tells how many there are, and leads them to a run when `open` is called again. */
  function page(q: IncomingMessage, s: ServerResponse): void {
    s.writeHead(200, { ...SAFE, 'content-type': 'text/event-stream; charset=utf-8' })
    s.write(': open\n\n')
    pages.add(s)
    if (waiting && onItsWay()) s.write(waiting)
    expected = 0; waiting = null
    const beat = setInterval(() => { s.write(': still open\n\n') }, 15_000)
    q.on('close', () => { clearInterval(beat); pages.delete(s); lastUse = Date.now() })
  }

  function file(path: string, s: ServerResponse): void {
    const root = realpathSync(ui), full = join(root, path)
    if (!full.startsWith(root + sep) || !existsSync(full) || !realpathSync(full).startsWith(root + sep) || !statSync(full).isFile()) return send(s, 404, { error: 'not found' })
    s.writeHead(200, { ...SAFE, 'content-type': TYPES[extname(full)] ?? 'application/octet-stream' })
    s.end(readFileSync(full))
  }

  /** Every line of events.ndjson as one message, then new lines as they are written. */
  async function follow(id: string, q: IncomingMessage, s: ServerResponse): Promise<void> {
    const dir = o.project.runDir(id), after = Number(q.headers['last-event-id'] ?? -1)
    s.writeHead(200, { ...SAFE, 'content-type': 'text/event-stream; charset=utf-8' })
    streams++
    s.on('close', () => { streams--; lastUse = Date.now() })
    let offset = 0, rest = Buffer.alloc(0), line = 0
    const pump = () => {
      const fd = openSync(join(dir, 'events.ndjson'), 'r')
      try {
        const size = fstatSync(fd).size
        if (size <= offset) return
        const chunk = Buffer.alloc(size - offset)
        offset += readSync(fd, chunk, 0, chunk.length, offset)
        rest = Buffer.concat([rest, chunk])
      } finally { closeSync(fd) }
      for (let cut = rest.indexOf(10); cut >= 0; cut = rest.indexOf(10)) {
        const text = rest.subarray(0, cut).toString('utf8').trim()
        rest = rest.subarray(cut + 1)
        const nr = line++
        if (text && nr > after) s.write(`id: ${nr}\ndata: ${text}\n\n`)
      }
    }
    while (!s.destroyed) {
      // The state is asked first, so that lines written just before the end are still sent.
      const { state } = await o.engine.readRun(dir)
      pump()
      if (state !== 'running') { s.end('event: end\ndata: {}\n\n'); return }
      await new Promise((done) => setTimeout(done, o.pollMs ?? 150))
    }
  }

  await new Promise<void>((done, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', done) })
  port = (server.address() as AddressInfo).port
  const closed = new Promise<void>((done) => server.once('close', done))
  const close = async () => { clearInterval(watch); server.close(); server.closeAllConnections(); await closed }
  const idle = o.idleMs ?? 0
  const watch = setInterval(() => { if (idle > 0 && streams === 0 && pages.size === 0 && Date.now() - lastUse > idle) void close() }, Math.max(20, Math.min(idle || 60_000, 30_000) / 4))
  watch.unref()
  return { port, token, close, closed, url: (runId) => `http://127.0.0.1:${port}/?token=${token}${runId ? `#/run/${encodeURIComponent(runId)}` : ''}` }
}

function send(s: ServerResponse, code: number, body: unknown): void {
  s.writeHead(code, { ...SAFE, 'content-type': 'application/json; charset=utf-8' })
  s.end(JSON.stringify(body))
}

const runsOf = (p: Project) => p.runs().filter((id) => existsSync(join(p.runDir(id), 'events.ndjson')))

async function summaries(o: ServerOptions) {
  const out = []
  for (const id of runsOf(o.project)) {
    // One damaged run must not hide the others.
    try { const work = workBrief(o.project, id); out.push({ ...summary(await loadRun(o.project, o.engine, id, o.lang)), ...(work ? { work } : {}) }) } catch { out.push(damaged(id)) }
  }
  for (const id of holdsIds(o.project.dir)) { const h = loadHolds(o.project.dir, id); if (h) out.push(heldSummary(h)) }
  return out.sort((a, b) => b.startedAt.localeCompare(a.startedAt))
}
/** A run that is not finished has no verdict, only the bugs it has seen in the code as it is. */
const unfinished = (seen: number): Tally => ({ before: null, after: null, findings: seen ? { possible: seen } : {}, fixed: 0, codeChanged: false })
function summary(run: FullRun) {
  const r = run.result, done = run.state === 'finished'
  return {
    runId: run.runId, title: r.map.title, ...(r.draft ? { draft: true } : {}), startedAt: run.startedAt, finishedAt: done ? r.finishedAt : null, state: run.state,
    ...(done ? tally(r) : unfinished(run.found.length)), binding: done ? r.binding : null, states: done ? r.explorations.reduce((n, e) => n + e.states, 0) : null,
  }
}
const heldSummary = (h: HoldsRecord) => ({ runId: h.runId, title: h.settings.mustNotHappen, startedAt: h.startedAt, finishedAt: h.finishedAt, state: 'finished' as const, ...unfinished(0), binding: null, states: null, held: h.result.verdict })
const damaged = (runId: string) => ({ runId, title: runId, startedAt: '', finishedAt: null, state: 'interrupted' as const, ...unfinished(0), binding: null, states: null })
