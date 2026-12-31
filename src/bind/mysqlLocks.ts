/** Asks the database what a set of connections is doing. */
import type { MysqlClient } from './mysqlClient.ts'

export type Doing =
  | { kind: 'waits-for-lock'; holders: number[]; what: string }
  | { kind: 'lock-cycle'; what: string }
  | { kind: 'runs-query'; what: string }
  | { kind: 'idle'; what: string }

type Edge = { waiter: number; holder: number; what: string }

const ROW_WAITS = `
  SELECT w.PROCESSLIST_ID AS waiter, h.PROCESSLIST_ID AS holder, CONCAT('row lock on ', l.OBJECT_NAME) AS what
  FROM performance_schema.data_lock_waits d
  JOIN performance_schema.threads w ON w.THREAD_ID = d.REQUESTING_THREAD_ID
  JOIN performance_schema.threads h ON h.THREAD_ID = d.BLOCKING_THREAD_ID
  JOIN performance_schema.data_locks l ON l.ENGINE_LOCK_ID = d.REQUESTING_ENGINE_LOCK_ID`

// Table locks and GET_LOCK names. Any other owner of the same object counts as a holder.
const NAMED_WAITS = `
  SELECT w.PROCESSLIST_ID AS waiter, h.PROCESSLIST_ID AS holder,
         CONCAT(LOWER(p.OBJECT_TYPE), ' lock on ', COALESCE(p.OBJECT_NAME, '')) AS what
  FROM performance_schema.metadata_locks p
  JOIN performance_schema.metadata_locks g ON g.OBJECT_TYPE = p.OBJECT_TYPE AND g.OBJECT_SCHEMA <=> p.OBJECT_SCHEMA
   AND g.OBJECT_NAME <=> p.OBJECT_NAME AND g.LOCK_STATUS = 'GRANTED' AND g.OWNER_THREAD_ID <> p.OWNER_THREAD_ID
  JOIN performance_schema.threads w ON w.THREAD_ID = p.OWNER_THREAD_ID
  JOIN performance_schema.threads h ON h.THREAD_ID = g.OWNER_THREAD_ID
  WHERE p.LOCK_STATUS = 'PENDING'`

export async function lockEdges(admin: MysqlClient): Promise<Edge[]> {
  const rows = [...await admin.query(ROW_WAITS), ...await admin.query(NAMED_WAITS)]
  return rows.map((r) => ({ waiter: Number(r.waiter), holder: Number(r.holder), what: r.what ?? 'lock' }))
}

export async function whatDoes(admin: MysqlClient, connections: number[]): Promise<Doing> {
  const edges = await lockEdges(admin)
  for (const me of connections) {
    const mine = edges.filter((e) => e.waiter === me)
    if (mine.length === 0) continue
    const reach = new Set(mine.map((e) => e.holder))
    for (const at of reach) for (const e of edges) if (e.waiter === at) reach.add(e.holder)
    if (reach.has(me)) return { kind: 'lock-cycle', what: mine[0]!.what }
    return { kind: 'waits-for-lock', holders: mine.map((e) => e.holder), what: mine[0]!.what }
  }
  if (connections.length === 0) return { kind: 'idle', what: 'no connection open' }
  const rows = await admin.query(`SELECT PROCESSLIST_INFO AS info FROM performance_schema.threads
    WHERE PROCESSLIST_ID IN (${connections.join(',')}) AND PROCESSLIST_COMMAND <> 'Sleep' AND PROCESSLIST_INFO IS NOT NULL`)
  return rows[0] ? { kind: 'runs-query', what: rows[0].info ?? '' } : { kind: 'idle', what: 'no statement running' }
}

/** Grows by one each time InnoDB ends a deadlock by refusing somebody, even if the code hides it. */
export async function deadlocksSoFar(admin: MysqlClient): Promise<number> {
  const [row] = await admin.query("SELECT `COUNT` AS n FROM information_schema.INNODB_METRICS WHERE NAME = 'lock_deadlocks' AND STATUS = 'enabled'")
  if (!row) throw new Error('the database does not count deadlocks (InnoDB metric lock_deadlocks is off)')
  return Number(row.n)
}
