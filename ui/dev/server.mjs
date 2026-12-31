/** Development server for the interface. Serves dist/ui, the fixtures and any examples/*\/result.json. Not shipped. */
import { createServer } from 'node:http'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { extname, join, normalize } from 'node:path'
import { tally } from '../src/judge.ts'

const here = import.meta.dirname, dist = join(here, '../../dist/ui'), examples = join(here, '../../examples'), port = Number(process.env.PORT ?? 4177)
const read = (p) => JSON.parse(readFileSync(p, 'utf8'))
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' }
const scan = (dir, depth = 3) => !existsSync(dir) || depth < 0 ? [] : readdirSync(dir).flatMap((f) => {
  const p = join(dir, f)
  return f === 'node_modules' ? [] : statSync(p).isDirectory() ? scan(p, depth - 1) : /^result.*\.json$/.test(f) ? [p] : []
})
function results() {
  const fx = join(here, '.fixtures')
  const files = [...(existsSync(fx) ? readdirSync(fx).filter((f) => !f.startsWith('live')).map((f) => join(fx, f)) : []), ...scan(examples)]
  const out = new Map()
  for (const f of files) try { const r = read(f); out.set(r.runId, r) } catch (e) { console.error(f, e.message) }
  if (ended) out.set('upload-live-8', read(join(fx, 'live-done.json')))
  return out
}
let ended = false
const live = existsSync(join(here, '.fixtures/live.json')) ? read(join(here, '.fixtures/live.json')) : null
const LIVE = { 'upload-live-8': 'running', 'upload-interrupted-9': 'interrupted' }
/** The recorded search took about a second. It is played back over roughly 25 seconds so the live view can be looked at. */
const GAP = Number(process.env.GAP ?? 110)
const summary = (r) => ({
  runId: r.runId, title: r.map.title, startedAt: r.startedAt, finishedAt: r.finishedAt, state: 'finished', binding: r.binding, ...tally(r),
  states: r.explorations.reduce((a, e) => a + e.states, 0),
})
const pages = new Set()
createServer((q, s) => {
  const url = new URL(q.url, 'http://x'), send = (c, b) => { s.writeHead(c, { 'content-type': 'application/json', 'cache-control': 'no-store' }); s.end(JSON.stringify(b)) }
  if (url.pathname === '/api/settings') return send(200, { language: process.env.UI_LANGUAGE ?? 'en' })
  if (url.pathname === '/api/page') { s.writeHead(200, { 'content-type': 'text/event-stream' }); s.write(': open\n\n'); pages.add(s); q.on('close', () => pages.delete(s)); return }
  if (url.pathname.startsWith('/api/show/')) { for (const p of pages) p.write(`event: show\ndata: ${JSON.stringify({ runId: decodeURIComponent(url.pathname.slice(10)) || null, language: url.searchParams.get('language') ?? process.env.UI_LANGUAGE ?? 'en' })}\n\n`); return send(200, { windows: pages.size }) }
  const m = /^\/api\/runs(?:\/([^/]+))?(\/events)?$/.exec(url.pathname), id = m?.[1] && decodeURIComponent(m[1])
  if (m && !id) {
    if (process.env.EMPTY) return send(200, { runs: [] })
    const alive = live ? Object.entries(LIVE).map(([runId, state]) => ({ runId, title: live.map.title, startedAt: '2026-12-31T09:00:00.000Z', finishedAt: null, state, before: null, after: null, binding: null, findings: {}, fixed: 0, codeChanged: false, states: null })) : []
    return send(200, { runs: [...alive, ...results().values().map((r) => r.runId ? summary(r) : r)].sort((a, b) => b.startedAt.localeCompare(a.startedAt)) })
  }
  if (m && LIVE[id] && live) {
    if (!m[2]) return send(200, { state: LIVE[id], runId: id, startedAt: '2026-12-31T09:00:00.000Z', map: live.map })
    s.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' })
    const cut = LIVE[id] === 'interrupted' ? Math.floor(live.events.length * 0.45) : live.events.length
    let i = q.headers['last-event-id'] ? Number(q.headers['last-event-id']) + 1 : 0
    const tick = () => {
      if (s.destroyed) return
      if (i >= cut) { if (LIVE[id] === 'running') { ended = true; delete LIVE[id] } s.end('event: end\ndata: {}\n\n'); return }
      s.write(`id: ${i}\ndata: ${JSON.stringify(live.events[i++])}\n\n`); setTimeout(tick, LIVE[id] === 'interrupted' ? 0 : GAP)
    }
    return tick()
  }
  if (m) { const r = results().get(id); return r && !m[2] ? send(200, { state: 'finished', result: r }) : send(404, { error: 'not found' }) }
  if (url.pathname.startsWith('/export/')) { // what the command line tool does for a single file export
    const r = results().get(decodeURIComponent(url.pathname.slice(8))); if (!r) return send(404, {})
    s.writeHead(200, { 'content-type': TYPES['.html'] })
    return s.end(readFileSync(join(dist, 'report.html'), 'utf8').replace('id="embedded-result">null<', () => `id="embedded-result">${JSON.stringify(r).replace(/</g, '\\u003c')}<`))
  }
  const file = join(dist, normalize(url.pathname === '/' ? '/index.html' : url.pathname))
  if (!file.startsWith(dist) || !existsSync(file) || statSync(file).isDirectory()) return send(404, {})
  s.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }); s.end(readFileSync(file))
}).listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}`))
