/**
 * Optional: a throwaway MySQL server between the test and nothing else. Process "a" and process "b" get a port each,
 * so the tool can hold "a" at a statement, see in the lock tables that "b" waits, and write both into the evidence.
 */
import { appendFileSync, readFileSync } from 'node:fs'
import { MysqlClient } from '../bind/mysqlClient.ts'
import { whatDoes } from '../bind/mysqlLocks.ts'
import { MysqlProxy } from '../bind/mysqlProxy.ts'
import { startTempMysql, type TempMysql } from '../bind/tempMysql.ts'
import { sleep } from '../bind/types.ts'
import { statementsOf } from '../bind/withDatabase.ts'
import type { Order } from './settings.ts'

export type Held = { env: Record<string, string>; end(): Promise<void> }

export class HeldDatabase {
  private readonly server: TempMysql
  private readonly admin: MysqlClient
  private readonly schema: string[]
  private constructor(server: TempMysql, admin: MysqlClient, schema: string[]) { this.server = server; this.admin = admin; this.schema = schema }

  static async start(schema?: string): Promise<HeldDatabase> {
    const statements = schema ? statementsOf(readFileSync(schema, 'utf8')) : [], server = await startTempMysql()
    try { return new HeldDatabase(server, await MysqlClient.open(server.db), statements) } catch (e) { await server.stop(); throw e }
  }

  /** An empty database with the tables, and the hold of this order. */
  async begin(order: Order, evidence: string, calm: boolean): Promise<Held> {
    const { db } = this.server, { admin } = this
    for (const { id } of await admin.query(`SELECT PROCESSLIST_ID AS id FROM performance_schema.threads WHERE PROCESSLIST_DB = '${db.database}' AND PROCESSLIST_ID <> CONNECTION_ID()`)) await admin.query(`KILL ${id}`).catch(() => {})
    for (const one of [`DROP DATABASE IF EXISTS \`${db.database}\``, `CREATE DATABASE \`${db.database}\``, `USE \`${db.database}\``, ...this.schema]) await admin.query(one)
    const a = await MysqlProxy.open(db), b = await MysqlProxy.open(db)
    let over = false, watching = Promise.resolve()
    if (order.hold && !calm) {
      const hold = a.arm(order.hold)
      const said = (what: RegExp) => what.test(readFileSync(evidence, 'utf8'))
      watching = Promise.race([hold.reached, (async () => { while (!over) await sleep(20); return null })()]).then(async (at) => {
        try {
          if (at === null) return
          appendFileSync(evidence, `at a ${order.at}\n`)
          // Until b is through, waits for a lock of a, or a is killed. Without any of these the test runs into its time limit and does not count.
          while (!over && !said(/^(end b |killed a )/m)) {
            const doing = await whatDoes(admin, b.connections)
            if (doing.kind === 'waits-for-lock' && doing.holders.some((id) => a.connections.includes(id))) { appendFileSync(evidence, 'waited b\n'); break }
            await sleep(20)
          }
        } finally { hold.release() }
      })
    }
    return {
      env: { PATHSTORM_DB_HOST: '127.0.0.1', PATHSTORM_DB_PORT: String(db.port), PATHSTORM_DB_PORT_A: String(a.port), PATHSTORM_DB_PORT_B: String(b.port), PATHSTORM_DB_USER: db.user, PATHSTORM_DB_PASSWORD: db.password, PATHSTORM_DB_NAME: db.database },
      end: async () => { if (over) return; over = true; await watching; await a.close(); await b.close() },
    }
  }
  async stop(): Promise<void> { this.admin.close(); await this.server.stop() }
}
