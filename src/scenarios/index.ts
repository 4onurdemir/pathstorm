/** Test scenarios from a map: chosen in select.ts, put into words here, written out in format.ts. */
import type { MapDoc } from '../contract.ts'
import type { TransitionMap } from '../bind/transitions.ts'
import { stuckRule } from '../words.ts'
import { guardWays, type GuardWay, type Variant } from './guards.ts'
import { selectWays, trouble, type Level, type Way } from './select.ts'
import type { ScenarioWords } from './words.ts'

export type Scenario = {
  id: string; title: string; layers: ('order' | 'data' | 'environment')[]
  /** `result` is what the map, with every protection in place, does with the step today. It is no expectation. */
  steps: { step: string; actor: string; text: string; result: 'accepted' | 'refused' }[]
  values: { field: string; class: string; value: string }[]
  expected: { text: string; from: 'rule' | 'decision-needed'; rule?: string }[]
  why: string; severity: 'high' | 'medium' | 'low'; covers: string[]
  /** Safeguards and assumptions this scenario tests: without any one of them the same steps break the rule. */
  guards?: string[]
}
export type Coverage = {
  level: Level
  targets: number; covered: number; uncovered: number
  /** The targets no chosen scenario covers. Empty unless a count was given. */
  missing: string[]
  /** Orders the map reaches only after a rule is broken already. Not among the targets. */
  afterBreak: number
  /** Steps the map never does. */
  neverPossible: string[]
  /** The protections, each switched off alone. A target is a protection and a rule that breaks without it (`~guard#rule`). */
  guards?: { targets: number; covered: number; missing: string[]; /** Without it no further rule breaks. */ harmless: string[]; unexamined: { id: string; reason: string }[] }
}
export type ScenarioSet = { scenarios: Scenario[]; coverage: Coverage; /** What the map says it leaves out. */ notCovered: string[] }

export function makeScenarios(map: TransitionMap, doc: MapDoc, w: ScenarioWords, o: { level?: Level; count?: number; /** The map with one safeguard or assumption off, for each of them. */ without?: Variant[] } = {}): ScenarioSet {
  const level = o.level ?? 'step', order = selectWays(map, doc, level), guards = o.without && guardWays(map, doc, o.without)
  // Rules that break today, then each protection, then the rest.
  const all: (Way | GuardWay)[] = [...order.ways.slice(0, order.breaking), ...(guards?.ways ?? []), ...order.ways.slice(order.breaking)]
  const chosen = all.slice(0, o.count), covered = new Set(chosen.flatMap((x) => x.covers)), left = (targets: string[]) => targets.filter((t) => !covered.has(t)), missing = left(order.targets)
  const coverage: Coverage = {
    level, targets: order.targets.length, covered: order.targets.length - missing.length, uncovered: missing.length, missing, afterBreak: order.afterBreak, neverPossible: order.neverPossible,
    ...(guards ? { guards: { targets: guards.targets.length, covered: guards.targets.length - left(guards.targets).length, missing: left(guards.targets), harmless: guards.harmless, unexamined: guards.unexamined } } : {}),
  }
  return { scenarios: chosen.map((way, i) => ('guards' in way ? guardScenario(way, `S${i + 1}`, doc, w) : scenarioOf(way, `S${i + 1}`, doc, w, level))), coverage, notCovered: doc.notCovered }
}

function speaker(doc: MapDoc) {
  const about = new Map(doc.steps.map((s) => [s.id, s])), actors = new Map(doc.actors.map((a) => [a.id, a.label])), label = (step: string) => about.get(step)?.label ?? step
  const [harm, text] = stuckRule(doc)
  return {
    about, label, row: (step: string, result: 'accepted' | 'refused') => ({ step, actor: actors.get(about.get(step)?.actor ?? '') ?? '', text: label(step), result }),
    /** The rules with these ids, and the one no map writes down. */
    rules: (ids: string[]) => [...doc.rules.filter((r) => ids.includes(r.id)), ...(ids.includes('stuck') ? [{ id: 'stuck', text, harm }] : [])],
  }
}
type Speaker = ReturnType<typeof speaker>
function troubleText(way: Pick<Way, 'steps' | 'refused'>, { about, label }: Speaker, w: ScenarioWords): string[] {
  const wrong = trouble(way, about)
  return (['fault', 'repeat', 'late'] as const).flatMap((kind) => {
    const own = wrong.filter((t) => t.kind === kind), names = [...new Set(own.map((t) => label(t.step)))].join('; ')
    return own.length === 0 ? [] : [kind === 'late' ? w.late(names, label(own[0]!.after!)) : w[kind](names)]
  })
}

