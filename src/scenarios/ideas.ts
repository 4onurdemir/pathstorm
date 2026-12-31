/**
 * Ideas a person or an agent wrote, tried on the map. The writer knows what can go wrong in life, the map knows
 * which orders are possible, which rule they break and which protection they really need. Pure, like select.ts.
 *
 * An idea names steps of the map in `step`. One sentence can stand for several steps in a row ("a > b"), and an
 * empty text says that it is no step of its own, such as looking at the screen. `before` holds the steps that lead
 * to where the idea begins. A sentence without `step` is not on the map: such an idea is kept and says so.
 */
import type { MapDoc } from '../contract.ts'
import type { TransitionMap } from '../bind/transitions.ts'
import type { Scenario, ScenarioSet } from './index.ts'
import type { Variant } from './guards.ts'
import { stuckRule } from '../words.ts'
import { graphOf, targetsOf, type Graph } from './select.ts'
import { ordinaryStart, sayStart } from './start.ts'
import type { ScenarioWords } from './words.ts'

export const KNOWN = ['new', 'known', 'has-test', 'unknown'] as const
export type Known = typeof KNOWN[number]
export type Idea = {
  id: string; title: string; before?: string
  steps: { actor: string; text: string; step?: string }[]
  values: Scenario['values']; expected: Scenario['expected']; why: string; severity: Scenario['severity']
  /** Believed only together with `evidence`. */
  known?: Known; often?: string; evidence?: string
}

/** `breaks`: a rule breaks today. `refused`: the map does not take a step there. `outside`: the map has no such step, or no room for it. */
export type Result = 'possible' | 'refused' | 'breaks' | 'outside'
export type Check = {
  result: Result
  /** The sentence of the idea, counted from 1, and the step where it happens; 0 is the beginning. */
  at?: { sentence: number; step: string }
  /** Refused because of these protections: without them the step is possible. */
  refusedBy?: string[]
  /** The limit of the map that ended the walk. */
  bound?: string
  breaks: string[]
  /** Protections really tested: without them, and only then, these steps break the rule. */
  tests: { guard: string; rule: string }[]
  /** An earlier idea with the same order. */
  sameIdea?: string
  /** The tool finds this order as well. */
  sameTool?: true
}
export type Entry = Omit<Scenario, 'steps' | 'start'> & {
  from: 'idea' | 'tool'; before?: string; start?: string
  steps: { actor: string; text: string; step?: string; result?: 'accepted' | 'refused' }[]
  check: Check; known: Known; often: string; evidence?: string
}
export type Merged = {
  entries: Entry[]; notCovered: string[]
  summary: {
    ideas: number; results: Record<Result, number>; testing: number; sameIdea: number; sameTool: number
    /** Protections by who covers them. */
    guards: { byIdeas: string[]; onlyByTool: string[]; harmless: string[]; unexamined: string[] }
    added: number; /** Left out because of the limit. */ dropped: string[]
  }
}

export class BadIdeas extends Error {}
const isText = (v: unknown): v is string => typeof v === 'string' && v.trim() !== ''
const run = (text: string | undefined) => (text ?? '').split('>').map((s) => s.trim()).filter(Boolean)

/** One JSON object per line. Every mistake is named at once. */
export function parseIdeas(text: string, doc: MapDoc): Idea[] {
  const problems: string[] = [], out: Idea[] = [], ids = new Set<string>(), steps = new Set(doc.steps.map((s) => s.id))
  text.replace(/^\uFEFF/, '').split('\n').forEach((line, i) => {
    if (!line.trim()) return
    const bad = (what: string) => problems.push(`line ${i + 1}: ${what}`), before = problems.length
    let x: Partial<Idea>
    try { x = JSON.parse(line) as Partial<Idea> } catch { bad('not valid JSON'); return }
    if (typeof x !== 'object' || x === null || Array.isArray(x)) { bad('needs an object'); return }
    if (!isText(x.id)) bad('needs an id'); else if (ids.has(x.id)) bad(`id "${x.id}" appears twice`); else ids.add(x.id)
    if (!isText(x.title)) bad('needs a title')
    if (!Array.isArray(x.steps) || !x.steps.length || !x.steps.every((s) => isText(s?.text) && (s.step === undefined || typeof s.step === 'string'))) bad('needs steps, each with a text')
    else for (const id of [...run(x.before), ...x.steps.flatMap((s) => run(s.step))]) if (!steps.has(id)) bad(`the map has no step "${id}"`)
    if (x.before !== undefined && typeof x.before !== 'string') bad('"before" must be a text')
    if (!['high', 'medium', 'low'].includes(x.severity as string)) bad('severity must be high, medium or low')
    if (!Array.isArray(x.expected ?? []) || !(x.expected ?? []).every((e) => isText(e?.text) && (e.from === 'rule' || e.from === 'decision-needed'))) bad('each expected needs a text and from: rule or decision-needed')
    if (!Array.isArray(x.values ?? [])) bad('values must be a list')
    if (problems.length === before) out.push({ ...x, values: x.values ?? [], expected: x.expected ?? [], why: x.why ?? '', steps: x.steps!.map((s) => ({ ...s, actor: s.actor ?? '' })) } as Idea)
  })
  if (!problems.length && !out.length) problems.push('there is no idea in the file')
  if (problems.length) throw new BadIdeas(problems.join('\n'))
  return out
}

