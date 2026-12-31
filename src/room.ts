/** Is there still memory for more? Node ends with a dump of its own insides when there is none, so this is asked before. */
import { getHeapStatistics, setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'

/** The map is too large for this. What was asked can be answered in part, or not at all; the program goes on. */
export class TooLarge extends Error {
  /** The number of states that was allowed, if that was the end and not the memory. */
  states?: number
  constructor(message: string, states?: number) { super(message); if (states !== undefined) this.states = states }
}

const FULL = 0.7
let gc: (() => void) | undefined
function collect(): void {
  if (!gc) { setFlagsFromString('--expose-gc'); gc = runInNewContext('gc') as () => void }
  gc()
}
/** After a large piece of work. With gigabytes allowed Node would keep the remains of several maps side by side. */
export function tidy(above = 120e6): void { if (getHeapStatistics().used_heap_size > above) collect() }
/** True while less than 70 % of what Node may use is in use. What only waits to be cleared away does not count. */
export function hasRoom(): boolean {
  const full = () => { const h = getHeapStatistics(); return h.used_heap_size > h.heap_size_limit * FULL }
  if (!full()) return true
  collect()
  return !full()
}
/** For loops: looks once in a thousand times. */
export function roomKeeper(what: string): () => void {
  let n = 0
  return () => { if (++n % 1000 === 0 && !hasRoom()) throw new TooLarge(`${what} does not fit into the memory`) }
}
