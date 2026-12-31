/**
 * Several requests for the same thing can be on their way at once, and their answers come in any order.
 * Only the newest request is listened to; what an older one brings, good or bad, is dropped.
 */
export function latest() {
  let newest = 0
  return {
    ask<T>(work: Promise<T>, done: (x: T) => void, failed: (e: unknown) => void) {
      const mine = ++newest
      work.then((x) => { if (mine === newest) done(x) }, (e) => { if (mine === newest) failed(e) })
    },
    /** Nobody waits for an answer any more. */
    drop() { newest++ },
  }
}
