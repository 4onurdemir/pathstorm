// What examples/file-upload/code/upload.ts expects from its platform, on a real database and disk.
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { point } from './pathstorm.ts'

const mysql = createRequire(process.env.TEST_NODE_CLIENT + '/')('mysql2/promise')
const e = process.env
export const pool = mysql.createPool({
  host: e.PATHSTORM_DB_HOST, port: Number(e.PATHSTORM_DB_PORT), user: e.PATHSTORM_DB_USER, password: e.PATHSTORM_DB_PASSWORD, database: e.PATHSTORM_DB_NAME,
})
const on = (con: any) => ({
  one: async (sql: string, ...args: unknown[]) => (await con.execute(sql, args))[0][0],
  // MySQL takes no placeholder for "1 hour".
  all: async (sql: string, age: string) => (await con.execute(sql.replace('- ?', `- INTERVAL ${age}`)))[0],
  run: async (sql: string, ...args: unknown[]) => ({ changed: (await con.execute(sql, args))[0].affectedRows as number }),
})
export const db = on(pool)
export async function tx<T>(work: (t: ReturnType<typeof on>) => Promise<T>): Promise<T> {
  const con = await pool.getConnection()
  try {
    await con.beginTransaction()
    const result = await work(on(con))
    await con.commit()
    return result
  } catch (error) { await con.rollback(); throw error } finally { con.release() }
}

mkdirSync('disk', { recursive: true })
export const disk = {
  async write(id: string, body: string) { await point('disk.write'); writeFileSync(`disk/${id}`, body) },
  async remove(id: string) { rmSync(`disk/${id}`, { force: true }) },
  has: (id: string) => existsSync(`disk/${id}`),
}
