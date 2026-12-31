/**
 * The exported map: one JSON object per line.
 *
 *   {"type":"head","schema":1,"mapHash":"…","start":{…},"steps":["buy","cancel"],"hidden":["ghost"]}
 *   {"from":{…},"step":"buy","accepted":true,"to":{…}}
 *   {"from":{…},"step":"cancel","accepted":false,"to":{…same as from…}}
 *   {"type":"end","transitions":2}
 *
 * Every visited state has a line for every step, refused ones too. Several accepted lines with the
 * same `from` and `step` mean the map allows any of those results. A refused line may carry
 * `"bound":"name"`: there the map ran out of room, which says nothing about the code, so it is not
 * replayed. An accepted line may name the rules broken in `to` (`"breaks":["paid_once"]`) and the
 * conditional rules whose condition holds there (`"when":[…]`), and say that no work is open there
 * (`"done":true`; for the start it stands in the head). The replay ignores these; the test scenarios
 * are chosen by them.
 */
import { canonical, CannotCompare, type State, type Value } from './types.ts'

export type Transition = { from: State; step: string; accepted: boolean; to: State; bound?: string }
export type Head = { schema: 1; mapHash: string; start: State; steps: string[]; hidden?: string[]; /** Whether no work is open at the start. */ done?: boolean }
export type Expected = { accepted: boolean; to: string; bound?: string }
export type TransitionMap = {
  head: Head
  start: string
  states: Map<string, State>
  /** state key, then step, then every result the map allows */
  next: Map<string, Map<string, Expected[]>>
  /** Lines that can be replayed, and lines that only say where the map ends. */
  transitions: number
  atBound: number
  /** Per state key: rules broken there, and conditional rules whose condition holds there. `done`: no work is open. Only states that have any of these. */
  marks?: Map<string, { breaks: string[]; when: string[]; done: boolean }>
}

/** What the scenarios, the questions and the recipes ask a map for. The engine can hand this out without writing every refusal down. */
export type Row = { get(step: string): Expected[] | undefined }
export type ReadMap = Omit<TransitionMap, 'next'> & { next: ReadonlyMap<string, Row> }

const isState = (v: unknown): v is State => typeof v === 'object' && v !== null && !Array.isArray(v)

const parsed = new WeakMap<object, TransitionMap>()

/** The same export is needed by every part of a comparison and is large, so its lines are read once. Each caller gets a head of its own to change. */
export function parseTransitions(text: string | readonly string[]): TransitionMap {
  if (typeof text === 'string') return parseLines(text)
  const map = parsed.get(text) ?? parseLines(text)
  parsed.set(text, map)
  return { ...map, head: { ...map.head } }
}

function parseLines(text: string | readonly string[]): TransitionMap {
  const rows = (typeof text === 'string' ? text.split('\n') : text).map((line, i) => ({ line: line.trim(), at: i + 1 })).filter((r) => r.line !== '')
  const fail = (at: number, why: string): never => { throw new CannotCompare(`transitions line ${at}: ${why}`) }
  const parse = ({ line, at }: { line: string; at: number }) => {
    try { return { at, row: JSON.parse(line) as Record<string, unknown> } } catch { return fail(at, 'not valid JSON') }
  }
  // One line at a time below: a large map does not fit in memory with every line parsed.
  const top = rows.shift(), bottom = rows.pop(), first = top && parse(top), last = bottom && parse(bottom)
  if (first?.row.type !== 'head' || first.row.schema !== 1) throw new CannotCompare('transitions: the first line must be a head line with schema 1')
  if (last?.row.type !== 'end') throw new CannotCompare('transitions: no end line, the export is cut short')
  if (last.row.transitions !== rows.length) throw new CannotCompare(`transitions: the end line promises ${last.row.transitions}, the file has ${rows.length}`)
  const head = first.row as unknown as Head
  if (typeof head.mapHash !== 'string' || !isState(head.start) || !Array.isArray(head.steps)) fail(first.at, 'head needs mapHash, start and steps')
  for (const key of head.hidden ?? []) if (!(key in head.start)) fail(first.at, `hidden name "${key}" is not in the state`)

  const start = canonical(head.start)
  const map: TransitionMap = { head, start, states: new Map([[start, head.start]]), next: new Map(), transitions: 0, atBound: 0, marks: new Map() }
  // Every state is kept once, however many lines name it.
  const names = new Map([[start, start]])
  const keep = (state: State) => {
    const key = canonical(state), old = names.get(key)
    if (old !== undefined) return old
    names.set(key, key); map.states.set(key, state)
    return key
  }
  for (const line of rows) {
    const { row, at } = parse(line)
    const { from, step, accepted, to, bound } = row
    if (!isState(from) || !isState(to) || typeof step !== 'string' || typeof accepted !== 'boolean') return fail(at, 'needs from, step, accepted and to')
    if (!head.steps.includes(step)) fail(at, `step "${step}" is not in the head line`)
    const a = keep(from), b = keep(to), ids = (v: unknown) => (Array.isArray(v) ? v.map(String) : [])
    if (row.breaks || row.when || row.done) map.marks!.set(b, { breaks: ids(row.breaks), when: ids(row.when), done: row.done === true })
    if (!accepted && a !== b) fail(at, 'a refused step must leave the state as it was')
    if (bound !== undefined && (accepted || typeof bound !== 'string')) fail(at, 'only a refused step can be at a bound')
    if (bound === undefined) map.transitions++; else map.atBound++
    const steps = map.next.get(a) ?? new Map<string, Expected[]>()
    map.next.set(a, steps)
    const results = steps.get(step) ?? []
    if (results.some((r) => r.accepted === accepted && r.to === b)) fail(at, 'the same transition appears twice')
    if (results.some((r) => r.accepted !== accepted)) fail(at, `step "${step}" is both accepted and refused in one state`)
    steps.set(step, [...results, { accepted, to: b, ...(typeof bound === 'string' ? { bound } : {}) }])
  }
  for (const [key, state] of map.states) {
    for (const step of head.steps) {
      if (!map.next.get(key)?.has(step)) throw new CannotCompare(`transitions: state ${JSON.stringify(state)} has no line for step "${step}"`)
    }
  }
  const seen = new Set([start])
  for (const key of seen) for (const results of map.next.get(key)!.values()) for (const r of results) seen.add(r.to)
  if (seen.size !== map.states.size) throw new CannotCompare(`transitions: ${map.states.size - seen.size} state(s) cannot be reached from the start`)
  return map
}

