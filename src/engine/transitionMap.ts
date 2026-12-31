/**
 * The same map as `transitionLines` read back by src/bind/transitions.ts, built without the text in between.
 * A map of 40,000 states and 50 steps has two million lines of a kilobyte each, nearly all of them refusals.
 * Here a refusal is not stored at all: a row holds only what is possible, and what the map ran out of room for.
 */
import type { Expected, ReadMap, Row } from '../bind/transitions.ts'
import { roomKeeper } from '../room.ts'
import type { ProgramRun } from './program.ts'
import { canonical, hiddenDifference, oneRoot } from './transitions.ts'

const same = (a: Expected, b: Expected) => a.to === b.to && a.bound === b.bound && a.accepted === b.accepted

/** Two or three possible steps out of fifty: a plain list is smaller than a Map and as fast. */
class Possible implements Row {
  key: string; steps: string[]; results: Expected[][]; known: Set<string>
  // Copies: a list that was grown keeps room for sixteen more, and here are hundreds of thousands of them.
  constructor(key: string, known: Set<string>, steps: string[], results: Expected[][]) { this.key = key; this.known = known; this.steps = steps.slice(); this.results = results.map((r) => r.slice()) }
  get(step: string): Expected[] | undefined {
    const i = this.steps.indexOf(step)
    return i >= 0 ? this.results[i] : this.known.has(step) ? [{ accepted: false, to: this.key }] : undefined
  }
}

export function transitionMap(run: ProgramRun, mapHash: string): ReadMap {
  const look = roomKeeper('this map'), declared = run.declared!, root = oneRoot(run), known = new Set(declared.steps)
  // States that look the same are one state. Its key is a short number; nobody reads anything else out of a key.
  // What a state breaks is told by the steps that lead to it, so the start says nothing until something leads back.
  const entered = new Set(run.states.flatMap((s) => s.moves.filter((m) => typeof m === 'number')))
  const names = new Map<string, string>(), keys = new Map<number, string>(), states: ReadMap['states'] = new Map(), marks: NonNullable<ReadMap['marks']> = new Map()
  for (const s of run.states) {
    look()
    const text = canonical(s.state)
    let key = names.get(text)
    if (key === undefined) { key = String(names.size); names.set(text, key); states.set(key, s.state) }
    keys.set(s.id, key)
    if (s.bad.length === 0 && s.when.length === 0 && !s.done) continue
    const m = marks.get(key) ?? { breaks: [], when: [], done: false }
    marks.set(key, m)
    for (const id of s.bad) if (!m.breaks.includes(id)) m.breaks.push(id)
    for (const id of s.when) if (!m.when.includes(id)) m.when.push(id)
    if (s.done) m.done = true
  }
  const led = new Set([...entered].map((id) => keys.get(id as number)))
  for (const key of [...marks.keys()]) if (!led.has(key)) marks.delete(key)

  const own = new Map<string, (Expected[] | undefined)[]>(), no = new Map<string, Set<number>>()
  for (const s of run.states) {
    look()
    const from = keys.get(s.id)!, row = own.get(from) ?? [], refused = no.get(from) ?? new Set<number>()
    own.set(from, row); no.set(from, refused)
    s.moves.forEach((move, i) => {
      if (typeof move !== 'number' && typeof move !== 'string') { refused.add(i); return }
      const now: Expected = typeof move === 'number' ? { accepted: true, to: keys.get(move)! } : { accepted: false, to: from, bound: move }, list = row[i] ??= []
      if (!list.some((r) => same(r, now))) list.push(now)
    })
  }
  let transitions = 0, atBound = 0
  const next = new Map<string, Row>()
  for (const [key, row] of own) {
    look()
    own.delete(key)
    const steps: string[] = [], results: Expected[][] = []
    row.forEach((all, i) => {
      if (!all) return
      // Where a look-alike state has an answer, "no room" says nothing.
      const list = no.get(key)!.has(i) || all.some((r) => r.bound === undefined) ? all.filter((r) => r.bound === undefined) : all
      if (list.length && no.get(key)!.has(i)) throw hiddenDifference(states.get(key)! as never, declared.steps[i]!)
      if (list.length === 0) return
      steps.push(declared.steps[i]!); results.push(list)
      if (list[0]!.bound === undefined) transitions += list.length; else atBound += list.length
    })
    transitions += declared.steps.length - steps.length
    next.set(key, new Possible(key, known, steps, results))
  }
  return {
    head: { schema: 1, mapHash, start: root.state, steps: declared.steps, hidden: declared.hidden, done: root.done },
    start: keys.get(root.id)!, states, next, transitions, atBound, marks,
  }
}
