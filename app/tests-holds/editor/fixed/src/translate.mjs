export async function translate(store, bank, page) {
  if (store.read(page).text) return 'there already'
  await bank.take(page, `translate-${page}`)
  store.write(page, 'by the machine')
  return 'translated'
}
