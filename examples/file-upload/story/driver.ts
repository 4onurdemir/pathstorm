/** Calls the real upload code for the proof. It reports what the database says and never what the map expects. */
import { mkdirSync, readdirSync, rmSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { drive } from './pathstorm.ts'

registerHooks({ resolve: (name, context, next) => next(name === './platform' ? './platform.ts' : name, context) })
const { pool } = await import('./platform.ts')
const app = await import('./upload.ts')
const number = async (sql: string) => Number((await pool.query(sql))[0][0].n)
const status = async () => (await pool.query("SELECT status FROM uploads WHERE id = 'a'"))[0][0].status as string

await drive({
  sql: (text) => pool.query(text),
  reset: async () => {
    await pool.query('CREATE TABLE IF NOT EXISTS quota (user VARCHAR(9) PRIMARY KEY, used INT NOT NULL)')
    await pool.query('CREATE TABLE IF NOT EXISTS uploads (id VARCHAR(9) PRIMARY KEY, user VARCHAR(9), status VARCHAR(20), started DATETIME DEFAULT CURRENT_TIMESTAMP)')
    await pool.query('CREATE TABLE IF NOT EXISTS seen_as_finished (id VARCHAR(9) PRIMARY KEY)')
    await pool.query('DELETE FROM uploads')
    await pool.query('DELETE FROM seen_as_finished')
    await pool.query("REPLACE INTO quota VALUES ('u', 0)")
    mkdirSync('disk', { recursive: true })
    // The folder stays: another process may be starting in it.
    for (const file of readdirSync('disk')) rmSync(`disk/${file}`, { force: true })
  },
  observe: async () => ({
    'quota used': await number('SELECT used AS n FROM quota'),
    'uploads kept': await number("SELECT COUNT(*) AS n FROM uploads WHERE status IN ('uploading', 'ready')"),
    'finished uploads lost': await number("SELECT COUNT(*) AS n FROM seen_as_finished f JOIN uploads u ON u.id = f.id WHERE u.status <> 'ready'"),
  }),
  steps: {
    slow_upload: async () => {
      await app.start('u', 'a')
      await pool.query("UPDATE uploads SET started = now() - INTERVAL 2 HOUR WHERE id = 'a'")
      return true
    },
    // The request marks the upload ready; what the user then sees is written down.
    upload_ends: async () => {
      await app.receive('a', 'content' as unknown as ReadableStream)
      if (await status() !== 'ready') return false
      await pool.query("INSERT INTO seen_as_finished VALUES ('a')")
      return true
    },
    cancel: async () => { const before = await status(); await app.cancel('u', 'a'); return before === 'uploading' && await status() === 'cancelled' },
    cleanup: async () => { await app.cleanup(); return await status() === 'expired' },
  },
})
