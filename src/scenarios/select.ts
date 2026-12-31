/**
 * Which orders of steps are worth a test: every step, every pair or every triple of steps in a row, in few
 * and short scenarios. Pure: reads the exported map, touches no file and no process.
 *
 * Targets, each up to `level` steps long:
 *   a>b        b right after a, on a way that breaks no rule
 *   a>!b       b was possible a moment ago, and a has just ended that
 *   a>b#rule   b right after a breaks the rule, which nothing had broken before
 *
 * A map also refuses a step because its actor stands elsewhere, which nobody can try. So a refusal counts
 * only if the step was possible one step earlier and either the same step repeats or another actor came in
 * between; and only for normal steps, because a fault is not something the code could refuse.
 *
 * A scenario ends where a rule breaks. What the map can do only after that is counted (`afterBreak`), not tried.
 */
import type { MapDoc } from '../contract.ts'
import type { ReadMap } from '../bind/transitions.ts'
import { roomKeeper } from '../room.ts'

export const LEVELS = ['step', 'pair', 'triple'] as const
export type Level = typeof LEVELS[number]

export type Edge = { step: string; to: string; unclear: boolean }
export type Graph = {
  start: string
  edges: Map<string, Edge[]>
  /** Steps the map refuses in a state, in the order the map lists them. Worked out when asked: kept, they would be nearly the whole map. */
  refused(key: string): string[]
  refuses(key: string, step: string): boolean
  /** Rules broken in a state, `stuck` among them where the work can never be finished any more. */
  breaks(key: string): string[]
  when(key: string): string[]
}

export type Way = {
  steps: string[]
  /** Tried at the end, and refused by the map there. */
  refused?: string
  /** Rules broken at the end. */
  breaks: string[]
  /** Conditional rules whose condition held somewhere on the way. */
  when: string[]
  /** The map allows more than one result for some step here, so a tester may end up elsewhere. */
  unclear: boolean
  covers: string[]
}
export function graphOf(map: ReadMap): Graph {
  const edges = new Map<string, Edge[]>(), back = new Map<string, string[]>(), full: string[] = []
  const look = roomKeeper('the list of steps of this map')
  for (const [key, row] of map.next) {
    look()
    const go: Edge[] = []
    for (const step of map.head.steps) {
      const results = row.get(step) ?? []
      for (const r of results) if (r.accepted) go.push({ step, to: r.to, unclear: results.length > 1 }); else if (r.bound !== undefined) full.push(key)
    }
    edges.set(key, go.slice())
    for (const e of go) { const list = back.get(e.to); if (list) list.push(key); else back.set(e.to, [key]) }
  }
  // Walked backwards from finished work. Where the map ran out of room it cannot say that the work is stuck.
  const hopeful = new Set([...full, ...(map.head.done ? [map.start] : []), ...[...map.marks ?? []].filter(([, m]) => m.done).map(([key]) => key)])
  for (const key of hopeful) for (const from of back.get(key) ?? []) hopeful.add(from)
  const says = map.head.done !== undefined, refuses = (key: string, step: string) => { const r = map.next.get(key)!.get(step)?.[0]; return r !== undefined && !r.accepted && r.bound === undefined }
  return {
    start: map.start, edges, when: (key) => map.marks?.get(key)?.when ?? [],
    refuses, refused: (key) => map.head.steps.filter((step) => refuses(key, step)),
    breaks: (key) => { const rules = map.marks?.get(key)?.breaks ?? []; return says && !hopeful.has(key) ? [...rules, 'stuck'] : rules },
  }
}

type Walk = Way & { rank: number }

/** Every run of up to `size` steps that ends the list. */
const endings = (steps: string[], size: number) => Array.from({ length: Math.min(size, steps.length) }, (_, i) => steps.slice(steps.length - 1 - i).join('>'))

/** What a way covers, read off its steps alone. */
export function targetsOf(way: Pick<Way, 'steps' | 'refused' | 'breaks'>, size: number): string[] {
  const out = new Set<string>()
  way.steps.forEach((_, i) => {
    const last = i === way.steps.length - 1
    for (const run of endings(way.steps.slice(0, i + 1), size)) {
      if (last && way.breaks.length) for (const rule of way.breaks) out.add(`${run}#${rule}`)
      else out.add(run)
    }
  })
  if (way.refused !== undefined) for (const run of endings([...way.steps, `!${way.refused}`], size)) out.add(run)
  return [...out]
}

