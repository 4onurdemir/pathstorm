/** Test scenarios from a map: chosen in select.ts, put into words here, written out in format.ts. */
import type { MapDoc } from '../contract.ts'
import type { TransitionMap } from '../bind/transitions.ts'
import { selectWays, trouble, type Coverage, type Level, type Way } from './select.ts'
import type { ScenarioWords } from './words.ts'

export type Scenario = {
  id: string; title: string; layers: ('order' | 'data' | 'environment')[]
  /** `result` is what the map does with the step today. It is no expectation. */
  steps: { step: string; actor: string; text: string; result: 'accepted' | 'refused' }[]
  values: { field: string; class: string; value: string }[]
  expected: { text: string; from: 'rule' | 'decision-needed'; rule?: string }[]
  why: string; severity: 'high' | 'medium' | 'low'; covers: string[]
}
export type ScenarioSet = { scenarios: Scenario[]; coverage: Coverage; /** What the map says it leaves out. */ notCovered: string[] }

export function makeScenarios(map: TransitionMap, doc: MapDoc, w: ScenarioWords, o: { level?: Level; count?: number } = {}): ScenarioSet {
  const { ways, coverage } = selectWays(map, doc, o.level ?? 'step', o.count)
  return { scenarios: ways.map((way, i) => scenarioOf(way, `S${i + 1}`, doc, w, coverage.level)), coverage, notCovered: doc.notCovered }
}

function scenarioOf(way: Way, id: string, doc: MapDoc, w: ScenarioWords, level: Level): Scenario {
  const about = new Map(doc.steps.map((s) => [s.id, s])), label = (step: string) => about.get(step)?.label ?? step
  const actors = new Map(doc.actors.map((a) => [a.id, a.label])), wrong = trouble(way, about)
  const row = (step: string, result: 'accepted' | 'refused') => ({ step, actor: actors.get(about.get(step)?.actor ?? '') ?? '', text: label(step), result })
  const steps = [...way.steps.map((s) => row(s, 'accepted')), ...(way.refused === undefined ? [] : [row(way.refused, 'refused')])]
  // A rule with a condition says something only where the condition held.
  const rules = way.breaks.length ? doc.rules.filter((r) => way.breaks.includes(r.id)) : doc.rules.filter((r) => !r.when || way.when.includes(r.id))
  const expected: Scenario['expected'] = rules.map((r) => ({ text: r.text, from: 'rule', rule: r.id }))
  if (way.refused !== undefined) expected.push({ text: w.askRefused(label(way.refused)), from: 'decision-needed' })
  else if (expected.length === 0) expected.push({ text: w.askEnd, from: 'decision-needed' })
  const reasons = way.breaks.length ? [w.breaks(rules.map((r) => r.harm ?? '').filter(Boolean).join(' '))]
    : wrong.length ? (['fault', 'repeat', 'late'] as const).flatMap((kind) => {
      const own = wrong.filter((t) => t.kind === kind), names = [...new Set(own.map((t) => label(t.step)))].join('; ')
      return own.length === 0 ? [] : [kind === 'late' ? w.late(names, label(own[0]!.after!)) : w[kind](names)]
    }) : [w.normal]
  const last = steps.slice(-Math.max(2, level === 'triple' ? 3 : 2))
  return {
    id, title: last.map((s) => (s.result === 'refused' ? w.noLonger(s.text) : s.text)).join(w.then), layers: ['order'], steps, values: [], expected,
    why: [...reasons, ...(way.unclear ? [w.unclear] : [])].join(' '),
    severity: way.breaks.length ? 'high' : wrong.length ? 'medium' : 'low', covers: way.covers,
  }
}

export { LEVELS, type Coverage, type Level } from './select.ts'
export { coverageText, FORMATS, formatScenarios, type Format } from './format.ts'
export { scenarioWords, type ScenarioWords } from './words.ts'
