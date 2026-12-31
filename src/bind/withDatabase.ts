/** Runs work on the database the settings name, and always stops a server started here. */
import { readFileSync } from 'node:fs'
import { MysqlClient } from './mysqlClient.ts'
import { startTempMysql, type TempMysql } from './tempMysql.ts'
import { CannotCompare, type DbTarget } from './types.ts'

/** Statements end with ";" at the end of a line; quotes and comments with ";" inside a line stay whole. */
export const statementsOf = (sql: string) => sql.split(/;[ \t]*(?:\r?\n|$)/).map((s) => s.trim()).filter((s) => s.replace(/^\s*--.*$/gm, '').trim() !== '')

/** `schema`: path of an SQL file that makes the tables; only for a temporary server. */
export async function withDatabase<T>(database: 'temporary' | DbTarget, schema: string | undefined, work: (db: DbTarget) => Promise<T>, startServer: () => Promise<TempMysql> = startTempMysql): Promise<T> {
  if (database !== 'temporary') {
    if (schema) throw new CannotCompare('"schema" is only run on a temporary server; set "database": "temporary"')
    return work(database)
  }
  const server = await startServer()
  try {
    if (schema) {
      const client = await MysqlClient.open(server.db)
      try { for (const one of statementsOf(readFileSync(schema, 'utf8'))) await client.query(one) } finally { client.close() }
    }
    return await work(server.db)
  } finally { await server.stop() }
}