type Move = { to: string[]; refused: boolean; bound?: string }
/** A step from every state the walk may be in. A step the map refuses leaves the system as it was. */
function move(map: TransitionMap, at: string[], step: string): Move {
  const results = at.flatMap((key) => map.next.get(key)?.get(step) ?? []), go = results.filter((r) => r.accepted)
  if (go.length) return { to: [...new Set(go.map((r) => r.to))], refused: false }
  const bound = results.find((r) => r.bound !== undefined)?.bound
  return { to: at, refused: true, ...(bound === undefined ? {} : { bound }) }
}
type Maps = { map: TransitionMap; graph: Graph }
const broken = (g: Graph, at: string[]) => [...new Set(at.flatMap((key) => g.breaks(key)))]

/** Rules the map breaks with some of these steps, in this order. */
function brokenToday({ map, graph }: Maps, steps: string[]): Set<string> {
  const states = new Set([map.start]), out = new Set(graph.breaks(map.start))
  for (const step of steps) for (const key of move(map, [...states], step).to) { states.add(key); for (const r of graph.breaks(key)) out.add(r) }
  return out
}

/** Rules that break with these steps only because one protection is missing. */
function testedBy(on: Maps, off: Maps, steps: string[]): string[] {
  let a = [on.map.start], b = [off.map.start]
  const out = new Set<string>()
  for (const step of steps) {
    const x = move(on.map, a, step), y = move(off.map, b, step)
    // Where the looser map cannot follow, it says nothing about the rest.
    if (y.refused || x.bound !== undefined) break
    a = x.to; b = y.to
    if (broken(on.graph, a).length) break
    for (const r of broken(off.graph, b)) out.add(r)
  }
  const today = out.size ? brokenToday(on, steps) : out
  return [...out].filter((r) => !today.has(r))
}

function checkIdea(idea: Idea, on: Maps, without: (Maps & { id: string })[]): { check: Check; path: string[]; covers: string[]; rows: ('accepted' | 'refused' | undefined)[] } {
  const rows: ('accepted' | 'refused' | undefined)[] = idea.steps.map(() => undefined)
  const check: Check = { result: 'possible', breaks: [], tests: [] }
  const flat = [...run(idea.before).map((step) => ({ step, sentence: 0 })), ...idea.steps.flatMap((s, i) => run(s.step).map((step) => ({ step, sentence: i + 1 })))]
  if (idea.steps.some((s) => s.step === undefined) || !flat.length) return { check: { ...check, result: 'outside' }, path: [], covers: [], rows }
  const path = flat.map((f) => f.step), taken: string[] = []
  let at = [on.map.start], last = false
  for (const [i, where] of flat.entries()) {
    const m = move(on.map, at, where.step)
    if (m.bound !== undefined) { Object.assign(check, { result: 'outside', at: where, bound: m.bound }); break }
    last = m.refused
    if (where.sentence) rows[where.sentence - 1] = m.refused || rows[where.sentence - 1] === 'refused' ? 'refused' : 'accepted'
    if (m.refused) {
      if (check.result === 'possible') {
        const refusedBy = without.filter((v) => { let b = [v.map.start]; for (const s of path.slice(0, i)) b = move(v.map, b, s).to; return !move(v.map, b, where.step).refused }).map((v) => v.id)
        Object.assign(check, { result: 'refused', at: where, ...(refusedBy.length ? { refusedBy } : {}) })
      }
      continue
    }
    at = m.to
    taken.push(where.step)
    check.breaks = broken(on.graph, at)
    if (check.breaks.length) { Object.assign(check, { result: 'breaks', at: where }); break }
  }
  // A walk that the limit ended is judged by nothing: nobody knows how it goes on.
  if (check.bound === undefined) check.tests = without.flatMap((v) => testedBy(on, v, path).map((rule) => ({ guard: v.id, rule })))
  const way = { steps: taken, breaks: check.breaks, ...(last ? { refused: path.at(-1)! } : {}) }
  return { check, path, covers: [...(check.bound === undefined && taken.length ? targetsOf(way, 1) : []), ...check.tests.map((t) => `~${t.guard}#${t.rule}`)], rows }
}

const RANK = { high: 0, medium: 1, low: 2 }
const rankOf = (e: Entry) => (e.check.result === 'breaks' ? 0 : e.check.tests.length ? 1 : 2 + RANK[e.severity])

