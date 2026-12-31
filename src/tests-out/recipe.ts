/**
 * A test recipe: everything about one scenario that a coding agent gets wrong when it writes the test alone.
 * Which steps in which order, where two of them meet and how to hold one there, what the end has to look
 * like, and what makes a red result count. How the project tests is left to the agent.
 */
import type { MapDoc, Ref } from '../contract.ts'
import { roleOf, specOf } from '../bind/stepped.ts'
import type { TransitionMap } from '../bind/transitions.ts'
import type { Point } from '../bind/mysqlProxy.ts'
import type { State } from '../bind/types.ts'
import type { Scenario } from '../scenarios/index.ts'
import { fieldLabel, stuckRule, valueText } from '../words.ts'
import type { Stepped } from './case.ts'
import { recipeWords, type RecipeWords } from './recipeWords.ts'
import { copies, oneAfterAnother, overlapsIn, same, type Owned } from './run.ts'
import type { Lang } from './words.ts'

export type Shown = { name: string; label: string; value: State[string]; text: string }
export type Recipe = {
  schema: 1; map: string; mapHash: string; id: string; title: string; lang: Lang
  rules: { id: string; text: string; harm: string }[]
  /** What the test must do on the code the map describes. "green": the scenario checks a protection that is there. */
  expect: 'red' | 'green'
  /** Protections and assumptions the scenario checks, in words. */
  checks: string[]
  start: Shown[]
  /** `fault`: something that happens to the code. `refused`: the code should say no here. `changes`: what the step changes in the map. */
  steps: { n: number; step: string; actor: string; text: string; kind: 'normal' | 'fault'; planned: 'accepted' | 'refused'; request?: string; refs: Ref[]; changes: Shown[] }[]
  /** "settings": requests as bind.json names them. "actors": told by the actors of the map only. */
  requestsFrom: 'settings' | 'actors'
  /** Hold `request` after step `after`, do the steps `meanwhile`, let it go on with step `then`. `point`: known from bind.json. */
  overlaps: { request: string; after: number; meanwhile: number[]; then: number; point?: Point; refs: Ref[] }[]
  /** The same steps without overlap, as numbers. */
  alone: number[][]
  /** The end in the map: on the code as it is, and with the planned repair (null: the map has none, or another end is possible). */
  end: { today: Shown[]; repaired: Shown[] | null }
  hold: string[]; markers: { line: string; when: string }[]; counts: string[]; mistakes: string[]
}

type End = { states: State[]; breaks: string[] }
/** The first way the map allows for these steps. Null where the map ends or knows more than one result. */
function follow(map: TransitionMap, steps: string[]): End & { clear: boolean } {
  let key = map.start, clear = true
  const states = [map.head.start]
  for (const step of steps) {
    const results = map.next.get(key)!.get(step)!
    if (results.length > 1 || results[0]!.bound !== undefined) clear = false
    key = results[0]!.to
    states.push(map.states.get(key)!)
  }
  return { states, breaks: map.marks?.get(key)?.breaks ?? [], clear }
}

