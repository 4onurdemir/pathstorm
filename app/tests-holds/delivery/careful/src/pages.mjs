/** The worker: takes the credits for a page and keeps its translation until it is delivered. */
export function charge(store, page) {
  if (store.read(page).result) return 'there already'
  store.credits.push(page)
  store.write(page, { result: 'by the machine' })
  return 'charged'
}
/** A command of its own, often hours later: puts the translation into the document. */
export function deliver(store, page) {
  if (store.read(page).text) return 'somebody wrote it by hand'
  store.write(page, { text: store.read(page).result })
  return 'delivered'
}
