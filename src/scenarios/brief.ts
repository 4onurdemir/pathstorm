/**
 * What the engine found, for the agent that asked: orders by their step ids, no sentences and no list to hand on.
 * The agent writes the scenarios, or compares the orders with the records of what happened. Pure.
 */
import type { MapDoc, StateView } from '../contract.ts'
import type { ReadMap } from '../bind/transitions.ts'
import { makeQuestions, questionWords } from '../questions/index.ts'
import type { Variant } from './guards.ts'
import { makeScenarios, type Level } from './index.ts'
import type { ScenarioWords } from './words.ts'

/** `leaves`: what the map shows at the end and did not show at the start. Records of a real case can be held against it. */
export type Order = { rule: string; order: string[]; leaves: StateView }
export type Brief = {
  /** The map was too large to be read whole: only the shortest order for each broken rule is here. Says why and what to do. */
  partial?: string
  /** Orders that break a rule on the map as it is, for each rule the shortest first. */
  breaks: Order[]
  /** Orders that break it only without this protection or assumption. */
  without: (Order & { missing: string })[]
  /** Moments no rule speaks about: the last step comes too late, again, or ends the work. Missing if only one rule was asked for. */
  undecided?: { order: string[] }[]
  /** How many were left out of each part. */
  more: { breaks: number; without: number; undecided: number }
  /** Without these no further rule breaks. */
  harmless: string[]
  unexamined: { id: string; reason: string }[]; neverPossible: string[]; notCovered: string[]
}
export const BRIEF = 10

function leaves(map: ReadMap, steps: string[]): StateView {
  let at = map.start
  for (const step of steps) at = map.next.get(at)?.get(step)?.find((r) => r.accepted)?.to ?? at
  const hidden = new Set(map.head.hidden ?? [])
  return Object.fromEntries(Object.entries(map.states.get(at)!).filter(([k, v]) => !hidden.has(k) && v !== map.head.start[k])) as StateView
}

/** `rule`: only orders that break this one, `stuck` for work that never ends. `count`: at most so many in each part. */
export function makeBrief(map: ReadMap, doc: MapDoc, w: ScenarioWords, variants: Variant[], o: { level?: Level; rule?: string; count?: number; partial?: string } = {}): Brief {
  const set = makeScenarios(map, doc, w, { level: o.level, without: variants, partial: o.partial !== undefined }), { scenarios, coverage } = set, count = o.count ?? BRIEF, wanted = (r: string) => o.rule === undefined || r === o.rule
  const ids = (s: { steps: { step: string }[] }) => s.steps.map((x) => x.step), rank = [...doc.rules.map((r) => r.id), 'stuck']
  const sorted = <T extends Order>(list: T[]) => list.sort((a, b) => a.order.length - b.order.length || rank.indexOf(a.rule) - rank.indexOf(b.rule))
  /** The shortest order of every kind first, then the next of every kind, so that a limit hides no rule. */
  const inTurn = <T extends Order>(list: T[], kind: (x: T) => string) => { const n = new Map<string, number>(); return sorted(list).map((x) => { const k = kind(x), turn = n.get(k) ?? 0; n.set(k, turn + 1); return { x, turn } }).sort((a, b) => a.turn - b.turn).map((y) => y.x) }
  const breaks = inTurn(scenarios.filter((s) => s.severity === 'high' && !s.guards).flatMap((s) => s.expected.flatMap((e) => (e.rule && wanted(e.rule) ? [{ rule: e.rule, order: ids(s), leaves: leaves(map, ids(s)) }] : []))), (x) => x.rule)
  const without = inTurn(scenarios.flatMap((s) => s.covers.flatMap((t) => {
    const m = /^~(.+)#(.+)$/.exec(t), off = m && variants.find((v) => v.id === m[1])
    return m && off && 'map' in off && wanted(m[2]!) ? [{ missing: m[1]!, rule: m[2]!, order: ids(s), leaves: leaves(off.map, ids(s)) }] : []
  })), (x) => `${x.missing}#${x.rule}`)
  const undecided = o.rule === undefined && o.partial === undefined ? makeQuestions(map, doc, questionWords.en, variants, Infinity, (o.level ?? 'step') === 'step' ? set : undefined).questions.filter((q) => q.kind === 'no-rule').map((q) => ({ order: q.order.map((x) => x.step) })) : undefined
  const left = (n: number) => Math.max(0, n - count)
  return {
    ...(o.partial === undefined ? {} : { partial: o.partial }),
    breaks: breaks.slice(0, count), without: without.slice(0, count), ...(undecided ? { undecided: undecided.slice(0, count) } : {}),
    more: { breaks: left(breaks.length), without: left(without.length), undecided: left(undecided?.length ?? 0) },
    harmless: coverage.guards?.harmless ?? [], unexamined: coverage.guards?.unexamined ?? [], neverPossible: coverage.neverPossible, notCovered: doc.notCovered,
  }
}

export function briefText(b: Brief, w: ScenarioWords): string {
  const t = w.brief, state = (s: StateView) => Object.entries(s).map(([k, v]) => `${k}=${v}`).join(', ')
  const part = (title: string, rows: string[], more: number) => [title, ...(rows.length ? rows.map((r) => `- ${r}`) : [`- ${t.none}`]), ...(more ? [t.more(more)] : []), '']
  return [
    ...(b.partial === undefined ? [] : [b.partial, '']),
    ...part(t.breaks, b.breaks.map((x) => `${x.rule}: ${x.order.join(' > ')}\n  ${t.leaves}: ${state(x.leaves)}`), b.more.breaks),
    ...(b.partial === undefined ? part(t.without, b.without.map((x) => `${x.missing} -> ${x.rule}: ${x.order.join(' > ')}\n  ${t.leaves}: ${state(x.leaves)}`), b.more.without) : []),
    ...(b.undecided ? part(t.undecided, b.undecided.map((x) => x.order.join(' > ')), b.more.undecided) : []),
    ...(b.harmless.length ? [w.harmless(b.harmless.join(', '))] : []), ...b.unexamined.map((u) => w.unexamined(u.id, u.reason)),
    ...(b.neverPossible.length ? [w.neverPossible(b.neverPossible.join(', '))] : []), ...(b.notCovered.length ? [w.notCovered(b.notCovered.join('; '))] : []), t.how,
  ].join('\n')
}