export function recipeOf(scenario: Scenario, doc: MapDoc, mapHash: string, today: TransitionMap, repaired: TransitionMap | null, stepped: Stepped | null, lang: Lang): Recipe {
  const w = recipeWords[lang], names = scenario.steps.map((s) => s.step), about = new Map(doc.steps.map((s) => [s.id, s])), hidden = new Set([...today.head.hidden ?? [], ...stepped?.notObserved ?? []])
  const show = (state: State, only?: State): Shown[] => Object.entries(state).filter(([name, v]) => !hidden.has(name) && (!only || only[name] !== v)).map(([name, value]) => ({ name, label: fieldLabel(doc, name), value, text: valueText(doc, name, value as string, w.yesNo) }))
  const kinds = new Map(doc.actors.map((a) => [a.id, a.kind]))
  // Without settings only the actors tell who is one request. A person is never held; each act stands alone.
  const owned: Owned[] = stepped ? copies(names, stepped) : names.map((step, i) => {
    const s = about.get(step)!, person = kinds.get(s.actor) === 'person'
    return { step, request: s.kind === 'fault' ? null : s.actor, copy: person ? i + 1 : 0 }
  })
  const call = (request: string) => (stepped ? specOf(request, stepped).call ?? request : doc.actors.find((a) => a.id === request)?.label ?? request)
  const overlaps: Recipe['overlaps'] = owned.flatMap((a, i) => {
    const k = a.request === null ? -1 : owned.findIndex((c, n) => n > i && same(a, c)), between = k < 0 ? [] : owned.slice(i + 1, k).flatMap((b, n) => (b.request !== null ? [i + n + 2] : []))
    if (between.length === 0) return []
    const role = stepped && roleOf(a.step, stepped), point = role?.kind === 'part' ? specOf(role.request, stepped!).parts[role.index]!.until : undefined
    return [{ request: call(a.request!), after: i + 1, meanwhile: between, then: k + 1, ...(point ? { point } : {}), refs: [...about.get(a.step)!.refs, ...about.get(owned[k]!.step)!.refs] }]
  })
  const crossing = overlapsIn(owned), numbered = owned.map((o, i) => ({ ...o, step: String(i + 1) }))
  const now = follow(today, names), later = repaired && follow(repaired, names), ids = [...new Set(scenario.expected.flatMap((e) => e.rule ?? []))], [stuckHarm, stuckText] = stuckRule(doc)
  const rules = [...doc.rules.filter((r) => ids.includes(r.id)).map((r) => ({ id: r.id, text: r.text, harm: r.harm ?? '' })), ...(ids.includes('stuck') ? [{ id: 'stuck', text: stuckText, harm: stuckHarm }] : [])]
  const expect = now.breaks.some((r) => ids.includes(r)) ? 'red' : 'green', line = (rest: string) => `PATHSTORM ${scenario.id} ${rest}`
  return {
    schema: 1, map: doc.id, mapHash, id: scenario.id, title: scenario.title, lang, rules, expect,
    checks: [...doc.safeguards.filter((g) => scenario.guards?.includes(g.id)).map((g) => g.label), ...doc.assumptions.filter((a) => scenario.guards?.includes(a.id)).map((a) => a.text)],
    start: show(today.head.start),
    steps: scenario.steps.map((s, i) => ({ n: i + 1, step: s.step, actor: s.actor, text: s.text, kind: about.get(s.step)!.kind, planned: s.result, ...(owned[i]!.request ? { request: call(owned[i]!.request!) } : {}), refs: about.get(s.step)!.refs, changes: show(now.states[i + 1]!, now.states[i]!) })),
    requestsFrom: stepped ? 'settings' : 'actors', overlaps, // An order that begins with something the map does not allow at the start is no order anybody can try.
    alone: crossing ? oneAfterAnother(numbered).map((o) => o.map(Number)).filter((o) => today.next.get(today.start)!.get(names[o[0]! - 1]!)!.some((x) => x.accepted)) : [],
    end: { today: show(now.states.at(-1)!), repaired: later?.clear && !later.breaks.length ? show(later.states.at(-1)!) : null },
    hold: crossing ? w.hold : [],
    markers: [
      { line: line('started'), when: w.whenStarted }, ...(crossing ? [{ line: line('overlap'), when: w.whenOverlap }, { line: line('waited'), when: w.whenWaited }] : []),
      ...rules.filter((r) => r.id !== 'stuck').flatMap((r) => [{ line: line(`rule ${r.id} broken`), when: w.whenBroken }, { line: line(`rule ${r.id} holds`), when: w.whenHolds }]),
    ],
    counts: [w.countsRule(rules.map((r) => r.id).join(', ')), ...(crossing ? [w.countsOverlap, w.countsAlone] : []), w.countsRepeat, w.countsFixed], mistakes: w.mistakes(crossing),
  }
}

const list = (x: Shown[]) => x.map((s) => `${s.label}: ${s.text}`).join(', ')
const places = (refs: Ref[]) => [...new Set(refs.map((r) => `${r.file}:${r.line}`))].join(', ')
const pointText = (p: Point, w: RecipeWords) => ('before' in p ? w.before(p.before) : 'after' in p ? w.after(p.after) : 'marker' in p ? w.marker(p.marker) : w.nth(p.statement))

const bullets = (items: string[]) => items.map((x) => `- ${x}`)
const block = (title: string, lines: string[]) => (lines.length ? ['', `${title}:`, ...lines] : [])

/** All recipes, and behind them once what is the same in each. */
export function recipesText(recipes: Recipe[]): string {
  const most = recipes.find((r) => r.overlaps.length) ?? recipes[0]
  if (!most) return ''
  const w = recipeWords[most.lang]
  return [...recipes.map((r) => `${recipeText(r)}\n`), [
    ...block(w.howToHold, bullets(most.hold)), '', w.where, ...(most.overlaps.length ? [w.mode] : []), ...block(w.countsTitle, bullets(most.counts.slice(1))), ...block(w.mistakesTitle, bullets(most.mistakes)),
  ].join('\n').trimStart()].join('\n')
}

function recipeText(r: Recipe): string {
  const w = recipeWords[r.lang]
  return [
    `${r.id}  ${r.title}`, ...r.rules.map((x) => `${w.rule} [${x.id}]: ${x.text}${x.harm ? ` ${x.harm}` : ''}`),
    r.expect === 'red' ? w.expectRed : w.expectGreen, ...(r.checks.length ? [w.checks(r.checks.join('; '))] : []),
    ...block(w.start, [list(r.start)]),
    ...block(w.steps, r.steps.map((s) => `${s.n}. ${s.kind === 'fault' ? `(${w.fault}) ` : `${s.actor}: `}${s.text}${s.planned === 'refused' ? ` (${w.refused})` : ''}${s.refs.length ? ` [${places(s.refs)}]` : ''}${s.changes.length ? ` → ${list(s.changes)}` : ''}`)),
    ...block(w.overlap, [...r.overlaps.map((o) => `- ${w.meet(o.request, o.after, o.meanwhile.join(', '), o.then)}${o.point ? ` ${w.holdAt(pointText(o.point, w))}` : ''}${o.refs.length ? ` [${places(o.refs)}]` : ''}`), ...(r.overlaps.length && r.requestsFrom === 'actors' ? [`  ${w.onlyActors}`] : [])]),
    ...block(w.aloneOrders, r.alone.map((o) => `- ${o.join(', ')}`)),
    ...block(w.end, [`- ${w.endToday}: ${list(r.end.today)}`, ...(r.end.repaired ? [`- ${w.endRepaired}: ${list(r.end.repaired)}`] : [])]),
    ...block(w.markers, r.markers.map((m) => `- ${m.line}   ${m.when}`)),
  ].join('\n')
}