/** The ideas with what the map says about them, and the tool's own scenarios where no idea reaches a protection or a broken rule. */
export function mergeIdeas(ideas: Idea[], set: ScenarioSet, map: TransitionMap, doc: MapDoc, w: ScenarioWords, variants: Variant[], limit = Infinity): Merged {
  const on = { map, graph: graphOf(map) }, without = variants.flatMap((v) => ('map' in v ? [{ id: v.id, map: v.map, graph: graphOf(v.map) }] : []))
  const keyOf = (path: string[]) => path.join('>'), plain = (i: Idea) => [i.title, ...i.steps.map((s) => s.text)].join(' ').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ')
  const tool = new Set(set.scenarios.map((s) => keyOf(s.steps.map((x) => x.step)))), seen = new Map<string, string>(), covered = new Set<string>()
  const rules = [...doc.rules, { id: 'stuck', text: stuckRule(doc)[1] }]
  const mine = ideas.map((idea): Entry => {
    const { check, path, covers, rows } = checkIdea(idea, on, without), key = path.length ? keyOf(path) : `text ${plain(idea)}`, first = seen.get(key)
    if (first !== undefined) check.sameIdea = first; else seen.set(key, idea.id)
    if (tool.has(keyOf(path))) check.sameTool = true
    for (const t of covers) covered.add(t)
    const wanted = [...new Set([...check.breaks, ...check.tests.map((t) => t.rule)])].filter((r) => !idea.expected.some((e) => e.rule === r))
    const before = run(idea.before), { known, often, evidence, before: _, ...rest } = idea, proved = isText(evidence)
    return {
      ...rest, from: 'idea', layers: idea.values.length ? ['order', 'data'] : ['order'], ...(before.length ? { before: before.join(' > '), start: sayStart(before, map, doc, w) } : {}),
      steps: idea.steps.map((s, i) => ({ ...s, ...(rows[i] ? { result: rows[i] } : {}) })),
      expected: [...idea.expected, ...wanted.flatMap((id) => { const r = rules.find((x) => x.id === id); return r ? [{ text: r.text, from: 'rule' as const, rule: id }] : [] })],
      covers, ...(check.tests.length ? { guards: [...new Set(check.tests.map((t) => t.guard))] } : {}),
      check, known: proved && KNOWN.includes(known!) ? known! : 'unknown', often: proved && isText(often) ? often : 'unknown', ...(proved ? { evidence: evidence! } : {}),
    }
  })
  const added: Entry[] = [], ids = new Set(ideas.map((i) => i.id))
  for (const s of set.scenarios) {
    const broke = s.covers.filter((t) => t.includes('#'))
    if (!broke.some((t) => !covered.has(t))) continue
    for (const t of broke) covered.add(t)
    let n = added.length + 1
    while (ids.has(`T${n}`)) n++
    ids.add(`T${n}`)
    added.push(entryOf({ ...s, id: `T${n}` }))
  }
  const all = [...mine, ...added], order = all.map((e, i) => ({ e, i })).sort((a, b) => rankOf(a.e) - rankOf(b.e) || a.i - b.i).map((x) => x.e)
  const kept = order.slice(0, limit), byIdeas = new Set(mine.flatMap((e) => e.guards ?? [])), about = set.coverage.guards
  const count = (r: Result) => mine.filter((e) => e.check.result === r).length
  return {
    entries: kept, notCovered: set.notCovered,
    summary: {
      ideas: mine.length, results: { possible: count('possible'), refused: count('refused'), breaks: count('breaks'), outside: count('outside') },
      testing: mine.filter((e) => e.check.tests.length).length, sameIdea: mine.filter((e) => e.check.sameIdea).length, sameTool: mine.filter((e) => e.check.sameTool).length,
      guards: { byIdeas: [...byIdeas], onlyByTool: [...new Set(added.flatMap((e) => e.guards ?? []))].filter((g) => !byIdeas.has(g)), harmless: about?.harmless ?? [], unexamined: (about?.unexamined ?? []).map((u) => u.id) },
      added: added.length, dropped: order.slice(kept.length).map((e) => e.id),
    },
  }
}

/** The words of a map name who acts, those of an idea keep it apart. */
export const entryStep = (e: Entry, s: Entry['steps'][number], w: ScenarioWords) => (e.from === 'tool' ? (s.result === 'refused' ? w.tried(s.text) : s.text) : s.actor && !s.text.startsWith(s.actor) ? `${s.actor}: ${s.text}` : s.text)

/** A scenario of the tool in the same shape, its ordinary first steps in one sentence. */
export function entryOf(s: Scenario): Entry {
  const { start, steps, ...rest } = s, n = ordinaryStart(s), rules = s.expected.flatMap((e) => (e.rule ? [e.rule] : [])), breaks = s.severity === 'high' && !s.guards
  return {
    ...rest, from: 'tool', ...(start ? { before: start.before, start: start.text } : {}), steps: steps.slice(n), known: 'unknown', often: 'unknown',
    check: {
      result: breaks ? 'breaks' : steps.some((x) => x.result === 'refused') ? 'refused' : 'possible', breaks: breaks ? rules : [],
      tests: s.guards ? s.covers.flatMap((t) => { const m = /^~(.+)#(.+)$/.exec(t); return m ? [{ guard: m[1]!, rule: m[2]! }] : [] }) : [],
    },
  }
}
