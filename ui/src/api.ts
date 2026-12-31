import type { MapDoc, Result, RunDetail, RunEvent, RunSummary, Verdict } from './types.ts'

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

export const listRuns = async (): Promise<RunSummary[]> => (await json<{ runs: (RunSummary & { verdict?: Verdict | null; confirmed?: number; possible?: number })[] }>('/api/runs')).runs
  // A server from before this shape: its counts are kept, and nothing is claimed as fixed.
  .map((r) => r.findings ? r : { ...r, before: r.verdict ?? null, after: null, findings: { confirmed: r.confirmed ?? 0, possible: r.possible ?? 0 }, fixed: 0, codeChanged: true })
export const getRun = async (id: string): Promise<RunDetail> => {
  if (embedded) return { state: 'finished', result: embedded }
  const d = await json<RunDetail>(`/api/runs/${encodeURIComponent(id)}`)
  if (d.state === 'finished' && (d.result?.schema !== 1 || !Array.isArray(d.result.explorations))) throw new ApiError('bad-data')
  return d
}

/** Follows a run. Uses fetch instead of EventSource so the token stays out of the address. Reconnects from the last event. */
export function follow(id: string, on: { event: (e: RunEvent) => void; link: (up: boolean) => void; end: () => void }): () => void {
  const stop = new AbortController()
  let lastId = ''
  void (async () => {
    while (!stop.signal.aborted) {
      try {
        const r = await get(`/api/runs/${encodeURIComponent(id)}/events`, { signal: stop.signal, headers: { accept: 'text/event-stream', ...(lastId ? { 'last-event-id': lastId } : {}) } })
        on.link(true)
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
            if (name === 'end') { stop.abort(); on.end(); return }
            if (data) on.event(JSON.parse(data) as RunEvent)
          }
        }
      } catch { if (stop.signal.aborted) return }
      on.link(false)
      await new Promise((r) => setTimeout(r, 1500))
    }
  })()
  return () => stop.abort()
}
export type { MapDoc }
