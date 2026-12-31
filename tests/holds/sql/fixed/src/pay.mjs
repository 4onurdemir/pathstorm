export async function pay(db) {
  await db.query('START TRANSACTION')
  const [order] = await db.query('SELECT paid FROM orders WHERE id = 1 FOR UPDATE')
  if (order.paid === '0') {
    await db.query('INSERT INTO charges (order_id) VALUES (1)')
    await db.query('UPDATE orders SET paid = 1 WHERE id = 1')
  }
  await db.query('COMMIT')
}
