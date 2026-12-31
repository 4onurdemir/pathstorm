/** Everything a map allows and refuses, for replaying it on real code and for comparing two variants. */
import type { MapDoc, StateView } from '../contract.ts'
import { roomKeeper } from '../room.ts'
import type { ProgramRun } from './program.ts'

export const canonical = (s: StateView) => JSON.stringify(Object.keys(s).sort().map((k) => [k, s[k]]))

export function oneRoot(run: ProgramRun): ProgramRun['states'][number] {
  const roots = run.states.filter((s) => s.parent === null)
  if (roots.length !== 1) throw new Error(`replaying on real code needs exactly one start state, this map has ${roots.length}. Keep one and make the others reachable from it by a step`)
  return roots[0]!
}
export const hiddenDifference = (state: StateView, step: string) => new Error(`show() hides a difference: in ${JSON.stringify(state)} step "${step}" is sometimes possible and sometimes not. Show the field that decides it.`)

/**
 * One line per shown state, step and result, in the format src/bind/transitions.ts reads. A line with
 * `bound` was not refused by the code's logic; the map ran out of room there, so it must not be replayed.
 * An accepted line names the rules broken in the state it leads to (`breaks`) and the conditional rules whose
 * condition holds there (`when`), if there are any, and says so if all work is finished there (`done`); states
 * that look the same share what they name.
 * The lines stay apart: joined, a large map is longer than a string can be.
 */
export function transitionLines(run: ProgramRun, mapHash: string): string[] {
  const look = roomKeeper('the list of all transitions of this map'), declared = run.declared!, byId = new Map(run.states.map((s) => [s.id, s]))
  const root = oneRoot(run)
  type Row = { from: StateView; step: string; accepted: boolean; to: StateView; bound?: string; breaks?: string[]; when?: string[]; done?: true }
  const rows = new Map<string, Map<string, Row>>()
  const marks = new Map<string, { breaks: Set<string>; when: Set<string>; done: boolean }>()
  for (const s of run.states) {
    look()
    const key = canonical(s.state), m = marks.get(key) ?? { breaks: new Set(), when: new Set(), done: false }
    marks.set(key, m)
    for (const id of s.bad) m.breaks.add(id)
    for (const id of s.when) m.when.add(id)
    if (s.done) m.done = true
  }
  const named = (to: StateView) => { const m = marks.get(canonical(to))!; return { ...(m.breaks.size ? { breaks: [...m.breaks] } : {}), ...(m.when.size ? { when: [...m.when] } : {}), ...(m.done ? { done: true as const } : {}) } }
  for (const s of run.states) {
    s.moves.forEach((move, i) => {
      const step = declared.steps[i], key = `${canonical(s.state)} ${step}`
      const row: Row = typeof move === 'number' ? { from: s.state, step, accepted: true, to: byId.get(move)!.state, ...named(byId.get(move)!.state) }
        : { from: s.state, step, accepted: false, to: s.state, ...(typeof move === 'string' ? { bound: move } : {}) }
      const group = rows.get(key) ?? new Map<string, Row>()
      group.set(`${row.accepted} ${row.bound ?? ''} ${canonical(row.to)}`, row)
      rows.set(key, group)
      look()
    })
  }
  const lines = ['']
  for (const group of rows.values()) {
    let list = [...group.values()]
    if (list.some((r) => !r.bound)) list = list.filter((r) => !r.bound)
    if (list.some((r) => r.accepted) && list.some((r) => !r.accepted)) throw hiddenDifference(list[0].from, list[0].step)
    for (const row of list) { lines.push(JSON.stringify(row)); look() }
  }
  const head = { type: 'head', schema: 1, mapHash, start: root.state, steps: declared.steps, hidden: declared.hidden, done: root.done }
  lines[0] = JSON.stringify(head)
  lines.push(JSON.stringify({ type: 'end', transitions: lines.length - 1 }))
  return lines
}

/** Steps that became possible, or impossible, in states both variants know. */
export function compareVariants(doc: MapDoc, before: ProgramRun, after: ProgramRun): { newlyAllowed: string[]; newlyRefused: string[] } {
  const read = (run: ProgramRun) => {
    const at = new Map<string, { possible: boolean[]; path: string[] }>()
    const paths = new Map<number, string[]>()
    for (const s of run.states) {
      const path = s.parent === null ? [] : [...paths.get(s.parent)!, s.step!]
      paths.set(s.id, path)
      const key = canonical(s.state), old = at.get(key)
      const possible = s.moves.map((m, i) => (typeof m === 'number' && m !== s.id) || (old?.possible[i] ?? false))
      at.set(key, { possible, path: old?.path ?? path })
    }
    return at
  }
  const a = read(before), b = read(after), steps = after.declared!.steps
  const describe = (from: typeof a, to: typeof a) => steps.flatMap((id, i) => {
    let count = 0, first: string[] | null = null
    for (const [key, now] of to) {
      const then = from.get(key)
      if (then && now.possible[i] && !then.possible[i]) { count += 1; if (!first || now.path.length < first.length) first = now.path }
    }
    if (!first) return []
    const label = doc.steps.find((s) => s.id === id)?.label ?? id
    return [`${id} (${label}): ${count} state${count === 1 ? '' : 's'}, first after ${first.length === 0 ? 'the start' : first.join(', ')}`]
  })
  return { newlyAllowed: describe(a, b), newlyRefused: describe(b, a) }
}
