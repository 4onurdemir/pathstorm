/**
 * What the person decided, shown at once and written one after another. An answer that comes late never
 * takes back what was pressed after it, and a decision that was not written does not stay on the page.
 */
import type { Decision } from './types.ts'

export type Decided = Record<string, Decision>
export function decisionBox(start: Decided, send: (row: string, d: Decision | null) => Promise<Decided>, changed: (now: Decided) => void) {
  let saved = start, count = 0, last: Promise<unknown> = Promise.resolve()
  const waiting = new Map<string, { nr: number; d: Decision | null }>()
  const now = (): Decided => {
    const out = { ...saved }
    for (const [row, { d }] of waiting) if (d) out[row] = d; else delete out[row]
    return out
  }
  return {
    now,
    /** Settles when it is written, and fails when it is not. */
    set(row: string, d: Decision | null): Promise<void> {
      const nr = ++count
      waiting.set(row, { nr, d }); changed(now())
      const done = () => { if (waiting.get(row)?.nr === nr) waiting.delete(row); changed(now()) }
      const work = last.then(() => send(row, d)).then((all) => { saved = all; done() }, (e) => { done(); throw e })
      last = work.catch(() => {})
      return work
    },
  }
}
