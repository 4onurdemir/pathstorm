/** A signal ends Node without its 'exit' event, so child processes would stay behind. This turns the signal into a normal exit. */
import { constants } from 'node:os'

let ready = false

export function exitOnSignals() {
  if (ready) return
  ready = true
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.once(signal, () => process.exit(128 + constants.signals[signal]))
}
