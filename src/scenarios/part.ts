/**
 * A map that is too large to be read whole. The exploration still knows the shortest way to every broken rule;
 * a small map of only these ways gives the orders that break a rule today. Everywhere else it says "not known"
 * (as at a full bound) and never "refused", so nothing is concluded from what is missing.
 */
import type { Expected, ReadMap } from '../bind/transitions.ts'
import { canonical, type State } from '../bind/types.ts'
import type { Exploration, MapDoc } from '../contract.ts'

export function mapOfWays(doc: MapDoc, mapHash: string, e: Exploration): ReadMap {
  const lost = e.stuck.count > 0 ? e.stuck : e.recovery
  const ways = [...e.rules.filter((r) => r.outcome === 'broken').map((r) => ({ rule: r.id, path: r.path, start: r.start })), ...(lost ? [{ rule: 'stuck', path: lost.path, start: lost.start }] : [])]
    .flatMap((w) => (w.path?.length && w.start ? [{ rule: w.rule, path: w.path, start: w.start as State }] : []))
  const first = ways[0]?.start ?? {}, start = canonical(first), steps = doc.steps.map((s) => s.id)
  const states = new Map([[start, first]]), own = new Map<string, Map<string, Expected[]>>([[start, new Map()]]), marks: NonNullable<ReadMap['marks']> = new Map()
  let transitions = 0
  for (const w of ways) {
    // One list needs one start. A way from another start state is in the exploration.
    if (canonical(w.start) !== start) continue
    let at = start
    for (const p of w.path) {
      const to = canonical(p.state as State), row = own.get(at)!, list = row.get(p.step) ?? []
      if (!list.some((r) => r.to === to)) { list.push({ accepted: true, to }); transitions++ }
      row.set(p.step, list)
      if (!states.has(to)) { states.set(to, p.state as State); own.set(to, new Map()) }
      at = to
    }
    const m = marks.get(at) ?? { breaks: [], when: [], done: false }
    m.breaks.push(w.rule); marks.set(at, m)
  }
  return {
    head: { schema: 1, mapHash, start: first, steps }, start, states, marks, transitions, atBound: 0,
    next: new Map([...own].map(([key, row]) => [key, { get: (step: string) => row.get(step) ?? (steps.includes(step) ? [{ accepted: false, to: key, bound: 'not read' }] : undefined) }])),
  }
}
