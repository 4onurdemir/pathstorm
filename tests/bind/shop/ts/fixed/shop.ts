import { createRequire } from 'node:module'

// The client is looked up in a folder given by the test, so this repository does not depend on it.
const mysql = createRequire(process.env.TEST_NODE_CLIENT + '/')('mysql2/promise')
const e = process.env
export const pool = mysql.createPool({
  host: e.PATHSTORM_DB_HOST, port: Number(e.PATHSTORM_DB_PORT), user: e.PATHSTORM_DB_USER, password: e.PATHSTORM_DB_PASSWORD, database: e.PATHSTORM_DB_NAME,
})

async function transaction(work: (con: any) => Promise<boolean>): Promise<boolean> {
  const con = await pool.getConnection()
  try {
    await con.beginTransaction()
    const done = await work(con)
    await (done ? con.commit() : con.rollback())
    return done
  } finally { con.release() }
}

export const buy = (customer: string) => transaction(async (con) => {
  const [[item]] = await con.execute('SELECT stock FROM items WHERE id = 1 FOR UPDATE')
  const [[order]] = await con.execute('SELECT status FROM orders WHERE customer = ?', [customer])
  if (item.stock < 1 || order.status !== 'none') return false
  await con.execute('UPDATE items SET stock = stock - 1 WHERE id = 1')
  await con.execute("UPDATE orders SET status = 'paid' WHERE customer = ?", [customer])
  return true
})

export const cancel = (customer: string) => transaction(async (con) => {
  const [change] = await con.execute("UPDATE orders SET status = 'cancelled' WHERE customer = ? AND status = 'paid'", [customer])
  if (change.affectedRows !== 1) return false
  await con.execute('UPDATE items SET stock = stock + 1 WHERE id = 1')
  return true
})