/** A test for a protection. It is run on the system that has it, so nothing here may read as if the bug were allowed. */
function guardScenario(way: GuardWay, id: string, doc: MapDoc, w: ScenarioWords): Scenario {
  const say = speaker(doc), rules = say.rules(way.breaks), numbered = way.steps.flatMap((s, i) => (s.today === 'accepted' ? [] : [`${i + 1}. ${say.label(s.step)}`]))
  const safeguards = doc.safeguards.filter((s) => way.guards.includes(s.id)), assumed = doc.assumptions.filter((a) => way.guards.includes(a.id))
  const harm = rules.map((r) => r.harm ?? '').filter(Boolean).join(' '), steps = way.steps.map((s) => say.row(s.step, s.today === 'refused' ? 'refused' : 'accepted'))
  return {
    id, title: `${safeguards.length ? w.testsGuard : w.testsAssumption}: ${steps.slice(-2).map((s) => s.text).join(w.then)}`, layers: ['order'], steps, values: [],
    expected: [
      ...rules.map((r) => ({ text: r.text, from: 'rule' as const, rule: r.id })),
      ...(numbered.length ? [{ text: (safeguards.length ? w.noEffect : w.noHarm)(numbered.join('; ')), from: 'rule' as const, rule: rules[0]!.id }] : []),
    ],
    why: [
      ...safeguards.map((s) => w.withoutGuard(s.label)), ...assumed.map((a) => w.withoutAssumption(a.text)), ...(harm ? [w.harm(harm)] : []),
      ...troubleText({ steps: way.steps.map((s) => s.step) }, say, w), ...(way.unclear ? [w.unclear] : []),
    ].join(' '),
    severity: 'high', covers: way.covers, guards: way.guards,
  }
}

function scenarioOf(way: Way, id: string, doc: MapDoc, w: ScenarioWords, level: Level): Scenario {
  const say = speaker(doc), { label, row } = say, wrong = troubleText(way, say, w)
  const steps = [...way.steps.map((s) => row(s, 'accepted')), ...(way.refused === undefined ? [] : [row(way.refused, 'refused')])]
  // A rule with a condition says something only where the condition held.
  const rules = way.breaks.length ? say.rules(way.breaks) : doc.rules.filter((r) => !r.when || way.when.includes(r.id))
  const expected: Scenario['expected'] = rules.map((r) => ({ text: r.text, from: 'rule', rule: r.id }))
  if (way.refused !== undefined) expected.push({ text: w.askRefused(label(way.refused)), from: 'decision-needed' })
  else if (expected.length === 0) expected.push({ text: w.askEnd, from: 'decision-needed' })
  const reasons = way.breaks.length ? [w.breaks(rules.map((r) => r.harm ?? '').filter(Boolean).join(' '))]
    : wrong.length ? wrong : [w.normal]
  const last = steps.slice(-Math.max(2, level === 'triple' ? 3 : 2))
  return {
    id, title: last.map((s) => (s.result === 'refused' ? w.noLonger(s.text) : s.text)).join(w.then), layers: ['order'], steps, values: [], expected,
    why: [...reasons, ...(way.unclear ? [w.unclear] : [])].join(' '),
    severity: way.breaks.length ? 'high' : wrong.length ? 'medium' : 'low', covers: way.covers,
  }
}

export { LEVELS, type Level } from './select.ts'
export type { Variant } from './guards.ts'
export { coverageText, FORMATS, formatScenarios, type Format } from './format.ts'
export { scenarioWords, type ScenarioWords } from './words.ts'
