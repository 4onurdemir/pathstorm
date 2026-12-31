/**
 * Temporary folders in the tool's cache, and their removal after a killed process. The name says who owns
 * a folder, from the moment it exists: .install-<computer>-<process>-<random>.
 */
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { lstat, mkdir, mkdtemp, readdir, rm } from 'node:fs/promises'
import { hostname } from 'node:os'
import { join } from 'node:path'
import { cacheRoot } from './cache.ts'

/** Containers can share a cache but not their process numbers, so a number counts only on its own computer. */
const computer = createHash('sha256').update(hostname()).digest('hex').slice(0, 8)
const DAY = 24 * 60 * 60 * 1000
const OURS: Record<string, RegExp> = {
  engine: /^\.install-(?:([0-9a-f]{8})-(\d+)-)?[A-Za-z0-9]{6}$/,
  build: /^(?:m|bump)-(?:([0-9a-f]{8})-(\d+)-)?[A-Za-z0-9]{6}$/,
}

export async function tempFolder(place: 'engine' | 'build', prefix: string): Promise<string> {
  const parent = join(cacheRoot(), place)
  await mkdir(parent, { recursive: true })
  return mkdtemp(join(parent, `${prefix}${computer}-${process.pid}-`))
}

function isAlive(pid: number): boolean {
  try { process.kill(pid, 0); return true } catch (error) { return (error as NodeJS.ErrnoException).code !== 'ESRCH' }
}

/** Time of the last change in a folder or directly below it. Unpacked files keep an old mtime, ctime does not. */
async function lastChange(path: string): Promise<number> {
  const times = [(await lstat(path)).ctimeMs]
  for (const name of await readdir(path)) times.push((await lstat(join(path, name)).catch(() => null))?.ctimeMs ?? 0)
  return Math.max(...times)
}

/**
 * Removes what killed processes left. A folder goes only if its owner ran on this computer and is gone, or,
 * when that cannot be known, if nothing in it changed for a day. When in doubt it stays.
 */
export async function sweepTemp(now = Date.now()): Promise<string[]> {
  const removed: string[] = []
  for (const [place, pattern] of Object.entries(OURS)) {
    for (const name of await readdir(join(cacheRoot(), place)).catch(() => [])) {
      const match = pattern.exec(name), path = join(cacheRoot(), place, name)
      if (!match) continue
      try {
        if (!(await lstat(path)).isDirectory()) continue
        const [, owner, pid] = match
        const stale = owner === computer ? !isAlive(Number(pid)) : now - await lastChange(path) > DAY
        if (!stale) continue
        // Unpacked engines hold read-only folders.
        if (process.platform !== 'win32') await new Promise<void>((done) => { execFile('chmod', ['-R', 'u+w', path], () => done()) })
        await rm(path, { recursive: true, force: true })
        removed.push(path)
      } catch { /* somebody else is removing it, or it cannot be removed; it is tried again next time */ }
    }
  }
  return removed
}
