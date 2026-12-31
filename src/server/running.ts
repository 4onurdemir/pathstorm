/** One server per project: a second `open` finds the first one through a file only this user can read. */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { cacheRoot } from '../engine/cache.ts'
import type { LocalServer } from './server.ts'

type Note = { root: string; port: number; token: string }
const fileFor = (root: string) => join(cacheRoot(), 'servers', `${createHash('sha256').update(root).digest('hex').slice(0, 16)}.json`)

/** Returns what takes the note away again, unless a newer server has written its own. */
export function rememberServer(root: string, server: Pick<LocalServer, 'port' | 'token'>): () => void {
  const file = fileFor(root), half = `${file}.${process.pid}`
  mkdirSync(join(cacheRoot(), 'servers'), { recursive: true, mode: 0o700 })
  writeFileSync(half, JSON.stringify({ root, port: server.port, token: server.token } satisfies Note), { mode: 0o600 })
  renameSync(half, file)
  return () => { if (read(root)?.token === server.token) rmSync(file, { force: true }) }
}
function read(root: string): Note | null {
  const file = fileFor(root)
  try { return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) as Note : null } catch { return null }
}

/** Tells the server that a window was just started, so that a second `open` right after it does not start another one. */
export async function expectWindow(url: string): Promise<void> {
  const at = new URL(url)
  await fetch(`${at.origin}/api/expect`, { headers: { authorization: `Bearer ${at.searchParams.get('token')}` }, signal: AbortSignal.timeout(2000) }).catch(() => {})
}

/** The server that answers for this project, with the number of pages that are open. Open pages are led to the run. */
export async function runningServer(root: string, runId: string | undefined, language: string): Promise<{ url: string; windows: number } | null> {
  const note = read(root)
  if (note?.root !== root) return null
  try {
    // The token proves that it is ours: a port can belong to anybody by now.
    const answer = await fetch(`http://127.0.0.1:${note.port}/api/show/${runId ? encodeURIComponent(runId) : ''}?language=${encodeURIComponent(language)}`, { headers: { authorization: `Bearer ${note.token}` }, signal: AbortSignal.timeout(2000) })
    if (!answer.ok) return null
    const { windows } = await answer.json() as { windows: number }
    return { windows, url: `http://127.0.0.1:${note.port}/?token=${note.token}${runId ? `#/run/${encodeURIComponent(runId)}` : ''}` }
  } catch { return null }
}