/**
 * `when`: the call is only made in states with these values. A map also refuses a step because the
 * actor stands elsewhere ("request A already answered"); that is not a refusal by the code.
 */
export type When = Record<string, Value | { anyOf: Value[] }>
export type CallSpec = string[] | { steps: string[]; when?: When }
export type Call = { name: string; steps: string[]; when: When }

export function meets(state: State, when: When): boolean {
  return Object.entries(when).every(([name, want]) => {
    if (!(name in state)) throw new CannotCompare(`"when" asks for "${name}", which is not in the state`)
    const values = want !== null && typeof want === 'object' && !Array.isArray(want) && 'anyOf' in want ? want.anyOf as Value[] : [want as Value]
    return values.some((v) => canonical(v) === canonical(state[name]))
  })
}

/**
 * One request of the real code may be several steps of the map (check, then write). `calls` names
 * those; a step in no call is a call by itself, unless `skip` names it (a crash, a person at work). The result is a map whose steps are whole calls, run
 * one after another. `shows` lists, per "state newline call", the original transitions it runs through.
 */
export function wholeCalls(map: TransitionMap, specs: Record<string, CallSpec> = {}, skip: string[] = []): { map: TransitionMap; calls: Call[]; shows: Map<string, string[]>; leftOut: Map<string, number> } {
  const calls = Object.entries(specs).map(([name, c]): Call => (Array.isArray(c) ? { name, steps: c, when: {} } : { name, steps: c.steps, when: c.when ?? {} }))
  const grouped = new Set([...calls.flatMap((c) => c.steps), ...skip])
  for (const step of grouped) if (!map.head.steps.includes(step)) throw new CannotCompare(`call uses unknown step "${step}"`)
  for (const c of calls) {
    if (c.steps.length === 0) throw new CannotCompare(`call "${c.name}" has no steps`)
    meets(map.head.start, c.when)
  }
  const list: Call[] = [
    ...calls,
    ...map.head.steps.filter((s) => !grouped.has(s)).map((s) => ({ name: s, steps: [s], when: {} })),
  ]
  const shows = new Map<string, string[]>()
  const next: TransitionMap['next'] = new Map()
  const states = new Map([[map.start, map.head.start]])
  let transitions = 0
  const leftOut = new Map<string, number>()
  for (const [key] of states) {
    const row = new Map<string, Expected[]>()
    next.set(key, row)
    for (const call of list) {
      if (!meets(states.get(key)!, call.when)) { leftOut.set(call.name, (leftOut.get(call.name) ?? 0) + 1); continue }
      // Follow the steps in order. A refused step is skipped: that is a request that stopped early.
      const used: string[] = []
      let atBound = false
      let ends: Expected[] = [{ accepted: true, to: key }]
      for (const step of call.steps) {
        ends = ends.flatMap((end) => map.next.get(end.to)!.get(step)!.map((r) => {
          if (r.bound !== undefined) atBound = true
          used.push(`${end.to}\n${step}\n${r.to}`)
          return { accepted: end.accepted && r.accepted, to: r.to }
        }))
      }
      if (atBound) continue // the map cannot say what the whole call does
      const unique = [...new Map(ends.map((e) => [`${e.accepted} ${e.to}`, e])).values()]
      row.set(call.name, unique)
      shows.set(`${key}\n${call.name}`, used)
      transitions += unique.length
      for (const e of unique) states.set(e.to, map.states.get(e.to)!)
    }
  }
  return {
    map: { head: { ...map.head, steps: list.map((c) => c.name) }, start: map.start, states, next, transitions, atBound: map.atBound },
    calls: list, shows, leftOut,
  }
}
