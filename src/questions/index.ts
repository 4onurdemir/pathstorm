/**
 * Decisions nobody has made yet, as a short list of questions for the user. Two sources, both from the
 * scenarios: an assumption without which a rule breaks, and a moment about which no rule says anything.
 * Pure: reads exported maps, touches no file and no process.
 *
 * Harm has no number on a map. "Most harm first" means: the more rules break, the earlier; then the shorter
 * order. A moment without a rule comes after every broken rule, because its harm is not known.
 */
import type { MapDoc } from '../contract.ts'
import type { ReadMap } from '../bind/transitions.ts'
import { makeScenarios, scenarioWords, type Scenario, type ScenarioSet, type Variant } from '../scenarios/index.ts'
import { stuckRule } from '../words.ts'
import type { QuestionWords } from './words.ts'

export const SHOWN = 7
export type Question = {
  id: string; kind: 'assumption' | 'no-rule'
  /** The assumption, or the step nobody has decided about. */
  about: string
  question: string
  /** Rules that break if the assumption does not hold, and their harm. Empty where no rule speaks. */
  rules: string[]; harm: string[]
  order: { step: string; actor: string; text: string }[]
  /** Only what the map itself offers: it was tried with the assumption and without it. */
  options: string[]
}
export type QuestionSet = {
  questions: Question[]; /** All of them, also those that were not shown. */ total: number; left: number
  /** Moments without a rule that are hardly the user's to decide: steps of the program itself, and repeats inside an outside service. */
  technical: { step: string; order: string[] }[]
  unexamined: { id: string; reason: string }[]; notCovered: string[]
}

const flat = (s: string) => s.replace(/\s+/g, ' ').trim()

/** `without`: the map with one assumption off, for each of them. */
export function makeQuestions(map: ReadMap, doc: MapDoc, w: QuestionWords, without: Variant[], count = SHOWN, /** If they are there already, for every step. */ made?: ScenarioSet): QuestionSet {
  // The scenarios' own sentences are not used here, only their steps and rules.
  const { scenarios, coverage } = made ?? makeScenarios(map, doc, scenarioWords.en, { without })
  const label = (step: string) => flat(doc.steps.find((s) => s.id === step)?.label ?? step), actorOf = (step: string) => doc.actors.find((a) => a.id === doc.steps.find((s) => s.id === step)?.actor)
  const order = (s: Scenario) => s.steps.map((x) => ({ step: x.step, actor: x.actor, text: flat(x.text) })), ids = (s: Scenario) => s.steps.map((x) => x.step)
  const [stuckHarm] = stuckRule(doc), harmOf = (rule: string) => { const r = doc.rules.find((x) => x.id === rule); return flat(r ? r.harm ?? r.text : stuckHarm) }

  const guarded = scenarios.filter((s) => s.guards)
  // A rule that breaks today anyway is a finding, not the price of the assumption. It counts only if there is no other.
  const today = new Set(scenarios.filter((s) => !s.guards && s.severity === 'high').flatMap((s) => s.expected.map((e) => e.rule!)))
  const relied: Omit<Question, 'id'>[] = doc.assumptions.flatMap((a) => {
    const breaks = (s: Scenario) => s.covers.filter((c) => c.startsWith(`~${a.id}#`)).map((c) => c.split('#')[1]!)
    const own = guarded.filter((s) => s.guards!.includes(a.id)).sort((x, y) => x.steps.length - y.steps.length)
    const all = new Set(own.flatMap(breaks)), further = [...all].filter((r) => !today.has(r)), count = new Set(further.length ? further : all)
    const shortest = own.find((s) => breaks(s).some((r) => count.has(r)))
    if (!shortest) return []
    const rules = [...doc.rules.map((r) => r.id), 'stuck'].filter((r) => count.has(r))
    return [{ kind: 'assumption' as const, about: a.id, question: w.assumption(flat(a.text)), rules, harm: rules.map(harmOf), order: order(shortest), options: [w.rely, w.guard] }]
  }).sort((a, b) => b.rules.length - a.rules.length || a.order.length - b.order.length)

  /** The same moment is asked already, as an assumption about what the same person does next. */
  const moment = (steps: string[]) => `${steps.slice(0, -1).join('>')}>${actorOf(steps.at(-1)!)?.id}`
  const asked = new Set(guarded.filter((s) => s.guards!.some((g) => doc.assumptions.some((a) => a.id === g))).map((s) => moment(ids(s))))
  /** "Upload A is cancelled" and "Upload B is cancelled" are one question. */
  const alike = new Set<string>(), technical: QuestionSet['technical'] = [], open: Omit<Question, 'id'>[] = []
  for (const s of scenarios.filter((x) => x.expected.some((e) => e.from === 'decision-needed')).sort((x, y) => x.steps.length - y.steps.length)) {
    const steps = ids(s), last = steps.at(-1)!, before = steps.slice(0, -1), refused = s.steps.at(-1)!.result === 'refused', again = refused && before.includes(last), kind = actorOf(last)?.kind
    if (kind !== 'person' && !(kind === 'external' && refused && !again)) { technical.push({ step: last, order: steps }); continue }
    const key = `${refused}>${steps.map((x) => label(x).replace(/(?<!\p{L})\p{L}(?!\p{L})/gu, '')).join('>')}`
    if (asked.has(moment(steps)) || alike.has(key)) continue
    alike.add(key)
    open.push({ kind: 'no-rule', about: last, question: !refused ? w.end(label(last)) : again ? w.again(label(last)) : w.late(label(last), label(before.at(-1)!)), rules: [], harm: [], order: order(s), options: [] })
  }

  const all = [...relied, ...open].map((q, i) => ({ id: `Q${i + 1}`, ...q })), questions = all.slice(0, count)
  return { questions, total: all.length, left: all.length - questions.length, technical, unexamined: coverage.guards?.unexamined ?? [], notCovered: doc.notCovered }
}

/** The questions as they can be sent to the user. */
export function questionsText(set: QuestionSet, w: QuestionWords): string {
  const one = (q: Question, i: number) => [
    `${i + 1}. ${q.question}`,
    `   ${q.harm.length ? w.whyAssumption(q.harm.join(' ')) : w.whyNoRule}`,
    `   ${w.shortest}: ${q.order.map((s, n) => `(${n + 1}) ${s.text}`).join(' ')}`,
    ...(q.options.length ? [`   ${w.options}: ${q.options.map((o, n) => `${'abc'[n]}) ${o}`).join(' ')}`] : []),
  ].join('\n')
  return [...(set.questions.length ? set.questions.map(one) : [w.none]), ...(set.left ? [w.more(set.left)] : [])].join('\n\n')
}

/** For the agent, not for the user: what this list does not hold. */
export function questionsNote(set: QuestionSet, doc: MapDoc, w: QuestionWords): string[] {
  return [
    ...(set.technical.length ? [w.technical(set.technical.length)] : []),
    ...set.unexamined.map((u) => w.unexamined(doc.assumptions.find((a) => a.id === u.id)?.text ?? u.id, u.reason)),
    ...(set.notCovered.length ? [w.notCovered(set.notCovered.length)] : []),
  ]
}
export { questionWords, type QuestionWords } from './words.ts'
