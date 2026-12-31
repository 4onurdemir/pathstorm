/**
 * A scenario as data that can run without the engine: the steps, and for every state the steps can lead to
 * what an observer sees there and which rules are broken there.
 *
 * The verdict comes from the map the user agreed to and never from a second, hand-written form of the rule.
 * Code with a repair, or without a protection, does not follow the map of today. So the map is kept in
 * several forms: as it is, with the planned repair, and with each protection switched off.
 */
import type { MapDoc } from '../contract.ts'
import { roleOf, specOf, type SteppedOptions } from '../bind/stepped.ts'
import type { TransitionMap } from '../bind/transitions.ts'
import { canonical, type State } from '../bind/types.ts'
import type { Scenario } from '../scenarios/index.ts'
import { graphOf } from '../scenarios/select.ts'

export type Stepped = Pick<SteppedOptions, 'requests' | 'byHand' | 'nothingToDo' | 'skip' | 'notObserved' | 'patienceMs'>
/** `next`: a step without an entry is refused here; "edge": the map ends here and cannot say. `view`: place in `views`. */
export type Node = { view: number; breaks: string[]; next: Record<string, number[] | 'edge'> }
export type Case = {
  id: string; title: string
  steps: { step: string; planned: 'accepted' | 'refused' }[]
  /** Rules the scenario is about. */
  rules: string[]
  /** The map takes for granted that this does not happen. */
  assumes: string[]
  views: State[]
  /** One list of states per form of the map; the first state is the start. */
  forms: Node[][]
}
export type Texts = { rules: Record<string, string>; steps: Record<string, string> }

export function caseOf(scenario: Scenario, doc: MapDoc, forms: TransitionMap[], stepped: Stepped): Case {
  const names = scenario.steps.map((s) => s.step), parts = names.flatMap((step) => {
    const role = roleOf(step, stepped)
    return role.kind === 'part' ? specOf(role.request, stepped).parts.map((p) => p.step) : []
  })
  // When a lock changes the order, the requests are led to their end: their other parts can happen too.
  const steps = [...new Set([...names, ...parts])], views: State[] = [], known = new Map<string, number>()
  const viewOf = (state: State, hidden: Set<string>) => {
    const see = Object.fromEntries(Object.entries(state).filter(([name]) => !hidden.has(name))), key = canonical(see), old = known.get(key)
    if (old !== undefined) return old
    known.set(key, views.length)
    return views.push(see) - 1
  }
  const lists = forms.map((map) => {
    const graph = graphOf(map), hidden = new Set([...map.head.hidden ?? [], ...stepped.notObserved ?? []])
    // No order of a run uses a step more often than the scenario has it. Past that the map is cut off, and says so.
    const at = new Map([[map.start, 0]]), nodes: Node[] = [], left = steps.map((step) => Math.max(names.filter((n) => n === step).length, 1)), seen = new Set<string>()
    const nodeOf = (key: string) => { if (!at.has(key)) at.set(key, at.size); return at.get(key)! }
    const queue = [{ key: map.start, left }]
    for (const { key, left } of queue) {
      const id = `${nodeOf(key)} ${left.join(',')}`, results = map.next.get(key)!
      if (seen.has(id)) continue
      seen.add(id)
      const node = nodes[nodeOf(key)] ??= { view: viewOf(map.states.get(key)!, hidden), breaks: graph.breaks(key), next: Object.fromEntries(steps.filter((s) => results.get(s)!.some((r) => r.accepted || r.bound !== undefined)).map((s) => [s, 'edge'])) }
      steps.forEach((step, i) => {
        const to = results.get(step)!
        if (!left[i] || !to[0]!.accepted) return
        node.next[step] = to.map((r) => { queue.push({ key: r.to, left: left.with(i, left[i]! - 1) }); return nodeOf(r.to) })
      })
    }
    return nodes
  })
  const texts = lists.map((l) => JSON.stringify(l))
  return {
    id: scenario.id, title: scenario.title, steps: scenario.steps.map((s) => ({ step: s.step, planned: s.result })),
    rules: [...new Set(scenario.expected.flatMap((e) => e.rule ?? []))],
    assumes: doc.assumptions.filter((a) => scenario.guards?.includes(a.id)).map((a) => a.text),
    views, forms: lists.filter((_, i) => texts.indexOf(texts[i]!) === i),
  }
}
