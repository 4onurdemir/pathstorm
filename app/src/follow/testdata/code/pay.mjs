/** Takes the money for an order once, also if the request comes twice or the process dies halfway. */
import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'

export function openStore(file) {
  const db = new DatabaseSync(file)
  db.exec('PRAGMA journal_mode = WAL; CREATE TABLE IF NOT EXISTS payments (order_id TEXT PRIMARY KEY, amount INTEGER NOT NULL, bank_key TEXT NOT NULL, state TEXT NOT NULL)')
  return db
}

/** A customer pays. The payment is written down, with its key for the bank, before the bank hears of it. */
export async function pay(db, bank, orderId, amount) {
  const added = db.prepare("INSERT INTO payments VALUES (?, ?, ?, 'open') ON CONFLICT DO NOTHING").run(orderId, amount, randomUUID())
  if (added.changes === 0) return 'known'
  await settle(db, bank, orderId)
  return 'paid'
}

/** Runs when the program starts: a payment that is still open was cut off. */
export async function finishOpen(db, bank) {
  const open = db.prepare("SELECT order_id FROM payments WHERE state = 'open'").all()
  for (const { order_id } of open) await settle(db, bank, order_id)
  return open.length
}

async function settle(db, bank, orderId) {
  const { amount, bank_key } = db.prepare('SELECT amount, bank_key FROM payments WHERE order_id = ?').get(orderId)
  // The bank takes the money for one key only once.
  await bank.charge({ amount, key: bank_key })
  db.prepare("UPDATE payments SET state = 'paid' WHERE order_id = ?").run(orderId)
}
