export async function pay(store, order) {
  if (await store.isPaid(order)) return 'paid already'
  if (!(await store.claim(order, { fromTheDead: true }))) return 'busy'
  await store.charge(order)
  await store.markPaid(order)
  return 'paid'
}
