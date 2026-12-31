/** The scenarios as a Markdown table, CSV, Gherkin or JSON lines. */
import type { MapDoc } from '../contract.ts'
import type { Scenario, ScenarioSet } from './index.ts'
import type { ScenarioWords } from './words.ts'

export const FORMATS = ['table', 'csv', 'gherkin', 'json'] as const
export type Format = typeof FORMATS[number]

const flat = (s: string) => s.replace(/\s+/g, ' ').trim()
const stepsOf = (s: Scenario, w: ScenarioWords) => s.steps.map((x, i) => `${i + 1}. ${flat(x.result === 'refused' ? w.tried(x.text) : x.text)}`)
const expectedOf = (s: Scenario, w: ScenarioWords) => s.expected.map((e) => (e.from === 'rule' ? flat(e.text) : `${w.decide}: ${flat(e.text)}`))
const cells = (s: Scenario, w: ScenarioWords, line: string) => [s.id, w.severity[s.severity], stepsOf(s, w).join(line), expectedOf(s, w).join(line), flat(s.why)]

const markdown = (row: string[]) => `| ${row.map((c) => c.replace(/\\/g, '\\\\').replace(/\|/g, '\\|')).join(' | ')} |`
/** RFC 4180. A text that a spreadsheet would run as a formula gets an apostrophe. */
const csv = (row: string[]) => row.map((c) => `"${(/^[=+\-@]/.test(c) ? `'${c}` : c).replace(/"/g, '""')}"`).join(',')

function gherkin(set: ScenarioSet, doc: MapDoc, w: ScenarioWords): string {
  const out = [`# language: ${w.language}`, `${w.feature}: ${flat(doc.title)}`]
  for (const s of set.scenarios) {
    out.push('', `  # ${flat(s.why)}`, `  @${s.severity}`, `  ${w.scenario}: ${s.id} ${flat(s.title)}`, `    ${w.given} ${w.atStart}`)
    s.steps.forEach((x, i) => out.push(`    ${i ? w.and : w.when} ${flat(x.result === 'refused' ? w.tried(x.text) : x.text)}`))
    expectedOf(s, w).forEach((e, i) => out.push(`    ${i ? w.and : w.thenWord} ${e}`))
  }
  return out.join('\n')
}

export function formatScenarios(set: ScenarioSet, doc: MapDoc, w: ScenarioWords, format: Format): string {
  if (format === 'json') return set.scenarios.map((s) => JSON.stringify(s)).join('\n')
  if (format === 'gherkin') return gherkin(set, doc, w)
  if (format === 'csv') return [w.columns, ...set.scenarios.map((s) => cells(s, w, '\n'))].map(csv).join('\r\n')
  return [markdown(w.columns), markdown(w.columns.map(() => '---')), ...set.scenarios.map((s) => markdown(cells(s, w, '<br>')))].join('\n')
}

/** What was reached and, above all, what was not. */
export function coverageText(set: ScenarioSet, doc: MapDoc, w: ScenarioWords): string[] {
  const c = set.coverage, label = (id: string) => doc.steps.find((s) => s.id === id)?.label ?? id
  const guard = (id: string) => doc.safeguards.find((s) => s.id === id)?.label ?? doc.assumptions.find((a) => a.id === id)?.text ?? id
  return [
    w.coverage(set.scenarios.length, c.covered, c.targets, w.level[c.level]),
    ...(c.uncovered ? [w.uncovered(c.uncovered, c.missing.slice(0, 5).join(', '))] : []),
    ...(c.guards ? [
      w.guards(c.guards.covered, c.guards.targets), ...(c.guards.missing.length ? [w.guardsMissing(c.guards.missing.join(', '))] : []),
      ...(c.guards.harmless.length ? [w.harmless(c.guards.harmless.map((id) => `"${guard(id)}" [${id}]`).join('; '))] : []),
      ...c.guards.unexamined.map((u) => w.unexamined(guard(u.id), u.reason)),
    ] : []),
    ...(c.afterBreak ? [w.afterBreak(c.afterBreak)] : []),
    ...(c.neverPossible.length ? [w.neverPossible(c.neverPossible.map(label).join('; '))] : []),
    w.onlyOrder,
    ...(set.notCovered.length ? [w.notCovered(set.notCovered.join('; '))] : []),
  ]
}
