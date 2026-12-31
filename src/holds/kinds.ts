/** Shapes of `holds` without any import of Node, so that the page can use them as well. */

/** What can come at a bad moment. The tool counts which of these were tried; the agent cannot leave one out silently. */
export const KINDS = ['dies', 'twice', 'second-writer', 'expires', 'exhausted', 'late', 'leftover'] as const
export type OrderKind = (typeof KINDS)[number]

export type Place = { id: string; at: string; what: string }
export type Order = {
  id: string; kind: OrderKind
  /** The order in words, one event each. */
  steps: string[]
  /** Id of the write after which the first one stands still, is killed, loses its claim or waits for an answer. */
  at?: string
  /** second-writer: id of the path that comes in between. */
  writer?: string
  /** exhausted: how many tries the code allows. */
  attempts?: number
  /** With "mysql": the statement of process "a" at which the tool holds it. */
  hold?: { before: string } | { after: string }
}
/** Everything the agent has to speak about: a kind, or a kind at one place. */
export function wanted(s: { writes: Place[]; writers: Place[] }): string[] {
  return KINDS.flatMap((k) => (k === 'dies' ? s.writes.map((w) => `dies:${w.id}`) : k === 'second-writer' ? s.writers.map((w) => `second-writer:${w.id}`) : [k]))
}
export const covers = (o: Order) => (o.kind === 'dies' ? `dies:${o.at}` : o.kind === 'second-writer' ? `second-writer:${o.writer}` : o.kind)
