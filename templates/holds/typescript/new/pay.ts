export function pay(db: any, bank: any, order: number): string {
  if (db.get('SELECT paid FROM orders WHERE id = ?', order).paid) return 'paid already'
  bank.charge(order, `order-${order}`)
  db.run('UPDATE orders SET paid = 1 WHERE id = ?', order)
  return 'paid'
}
