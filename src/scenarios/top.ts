/** The few lines to read first. The whole list stands behind them. */
import type { MapDoc } from '../contract.ts'
import { stuckRule } from '../words.ts'
import { entryStep, type Entry, type Known } from './ideas.ts'
import type { ScenarioWords } from './words.ts'

export type TopRow = {
  id: string; happens: string; order: string[]; often: string; known: Known; advice: string; scenario: string
  /** `breaks`: a rule breaks on the map today. `protection`: it breaks only if the protection is missing. `outside`: the map cannot judge it. `order`: an order worth a test, nothing is known to go wrong. */
  basis: 'breaks' | 'protection' | 'outside' | 'order'
}

const basisOf = (e: Entry): TopRow['basis'] => (e.check.result === 'breaks' ? 'breaks' : e.check.tests.length ? 'protection' : e.check.result === 'outside' ? 'outside' : 'order')
const lengthOf = (e: Entry) => [e.before, ...e.steps.map((s) => s.step)].reduce((n, run) => n + (run ? run.split('>').length : 0), 0)
const RANK = { high: 0, medium: 1, low: 2 }

/**
 * What breaks today comes first, one line per rule. Then one test for every other rule, so that ten lines show ten
 * kinds of damage and not one kind ten times. The rest is shared, turn by turn, by severe ideas the map cannot judge
 * and protections not shown yet.
 */
export function topRows(entries: Entry[], doc: MapDoc, w: ScenarioWords, n: number): TopRow[] {
  const out: Entry[] = [], rules = new Set<string>(), guards = new Set<string>()
  const take = (e: Entry) => { out.push(e); for (const r of [...e.check.breaks, ...e.check.tests.map((t) => t.rule)]) rules.add(r); for (const t of e.check.tests) guards.add(t.guard) }
  // The words of a person before those of the tool, then the shorter way.
  const sorted = entries.filter((e) => !e.check.sameIdea).map((e, i) => ({ e, i })).sort((a, b) => Number(a.e.from === 'tool') - Number(b.e.from === 'tool') || lengthOf(a.e) - lengthOf(b.e) || a.i - b.i).map((x) => x.e)
  const having = (basis: TopRow['basis']) => sorted.filter((e) => basisOf(e) === basis), ids = [...doc.rules.map((r) => r.id), 'stuck']
  for (const rule of ids) { const e = having('breaks').find((x) => x.check.breaks.includes(rule)); if (e && !out.includes(e)) take(e) }
  for (const rule of ids) { const e = rules.has(rule) ? undefined : having('protection').find((x) => x.check.tests.some((t) => t.rule === rule)); if (e) take(e) }
  // In the order the writer gave them: length says nothing about an idea that was not walked.
  const outside = entries.filter((e) => basisOf(e) === 'outside' && e.severity === 'high' && !e.check.sameIdea)
  while (out.length < n) {
    const more = having('protection').find((e) => e.check.tests.some((t) => !guards.has(t.guard))), idea = outside.shift()
    if (idea) take(idea)
    if (more) take(more)
    if (!idea && !more) break
  }
  for (const e of having('order').sort((a, b) => RANK[a.severity] - RANK[b.severity])) if (out.length < n) take(e)
  const bases: TopRow['basis'][] = ['breaks', 'protection', 'outside', 'order']
  return out.slice(0, n).sort((a, b) => bases.indexOf(basisOf(a)) - bases.indexOf(basisOf(b))).map((e, i) => rowOf(e, `${i + 1}`, doc, w))
}

function rowOf(e: Entry, id: string, doc: MapDoc, w: ScenarioWords): TopRow {
  const basis = basisOf(e), [stuck] = stuckRule(doc), harmOf = (rule: string) => { const r = doc.rules.find((x) => x.id === rule); return rule === 'stuck' ? stuck : r?.harm || r?.text || '' }
  const harm = [...new Set(basis === 'breaks' ? e.check.breaks : e.check.tests.map((t) => t.rule))].map(harmOf).filter(Boolean).join(' ')
  const tested = [...new Set(e.check.tests.map((t) => t.guard))], safe = doc.safeguards.filter((s) => tested.includes(s.id)), assumed = doc.assumptions.filter((a) => tested.includes(a.id))
  const advice = basis === 'breaks' ? w.adviceBreaks : basis === 'outside' ? (e.check.bound === undefined ? w.adviceOutside : w.adviceBound) : basis === 'order' ? (e.from === 'idea' && e.check.result === 'refused' ? w.adviceRefused : w.adviceOrder)
    : [...(safe.length ? [w.adviceGuard(safe.map((s) => `“${s.label}”`).join(', '))] : []), ...(assumed.length ? [w.adviceAssumption(assumed.map((a) => `“${a.text.replace(/\.$/, '')}”`).join(', '))] : [])].join(' ')
  return {
    id, basis, happens: harm || (basis === 'outside' && e.why) || e.title,
    order: [...(e.start ? [e.start] : []), ...e.steps.map((s) => entryStep(e, s, w))],
    often: e.often, known: e.known, advice, scenario: e.id,
  }
}

export function topText(rows: TopRow[], w: ScenarioWords): string {
  const out: string[] = [w.topTitle(rows.length)]
  let basis: TopRow['basis'] | undefined
  for (const r of rows) {
    if (r.basis !== basis) { basis = r.basis; out.push('', `## ${w.basis[basis]}`) }
    out.push('', `${r.id}. **${r.happens}**`, `   - ${w.order}: ${r.order.join(w.then)}`, `   - ${w.advice}: ${r.advice}`, `   - ${w.often}: ${r.often === 'unknown' ? w.unknown : r.often}. ${w.known[r.known]}. ${w.scenario}: ${r.scenario}`)
  }
  return out.join('\n')
}
