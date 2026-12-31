/** Looks right, and is right until the process dies between the bank and the last line: then the money is taken again. */
import { DatabaseSync } from 'node:sqlite'

export function openStore(file) {
  const db = new DatabaseSync(file)
  db.exec('PRAGMA journal_mode = WAL; CREATE TABLE IF NOT EXISTS payments (order_id TEXT PRIMARY KEY, amount INTEGER NOT NULL, state TEXT NOT NULL)')
  return db
}

export async function pay(db, bank, orderId, amount) {
  const added = db.prepare("INSERT INTO payments VALUES (?, ?, 'open') ON CONFLICT DO NOTHING").run(orderId, amount)
  if (added.changes === 0) return 'known'
  await settle(db, bank, orderId)
  return 'paid'
}

export async function finishOpen(db, bank) {
  const open = db.prepare("SELECT order_id FROM payments WHERE state = 'open'").all()
  for (const { order_id } of open) await settle(db, bank, order_id)
  return open.length
}

async function settle(db, bank, orderId) {
  const { amount } = db.prepare('SELECT amount FROM payments WHERE order_id = ?').get(orderId)
  await bank.charge({ amount })
  db.prepare("UPDATE payments SET state = 'paid' WHERE order_id = ?").run(orderId)
}
