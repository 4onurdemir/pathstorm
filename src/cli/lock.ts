/**
 * One writer at a time. The operating system holds the lock (through SQLite's file locks), so it is gone
 * the moment its owner dies: there is no leftover to judge and no process number that could be reused.
 */
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'

let sqlite: typeof import('node:sqlite') | undefined
function load(): typeof import('node:sqlite') {
  if (sqlite) return sqlite
  // Node calls the module experimental with a line on standard error. Only that line is held back.
  const warn = process.emitWarning
  process.emitWarning = ((w: string | Error, ...rest: []) => { if (!/SQLite/.test(String(w))) warn.call(process, w, ...rest) }) as typeof process.emitWarning
  try { return sqlite = createRequire(import.meta.url)('node:sqlite') as typeof import('node:sqlite') } finally { process.emitWarning = warn }
}

export class Busy extends Error {}

/** Runs `work` alone. Not nestable, and only for short work without waiting inside. The empty file stays. */
export function withLock<T>(file: string, work: () => T, waitMs = 15_000): T {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  const db: DatabaseSync = new (load().DatabaseSync)(file)
  try {
    db.exec(`PRAGMA busy_timeout = ${waitMs}`)
    try { db.exec('BEGIN EXCLUSIVE') } catch (e) { throw /locked|busy/i.test((e as Error).message) ? new Busy(`another process has been writing for ${Math.round(waitMs / 1000)} seconds (${file}); try again`) : e }
    try { return work() } finally { db.exec('ROLLBACK') }
  } finally { db.close() }
}
