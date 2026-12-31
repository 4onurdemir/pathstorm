/**
 * A test written by hand from the recipes of S1 and S2 (`pathstorm tests file-upload`), as an agent would.
 * It lies beside upload.ts, needs a MySQL made for tests (TEST_DB_PORT, TEST_DB_PASSWORD) and mysql2, and not Pathstorm.
 */
import assert from 'node:assert/strict'
import { appendFileSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire, registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, beforeEach, test } from 'node:test'

const alone = process.env.PATHSTORM_ORDER === 'alone'
const say = (line: string) => (process.env.PATHSTORM_EVIDENCE ? appendFileSync(process.env.PATHSTORM_EVIDENCE, `PATHSTORM ${line}\n`) : console.log(`PATHSTORM ${line}`))

/** Holds whoever is about to send a matching statement, until `go`. */
function hold(statement: RegExp) {
  let reached!: () => void, go!: () => void
  const gate = { statement, there: new Promise<void>((done) => { reached = done }), arrive: () => reached(), open: new Promise<void>((done) => { go = done }), go: () => go() }
  if (alone) go(); else gates.push(gate)
  return gate
}
const gates: { statement: RegExp; arrive: () => void; open: Promise<void>; go: () => void }[] = []
async function pass(sql: string) {
  const at = gates.findIndex((g) => g.statement.test(sql))
  if (at < 0) return
  const [gate] = gates.splice(at, 1)
  gate!.arrive()
  await gate!.open
}

const mysql = createRequire(`${process.env.TEST_NODE_CLIENT ?? process.cwd()}/`)('mysql2/promise')
const pool = mysql.createPool({ host: '127.0.0.1', port: Number(process.env.TEST_DB_PORT), user: 'root', password: process.env.TEST_DB_PASSWORD, database: 'pathstorm_tmp' })
const folder = mkdtempSync(join(tmpdir(), 'uploads-'))
const on = (con: any) => ({
  one: async (sql: string, ...args: unknown[]) => (await con.execute(sql, args))[0][0],
  all: async (sql: string, age: string) => (await con.execute(sql.replace('- ?', `- INTERVAL ${age}`)))[0],
  run: async (sql: string, ...args: unknown[]) => { await pass(sql); return { changed: (await con.execute(sql, args))[0].affectedRows } },
})
const platform = {
  db: on(pool),
  tx: async (work: (t: ReturnType<typeof on>) => Promise<unknown>) => {
    const con = await pool.getConnection()
    try { await con.beginTransaction(); const result = await work(on(con)); await con.commit(); return result } catch (e) { await con.rollback(); throw e } finally { con.release() }
  },
  disk: { write: async (id: string, body: string) => writeFileSync(join(folder, id), body), remove: async (id: string) => rmSync(join(folder, id), { force: true }) },
}
Object.assign(globalThis, { platform })
registerHooks({ resolve: (name, context, next) => (name === './platform' ? { url: 'data:text/javascript,export const { db, tx, disk } = globalThis.platform', shortCircuit: true } : next(name, context)) })
const app = await import('./upload.ts')

beforeEach(async () => {
  for (const sql of ['DROP TABLE IF EXISTS quota, uploads', 'CREATE TABLE quota (user VARCHAR(9) PRIMARY KEY, used INT NOT NULL)', "INSERT INTO quota VALUES ('u', 0)",
    'CREATE TABLE uploads (id VARCHAR(9) PRIMARY KEY, user VARCHAR(9), status VARCHAR(20), started DATETIME DEFAULT CURRENT_TIMESTAMP)']) await pool.query(sql)
  gates.length = 0
})
after(async () => { await pool.end(); rmSync(folder, { recursive: true, force: true }) })
const value = async (sql: string) => Object.values((await pool.query(sql))[0][0])[0]
const isOld = () => pool.query("UPDATE uploads SET started = now() - INTERVAL 2 HOUR WHERE id = 'a'")
function verdict(id: string, rule: string, holds: boolean) { say(`${id} rule ${rule} ${holds ? 'holds' : 'broken'}`); assert.ok(holds, rule) }

test('S1: an upload the user saw as finished stays, also if the cleanup job had it on its list', async () => {
  say('S1 started')
  await app.start('u', 'a')
  const ready = hold(/set status = 'ready'/i), expired = hold(/set status = 'expired'/i)
  const upload = app.receive('a', 'content' as unknown as ReadableStream)
  let job: Promise<void> | undefined
  try {
    if (alone) await upload; else await ready.there
    await isOld()
    job = app.cleanup()
    if (alone) await job
    else {
      await expired.there
      ready.go(); await upload
      say('S1 overlap')
    }
  } finally { ready.go(); expired.go(); await upload; await job }
  verdict('S1', 'finished_stays', await value("SELECT status FROM uploads WHERE id = 'a'") === 'ready' && existsSync(join(folder, 'a')))
})

test('S2: the quota is right after a cancel while the cleanup job had the upload on its list', async () => {
  say('S2 started')
  await app.start('u', 'a')
  await isOld()
  const expired = hold(/set status = 'expired'/i), job = app.cleanup()
  try {
    if (alone) await job; else await expired.there
    await app.cancel('u', 'a')
    if (!alone) say('S2 overlap')
  } finally { expired.go(); await job }
  verdict('S2', 'quota_is_right', await value('SELECT used FROM quota') === await value("SELECT COUNT(*) FROM uploads WHERE status IN ('uploading', 'ready')"))
})
