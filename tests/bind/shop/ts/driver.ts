import { drive } from './pathstorm.ts'
import { buy, cancel, pool } from './shop.ts'

await drive({
  reset: async () => {
    for (const text of [
      'DROP TABLE IF EXISTS items, orders',
      'CREATE TABLE items (id INT PRIMARY KEY, stock INT NOT NULL)',
      'CREATE TABLE orders (customer VARCHAR(20) PRIMARY KEY, status VARCHAR(20) NOT NULL)',
      'INSERT INTO items VALUES (1, 1)',
      "INSERT INTO orders VALUES ('ann', 'none'), ('bob', 'none')",
    ]) await pool.query(text)
  },
  observe: async () => {
    const [[item]] = await pool.query('SELECT stock FROM items WHERE id = 1')
    const [orders] = await pool.query('SELECT customer, status FROM orders')
    return { stock: item.stock, ...Object.fromEntries(orders.map((o: { customer: string; status: string }) => [o.customer, o.status])) }
  },
  sql: (text) => pool.query(text),
  steps: { buy_ann: () => buy('ann'), buy_bob: () => buy('bob'), cancel_ann: () => cancel('ann'), cancel_bob: () => cancel('bob') },
})
