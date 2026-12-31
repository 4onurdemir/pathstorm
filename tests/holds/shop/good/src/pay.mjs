export async function pay(store, order) {
  if (await store.isPaid(order)) return 'paid already'
  await store.charge(order, { key: order })
  await store.markPaid(order)
  return 'paid'
}
