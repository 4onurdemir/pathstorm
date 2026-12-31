import type { Decision, MapDoc, Result, RunDetail, RunEvent, RunSummary, Settings, Verdict } from './types.ts'

export class ApiError extends Error { constructor(readonly kind: 'offline' | 'denied' | 'missing' | 'bad-data', message = kind as string) { super(message) } }

/** Single file export: the result sits in the page and nothing is fetched. */
export const embedded: Result | null = (() => {
  const text = document.getElementById('embedded-result')?.textContent?.trim()
  if (!text || text === 'null') return null
  try { return JSON.parse(text) as Result } catch { return null }
})()

const token = (() => {
  const url = new URL(location.href), fresh = url.searchParams.get('token')
  try {
    if (fresh) { sessionStorage.setItem('token', fresh); url.searchParams.delete('token'); history.replaceState(null, '', url) }
    return fresh ?? sessionStorage.getItem('token')
  } catch { return fresh }
})()

async function get(path: string, init: RequestInit = {}) {
  let r: Response
  try { r = await fetch(path, { ...init, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...init.headers } }) } catch (e) {
    if (init.signal?.aborted) throw e
    throw new ApiError('offline')
  }
  if (r.status === 401 || r.status === 403) throw new ApiError('denied')
  if (r.status === 404) throw new ApiError('missing')
  if (!r.ok) throw new ApiError('offline', `HTTP ${r.status}`)
  return r
}
async function json<T>(path: string): Promise<T> {
  const r = await get(path)
  try { return (await r.json()) as T } catch { throw new ApiError('bad-data') }
}

/** The language belongs to the installation, not to this page. Null when the server does not know the address yet. */
export const getSettings = async (): Promise<Settings | null> => {
  if (embedded) return { language: embedded.map.language }
  try { return await json<Settings>('/api/settings') } catch { return null }
}
export const listRuns = async (): Promise<RunSummary[]> => (await json<{ runs: (RunSummary & { verdict?: Verdict | null; confirmed?: number; possible?: number })[] }>('/api/runs')).runs
  // A server from before this shape: its counts are kept, and nothing is claimed as fixed.
  .map((r) => r.findings ? r : { ...r, before: r.verdict ?? null, after: null, findings: { confirmed: r.confirmed ?? 0, possible: r.possible ?? 0 }, fixed: 0, codeChanged: true })
export const getRun = async (id: string): Promise<RunDetail> => {
  if (embedded) {
    const result = id === embedded.runId ? embedded : embedded.others?.[id]
    if (!result) throw new ApiError('missing')
    return { state: 'finished', result }
  }
  const d = await json<RunDetail>(`/api/runs/${encodeURIComponent(id)}`)
  if (d.held) { if (d.held.schema !== 1 || !d.held.result?.breaking) throw new ApiError('bad-data'); return d }
  if (d.state === 'finished' && (d.result?.schema !== 1 || !Array.isArray(d.result.explorations))) throw new ApiError('bad-data')
  return d
}

/** The summary was replaced while this page showed the old one. */
export class Replaced extends Error {}
/** The only thing this page writes. Returns every decision of the summary as it is stored now. */
export async function sendDecision(run: string, work: string, row: string, decision: Decision | null): Promise<Record<string, Decision>> {
  const r = await fetch(`/api/runs/${encodeURIComponent(run)}/decisions`, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ work, row, decision }) })
  if (r.status === 409) throw new Replaced()
  if (!r.ok) throw new ApiError(r.status === 401 || r.status === 403 ? 'denied' : 'offline', `HTTP ${r.status}`)
  return ((await r.json()) as { decisions: Record<string, Decision> }).decisions
}

/**
 * Reads an event stream and stays with it. Uses fetch instead of EventSource so the token stays out of the address.
 * Reconnects from the last event. `take` returns false when nothing more is to come.
 */
function listen(path: string, take: (name: string, data: string) => boolean, link: (up: boolean) => void): () => void {
  const stop = new AbortController()
  let lastId = ''
  void (async () => {
    while (!stop.signal.aborted) {
      try {
        const r = await get(path, { signal: stop.signal, headers: { accept: 'text/event-stream', ...(lastId ? { 'last-event-id': lastId } : {}) } })
        link(true)
        const reader = r.body!.pipeThrough(new TextDecoderStream()).getReader()
        let buf = ''
        for (;;) {
          const { done, value } = await reader.read(); if (done) break
          buf += value
          let cut: number
          while ((cut = buf.indexOf('\n\n')) >= 0) {
            const block = buf.slice(0, cut); buf = buf.slice(cut + 2)
            let data = '', name = ''
            for (const line of block.split('\n')) {
              if (line.startsWith('id:')) lastId = line.slice(3).trim()
              else if (line.startsWith('event:')) name = line.slice(6).trim()
              else if (line.startsWith('data:')) data += line.slice(5).trim()
            }
            if ((name || data) && !take(name, data)) { stop.abort(); return }
          }
        }
      } catch (e) { if (stop.signal.aborted || (e instanceof ApiError && e.kind === 'missing')) return }
      link(false)
      await new Promise((r) => setTimeout(r, 1500))
    }
  })()
  return () => stop.abort()
}

export const follow = (id: string, on: { event: (e: RunEvent) => void; link: (up: boolean) => void; end: () => void }) =>
  listen(`/api/runs/${encodeURIComponent(id)}/events`, (name, data) => {
    if (name === 'end') { on.end(); return false }
    if (data) on.event(JSON.parse(data) as RunEvent)
    return true
  }, on.link)

/** Every open page holds this line, so that `open` finds the window that is already there and sends it to the right run. */
export const heldOpen = (show: (to: { runId: string | null; language?: string }) => void) => embedded ? () => {} :
  listen('/api/page', (name, data) => { if (name === 'show' && data) show(JSON.parse(data) as { runId: string | null; language?: string }); return true }, () => {})
export type { MapDoc }
