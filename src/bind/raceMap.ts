/** Does the map know what the race did? A real result the map cannot produce means the map is wrong. */
import type { RaceResult } from './race.ts'
import type { TransitionMap } from './transitions.ts'
import { canonical, CannotCompare, type State } from './types.ts'

export type RaceFit = { fits: boolean; actual: State; allowed: State[] }

/**
 * Plays the steps of both calls in every order from the state the race started in and collects the
 * final states. A refused step waits as long as the other call can still move, and is skipped after.
 */
export function raceFitsMap(map: TransitionMap, a: string[], b: string[], result: RaceResult, notObserved: string[] = []): RaceFit {
  if (!result.start || !result.end) throw new CannotCompare('the race did not finish, so there is nothing to compare')
  for (const step of [...a, ...b]) if (!map.head.steps.includes(step)) throw new CannotCompare(`unknown step "${step}"`)
  const hidden = new Set([...map.head.hidden ?? [], ...notObserved])
  const show = (key: string) => Object.fromEntries(Object.entries(map.states.get(key)!).filter(([k]) => !hidden.has(k)))
  // Several states can look alike from outside. Only those where both calls can begin are meant.
  const begins = (key: string, step: string) => map.next.get(key)!.get(step)!.some((r) => r.accepted)
  const starts = [...map.states.keys()].filter((k) => canonical(show(k)) === canonical(result.start) && begins(k, a[0]!) && begins(k, b[0]!))
  if (starts.length === 0) throw new CannotCompare('the map has no state like the start of the race in which both calls can begin')

  const todo = starts.map((key) => ({ key, i: 0, j: 0 })), seen = new Set<string>(), ends = new Map<string, State>()
  for (const { key, i, j } of todo) {
    const id = `${i} ${j} ${key}`
    if (seen.has(id)) continue
    seen.add(id)
    if (i === a.length && j === b.length) { ends.set(canonical(show(key)), show(key)); continue }
    const move = (step: string | undefined, next: { i: number; j: number }): boolean => {
      if (step === undefined) return false
      const results = map.next.get(key)!.get(step)!
      if (results.some((r) => r.bound !== undefined)) throw new CannotCompare(`the map ends at its bound "${results[0]!.bound}" during this race`)
      for (const r of results) if (r.accepted) todo.push({ key: r.to, ...next })
      return results[0]!.accepted
    }
    const movedA = move(a[i], { i: i + 1, j }), movedB = move(b[j], { i, j: j + 1 })
    if (!movedA && !movedB) {
      if (i < a.length) todo.push({ key, i: i + 1, j })
      if (j < b.length) todo.push({ key, i, j: j + 1 })
    }
  }
  return { fits: ends.has(canonical(result.end)), actual: result.end, allowed: [...ends.values()] }
}