export function selectWays(map: ReadMap, doc: MapDoc, level: Level): { ways: Way[]; /** How many of the first ways are the shortest to a broken rule. */ breaking: number; targets: string[]; afterBreak: number; neverPossible: string[] } {
  const size = LEVELS.indexOf(level) + 1, about = new Map(doc.steps.map((s) => [s.id, s]))
  const { edges, refused, breaks: breaksAt, when: whenAt } = graphOf(map)

  /** Shortest ways from the start; with `clean`, only through states that break nothing. */
  type From = { at: string; edge: Edge } | null
  const reach = (clean: boolean) => {
    const from = new Map<string, From>([[map.start, null]])
    for (const at of from.keys()) for (const edge of edges.get(at)!) if (!from.has(edge.to) && !(clean && breaksAt(edge.to).length)) from.set(edge.to, { at, edge })
    return from
  }
  const back = (from: Map<string, From>, to: string) => {
    const out: Edge[] = []
    for (let f = from.get(to); f; f = from.get(f.at)) out.unshift(f.edge)
    return out
  }

  /** Is trying `step` again, right after `edge` left `before`, something a person can test? */
  const lateOrAgain = (before: string, edge: Edge, step: string) => about.get(step)?.kind === 'normal' && edges.get(before)!.some((e) => e.step === step)
    && (edge.step === step || about.get(edge.step)?.actor !== about.get(step)?.actor)

  /** Calls `see` for every run of up to `size` steps from these states, in an order that meets the shortest way first. */
  const runs = (starts: Iterable<string>, pastBreaks: boolean, see: (start: string, run: Edge[], refused: string | undefined, targets: string[]) => void) => {
    const go = (start: string, before: string, run: Edge[]) => {
      for (const edge of edges.get(before)!) {
        const now = [...run, edge], ids = now.map((e) => e.step).join('>'), bad = breaksAt(edge.to)
        const stops = !pastBreaks && bad.length > 0
        see(start, now, undefined, stops ? bad.map((r) => `${ids}#${r}`) : [ids])
        if (stops) continue
        for (const step of refused(edge.to)) {
          if (!lateOrAgain(before, edge, step)) continue
          const targets = [...(now.length === 1 ? [`!${step}`] : []), ...(now.length < size ? [`${ids}>!${step}`] : [])]
          if (targets.length) see(start, now, step, targets)
        }
        if (now.length < size) go(start, edge.to, now)
      }
    }
    for (const start of starts) go(start, start, [])
  }

  const clean = reach(true), all = reach(false)
  // One candidate per target: the shortest way that reaches it.
  const best = new Map<string, { run: Edge[]; start: string; refused?: string }>()
  runs(clean.keys(), false, (start, run, no, targets) => {
    for (const t of targets) {
      const old = best.get(t)
      if (!old || depth(clean, start) + run.length < depth(clean, old.start) + old.run.length) best.set(t, { run, start, ...(no === undefined ? {} : { refused: no }) })
    }
  })
  const reachedPast = new Set<string>()
  if (all.size > clean.size) {
    const known = new Set([...best.keys()].map((t) => t.split('#')[0]!))
    runs(all.keys(), true, (_s, _r, _n, targets) => { for (const t of targets) if (!known.has(t)) reachedPast.add(t) })
  }

  const describe = (path: Edge[], no?: string): Way => {
    const states = path.map((e) => e.to), way = { steps: path.map((e) => e.step), breaks: breaksAt(states.at(-1)!), ...(no === undefined ? {} : { refused: no }) }
    return { ...way, when: [...new Set(states.flatMap(whenAt))], unclear: path.some((e) => e.unclear), covers: targetsOf(way, size) }
  }
  const byText = new Map<string, Way>()
  const add = (way: Way) => { const key = `${way.steps.join('>')}>!${way.refused ?? ''}`; if (!byText.has(key)) byText.set(key, way) }
  for (const b of best.values()) add(describe([...back(clean, b.start), ...b.run], b.refused))
  // A rule that breaks only after another one did.
  const direct = new Set([...best.keys()].flatMap((t) => t.split('#')[1] ?? []))
  for (const key of all.keys()) for (const rule of breaksAt(key)) {
    if (direct.has(rule)) continue
    direct.add(rule)
    const way = describe(back(all, key)), target = `${way.steps.at(-1)}#${rule}`
    add({ ...way, breaks: [rule], covers: [target] })
    best.set(target, { run: [], start: key })
  }

  // Broken rules first, each by its shortest way; then what goes wrong; then the rest.
  const walks: Walk[] = [...byText.values()].map((way) => ({ ...way, rank: way.breaks.length ? 1 : trouble(way, about).length ? 2 : 3 }))
  for (const rule of [...doc.rules.map((r) => r.id), 'stuck']) {
    const own = walks.filter((w) => w.breaks.includes(rule)).sort((a, b) => a.steps.length - b.steps.length)[0]
    if (own) own.rank = 0
  }
  const order = prune(choose(walks))
  const possible = new Set([...edges.values()].flatMap((list) => list.map((e) => e.step)))
  return {
    ways: order.map(({ rank: _, ...way }): Way => way), breaking: order.filter((w) => w.rank === 0).length,
    targets: [...best.keys()], afterBreak: reachedPast.size, neverPossible: map.head.steps.filter((s) => !possible.has(s)),
  }
}

