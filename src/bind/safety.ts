/** Refuses any database that does not look temporary, before project code runs against it. */
import { realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve, sep } from 'node:path'
import type { DbTarget } from './types.ts'

export class RefusedDatabase extends Error {}
type Ask = { query(sql: string): Promise<Record<string, string | null>[]> }

/** Follows links; the part of the path that this user cannot see is kept as written. */
function real(path: string): string {
  const full = resolve(path), parent = dirname(full)
  try { return realpathSync(full) } catch { return parent === full ? full : join(real(parent), basename(full)) }
}
export const dbName = (db: DbTarget) => `${db.host}:${db.port}/${db.database}`

export function inTempFolder(path: string): boolean {
  const roots = ['/tmp', '/var/tmp', '/dev/shm', tmpdir(), ...(process.platform === 'darwin' ? ['/private/tmp', '/var/folders'] : [])]
  return roots.some((root) => real(path).startsWith(real(root) + sep))
}

/** `allow` must repeat the exact "host:port/database", so that a stale flag cannot open another one. */
export async function assertTemporary(ask: Ask, db: DbTarget, allow?: string): Promise<{ temporaryServer: boolean }> {
  if (!db.database || /^(mysql|sys|information_schema|performance_schema)$/i.test(db.database)) {
    throw new RefusedDatabase(`${dbName(db)}: name a database made for tests`)
  }
  const [row] = await ask.query('SELECT @@datadir AS datadir, @@version AS version')
  const loopback = ['127.0.0.1', '::1', 'localhost'].includes(db.host)
  const temporaryServer = loopback && inTempFolder(row?.datadir ?? '/')
  if (!temporaryServer && allow !== dbName(db)) {
    throw new RefusedDatabase(
      `${dbName(db)} does not look temporary (its data folder is ${row?.datadir}). The run empties and fills it. ` +
      `Use a throwaway server, or allow exactly "${dbName(db)}" if losing its content is fine.`)
  }
  return { temporaryServer }
}
