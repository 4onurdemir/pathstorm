import { readdirSync, rmSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { drive } from './pathstorm.ts'

registerHooks({ resolve: (name, context, next) => next(name === './platform' ? './platform.ts' : name, context) })
const { pool, disk } = await import('./platform.ts')
const app = await import('./upload.ts')

const latest = async (slot: string) => (await pool.query('SELECT * , started < now() - INTERVAL 1 HOUR AS old FROM uploads WHERE id LIKE ? ORDER BY seq DESC LIMIT 1', [`${slot}%`]))[0][0]

// Every start gets a new id, as in the real system; "A" is the latest upload of slot a.
const upload = (slot: string) => async () => {
  const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM uploads')
  const id = `${slot}${n}`
  try { await app.start('u', id) } catch (error) {
    if ((error as Error).message === 'quota is full') return false
    throw error
  }
  await app.receive(id, 'content' as unknown as ReadableStream)
  return true
}
// cancel() answers nothing, so the user's view decides: is the upload cancelled now, and was it not before?
const cancel = (slot: string) => async () => {
  const before = await latest(slot)
  if (!before) return false
  await app.cancel('u', before.id)
  return before.status !== 'cancelled' && (await latest(slot)).status === 'cancelled'
}
const age = (slot: string) => async () => {
  const [done] = await pool.query('UPDATE uploads SET started = now() - INTERVAL 2 HOUR WHERE id = ?', [(await latest(slot)).id])
  return done.affectedRows === 1
}
// cleanup() answers nothing either: did it remove anything?
const expired = async () => (await pool.query("SELECT COUNT(*) AS n FROM uploads WHERE status = 'expired'"))[0][0].n as number
const title = (s: string) => s[0]!.toUpperCase() + s.slice(1)

await drive({
  sql: (text) => pool.query(text),
  reset: async () => {
    await pool.query('CREATE TABLE IF NOT EXISTS quota (user VARCHAR(9) PRIMARY KEY, used INT NOT NULL)')
    await pool.query('CREATE TABLE IF NOT EXISTS uploads (seq INT AUTO_INCREMENT UNIQUE, id VARCHAR(9) PRIMARY KEY, user VARCHAR(9), status VARCHAR(20), started DATETIME DEFAULT CURRENT_TIMESTAMP)')
    await pool.query('DELETE FROM uploads')
    await pool.query("REPLACE INTO quota VALUES ('u', 0)")
    // The folder stays: another process may be starting in it.
    for (const file of readdirSync('disk')) rmSync(`disk/${file}`, { force: true })
  },
  observe: async () => {
    const [[quota]] = await pool.query("SELECT used FROM quota WHERE user = 'u'")
    const state: Record<string, unknown> = { 'quota used': quota.used }
    for (const slot of ['a', 'b']) {
      const row = await latest(slot), S = slot.toUpperCase()
      state[S] = row ? title(row.status) : 'None'
      state[`file ${S}`] = row ? disk.has(row.id) : false
      state[`${S} is old`] = row ? row.old === 1 : false
    }
    return state
  },
  steps: {
    upload_a: upload('a'), upload_b: upload('b'), a_cancel: cancel('a'), b_cancel: cancel('b'), a_ages: age('a'), b_ages: age('b'),
    cleanup: async () => { const before = await expired(); await app.cleanup(); return await expired() > before },
  },
})
