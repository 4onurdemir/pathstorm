export async function translate(store, bank, page) {
  if (store.read(page).text) return 'there already'
  await bank.take(page, `translate-${page}`)
  if (!store.read(page).text) store.write(page, 'by the machine')
  return 'translated'
}
