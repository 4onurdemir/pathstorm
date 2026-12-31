// The code after the fix: cleanup() goes on only if its own UPDATE still found the upload unfinished.
// `db` runs one SQL statement, `tx` runs several as one transaction.
import { db, tx, disk } from './platform'

const LIMIT = 2        // uploads one user may keep
const OLD = '1 hour'   // after this the cleanup job takes an unfinished upload for abandoned

export async function start(user: string, id: string) {
  await tx(async (t) => {
    const { used } = await t.one('SELECT used FROM quota WHERE user = ? FOR UPDATE', user)
    if (used >= LIMIT) throw new Error('quota is full')
    await t.run('UPDATE quota SET used = used + 1 WHERE user = ?', user)
    await t.run("INSERT INTO uploads (id, user, status) VALUES (?, ?, 'uploading')", id, user)
  })
}

export async function receive(id: string, body: ReadableStream) {
  await disk.write(id, body)   // may take minutes
  const done = await db.run("UPDATE uploads SET status = 'ready' WHERE id = ? AND status = 'uploading'", id)
  if (done.changed === 0) await disk.remove(id)   // cancelled or expired in the meantime
}

export async function cancel(user: string, id: string) {
  const cancelled = await tx(async (t) => {
    const done = await t.run("UPDATE uploads SET status = 'cancelled' WHERE id = ? AND status = 'uploading'", id)
    if (done.changed === 1) await t.run('UPDATE quota SET used = used - 1 WHERE user = ?', user)
    return done.changed === 1
  })
  if (cancelled) await disk.remove(id)
}

export async function cleanup() {   // every ten minutes
  const old = await db.all("SELECT id, user FROM uploads WHERE status = 'uploading' AND started < now() - ?", OLD)
  for (const { id, user } of old) {
    const mine = await tx(async (t) => {
      const done = await t.run("UPDATE uploads SET status = 'expired' WHERE id = ? AND status = 'uploading'", id)
      if (done.changed === 1) await t.run('UPDATE quota SET used = used - 1 WHERE user = ?', user)
      return done.changed === 1
    })
    if (mine) await disk.remove(id)
  }
}