const depths = new WeakMap<object, Map<string, number>>()
function depth(from: Map<string, { at: string } | null>, key: string): number {
  let known = depths.get(from)
  // The map lists a state after the one it was reached from.
  if (!known) { known = new Map(); for (const [k, f] of from) known.set(k, f ? known.get(f.at)! + 1 : 0); depths.set(from, known) }
  return known.get(key)!
}

export type Trouble = { kind: 'fault' | 'repeat' | 'late'; step: string; after?: string }
/** What goes wrong on a way: something dies or is slow, a step comes twice, a step comes too late. */
export function trouble(way: Pick<Way, 'steps' | 'refused'>, about: Map<string, MapDoc['steps'][number]>): Trouble[] {
  const out: Trouble[] = [], seen = new Set<string>()
  for (const step of [...way.steps, ...(way.refused === undefined ? [] : [way.refused])]) {
    if (about.get(step)?.kind === 'fault') out.push({ kind: 'fault', step })
    else if (seen.has(step)) out.push({ kind: 'repeat', step })
    seen.add(step)
  }
  if (way.refused !== undefined && !out.some((t) => t.kind === 'repeat' && t.step === way.refused)) out.push({ kind: 'late', step: way.refused, after: way.steps.at(-1)! })
  return out
}

/** Greedy: within a rank, always the way that adds most new targets, the shorter one if equal. */
function choose(walks: Walk[]): Walk[] {
  const gain = walks.map((w) => w.covers.length), has = new Map<string, number[]>(), done = new Set<string>(), taken = new Set<number>(), out: Walk[] = []
  walks.forEach((w, i) => { for (const t of w.covers) has.set(t, [...(has.get(t) ?? []), i]) })
  for (const rank of [0, 1, 2, 3]) {
    for (;;) {
      let pick = -1
      walks.forEach((w, i) => {
        // The shortest way to a broken rule is always worth its place.
        if (w.rank !== rank || taken.has(i) || (gain[i] === 0 && rank > 0)) return
        if (pick < 0 || gain[i]! > gain[pick]! || (gain[i] === gain[pick] && w.steps.length < walks[pick]!.steps.length)) pick = i
      })
      if (pick < 0) break
      taken.add(pick)
      out.push(walks[pick]!)
      for (const t of walks[pick]!.covers) if (!done.has(t)) { done.add(t); for (const i of has.get(t)!) gain[i]!-- }
    }
  }
  return out
}

/** Leaves out what the others cover together, the last chosen first. This also removes every way that only begins another one. */
function prune(walks: Walk[]): Walk[] {
  const times = new Map<string, number>()
  for (const w of walks) for (const t of w.covers) times.set(t, (times.get(t) ?? 0) + 1)
  return walks.toReversed().filter((w) => {
    if (w.rank === 0 || w.covers.some((t) => times.get(t) === 1)) return true
    for (const t of w.covers) times.set(t, times.get(t)! - 1)
    return false
  }).toReversed()
}
