/** Takes the money for an order once, although the request can come twice at the same time and the process can die at any moment. */
import { DatabaseSync } from 'node:sqlite'

export function openShop(file, bank) {
  const db = new DatabaseSync(file)
  db.exec('PRAGMA journal_mode = WAL; CREATE TABLE IF NOT EXISTS orders (id TEXT PRIMARY KEY, amount INTEGER NOT NULL, paid INTEGER NOT NULL DEFAULT 0)')
  // What this process is working on right now. A death empties it.
  return { db, bank, working: new Set() }
}

/** The customer pays. `attempt`: 1, or 2 when the same request comes again. */
export async function pay(shop, order, amount, attempt) {
  // Saved before the bank hears of it, so that a worker can find it after a death.
  shop.db.prepare('INSERT INTO orders (id, amount) VALUES (?, ?) ON CONFLICT DO NOTHING').run(order, amount)
  await work(shop, order, attempt)
}

/** The worker looks from time to time for orders that are not paid and that nobody works on. It takes the place of the first attempt. */
export async function resume(shop) {
  const open = shop.db.prepare('SELECT id FROM orders WHERE paid = 0').all().filter(({ id }) => ![1, 2].some((n) => shop.working.has(`${id}/${n}`)))
  await Promise.all(open.map(({ id }) => work(shop, id, 1)))
}

async function work(shop, order, attempt) {
  const { amount, paid } = shop.db.prepare('SELECT amount, paid FROM orders WHERE id = ?').get(order), me = `${order}/${attempt}`
  if (paid || shop.working.has(me)) return
  shop.working.add(me)
  try {
    // The bank takes the money for one key only once, whoever asks and however often.
    await shop.bank.charge({ key: order, amount })
    shop.db.prepare('UPDATE orders SET paid = 1 WHERE id = ?').run(order)
  } finally { shop.working.delete(me) }
}
