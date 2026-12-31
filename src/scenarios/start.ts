/** The ordinary steps a scenario begins with, told as one sentence: where things stand once they are done. */
import type { MapDoc } from '../contract.ts'
import type { TransitionMap } from '../bind/transitions.ts'
import type { Scenario } from './index.ts'
import type { ScenarioWords } from './words.ts'

/** How many of the scenario's steps its `start` stands for. */
export const ordinaryStart = (s: Pick<Scenario, 'start'>) => (s.start ? s.start.before.split(' > ').length : 0)

/**
 * The steps before anything special: no fault, no repeat, nothing refused or without effect. The last `keep` steps
 * always stay, they are what the scenario is about.
 */
export function headOf(steps: { step: string; plain: boolean }[], doc: MapDoc, keep = 2): string[] {
  const seen = new Set<string>(), normal = new Set(doc.steps.filter((s) => s.kind === 'normal').map((s) => s.id))
  let n = 0
  while (n < steps.length - keep && steps[n]!.plain && normal.has(steps[n]!.step) && !seen.has(steps[n]!.step)) seen.add(steps[n++]!.step)
  return [...seen]
}

/** Only words of the map: the names it gives to what has changed since the start, or else the steps themselves. */
export function sayStart(steps: string[], map: TransitionMap, doc: MapDoc, w: ScenarioWords): string {
  let at: string | undefined = map.start
  for (const step of steps) {
    const to: { accepted: boolean; to: string }[] = (at === undefined ? undefined : map.next.get(at)?.get(step)) ?? []
    // With more than one result nobody can say where things stand.
    at = to.length === 1 && to[0]!.accepted ? to[0]!.to : undefined
  }
  const first = map.head.start, now = at === undefined ? {} : map.states.get(at)!, hidden = new Set(map.head.hidden ?? [])
  const facts = Object.entries(now).flatMap(([name, value]) => {
    const field = doc.fields?.[name]
    if (!field || hidden.has(name) || value === first[name]) return []
    if (value === true) return [field.label]
    const said = field.values?.[String(value)]
    return said ? [`${field.label}: ${said}`] : []
  })
  if (facts.length) return w.startState(facts.join('; '))
  return w.startAfter(steps.map((id) => doc.steps.find((s) => s.id === id)?.label ?? id).join('; '))
}
