/** The scenarios as a Markdown table, CSV, Gherkin or JSON lines. */
import type { MapDoc } from '../contract.ts'
import { entryStep, type Entry, type Merged } from './ideas.ts'
import type { Scenario, ScenarioSet } from './index.ts'
import { ordinaryStart } from './start.ts'
import type { ScenarioWords } from './words.ts'

export const FORMATS = ['table', 'csv', 'gherkin', 'json'] as const
export type Format = typeof FORMATS[number]

const flat = (s: string) => s.replace(/\s+/g, ' ').trim()
/** What a person reads: the ordinary first steps in one sentence, then only the steps that matter. */
type Shown = Pick<Scenario, 'id' | 'title' | 'expected' | 'why' | 'severity'> & { start?: string; steps: string[]; tests: string[]; onMap?: string }
const scenarioShown = (s: Scenario, w: ScenarioWords): Shown => ({ ...s, start: s.start?.text, steps: s.steps.slice(ordinaryStart(s)).map((x) => (x.result === 'refused' ? w.tried(x.text) : x.text)), tests: s.tests ?? [] })
function entryShown(e: Entry, doc: MapDoc, w: ScenarioWords): Shown {
  const of = (ids: string[]) => [...doc.safeguards.filter((s) => ids.includes(s.id)).map((s) => w.testsGuard(s.label)), ...doc.assumptions.filter((a) => ids.includes(a.id)).map((a) => w.testsAssumption(a.text))]
  return { ...e, steps: e.steps.map((x) => entryStep(e, x, w)), tests: of(e.guards ?? []), onMap: onMap(e, doc, w) }
}
function onMap(e: Entry, doc: MapDoc, w: ScenarioWords): string {
  const c = e.check, r = w.result, label = (id: string) => doc.steps.find((s) => s.id === id)?.label ?? id, guard = (id: string) => `"${doc.safeguards.find((s) => s.id === id)?.label ?? doc.assumptions.find((a) => a.id === id)?.text ?? id}"`
  if (e.from === 'tool') return w.byTool
  const said = c.bound !== undefined ? r.bound(doc.bounds.find((b) => b.id === c.bound)?.label ?? c.bound) : c.result === 'outside' || c.result === 'possible' ? r[c.result] : c.at!.sentence ? r[c.result](c.at!.sentence, label(c.at!.step)) : c.result === 'refused' ? r.atStart(label(c.at!.step)) : r.breaks(0, label(c.at!.step))
  return [said, ...(c.refusedBy ? [w.refusedBy(c.refusedBy.map(guard).join(', '))] : []), ...(c.sameIdea ? [w.sameIdea(c.sameIdea)] : []), ...(c.sameTool ? [w.sameTool] : [])].join('; ')
}
const stepsOf = (s: Shown) => [...(s.start ? [flat(s.start)] : []), ...s.steps.map((x, i) => `${i + 1}. ${flat(x)}`)]
const expectedOf = (s: Shown, w: ScenarioWords) => s.expected.map((e) => (e.from === 'rule' ? flat(e.text) : `${w.decide}: ${flat(e.text)}`))
const cells = (s: Shown, w: ScenarioWords, line: string) => [s.id, w.severity[s.severity], ...(s.onMap === undefined ? [] : [flat(s.onMap)]), [`${flat(s.title)}`, ...stepsOf(s)].join(line), expectedOf(s, w).join(line), s.tests.map(flat).join(line), flat(s.why)]

const markdown = (row: string[]) => `| ${row.map((c) => c.replace(/\\/g, '\\\\').replace(/\|/g, '\\|')).join(' | ')} |`
/** RFC 4180. A text that a spreadsheet would run as a formula gets an apostrophe. */
const csv = (row: string[]) => row.map((c) => `"${(/^[=+\-@]/.test(c) ? `'${c}` : c).replace(/"/g, '""')}"`).join(',')

function gherkin(list: Shown[], doc: MapDoc, w: ScenarioWords): string {
  const out = [`# language: ${w.language}`, `${w.feature}: ${flat(doc.title)}`]
  for (const s of list) {
    out.push('', `  # ${flat(s.why)}`, ...s.tests.map((t) => `  # ${flat(t)}`), ...(s.onMap === undefined ? [] : [`  # ${w.onMap}: ${flat(s.onMap)}`]))
    out.push(`  @${s.severity}`, `  ${w.scenario}: ${s.id} ${flat(s.title)}`, `    ${w.given} ${flat(s.start ?? w.atStart)}`)
    s.steps.forEach((x, i) => out.push(`    ${i ? w.and : w.when} ${flat(x)}`))
    expectedOf(s, w).forEach((e, i) => out.push(`    ${i ? w.and : w.thenWord} ${e}`))
  }
  return out.join('\n')
}

function write(list: Shown[], doc: MapDoc, w: ScenarioWords, format: Exclude<Format, 'json'>): string {
  if (format === 'gherkin') return gherkin(list, doc, w)
  const columns = list.some((s) => s.onMap !== undefined) ? w.columns.toSpliced(2, 0, w.onMap) : w.columns
  if (format === 'csv') return [columns, ...list.map((s) => cells(s, w, '\n'))].map(csv).join('\r\n')
  return [markdown(columns), markdown(columns.map(() => '---')), ...list.map((s) => markdown(cells(s, w, '<br>')))].join('\n')
}
export const formatScenarios = (set: ScenarioSet, doc: MapDoc, w: ScenarioWords, format: Format): string =>
  format === 'json' ? set.scenarios.map((s) => JSON.stringify(s)).join('\n') : write(set.scenarios.map((s) => scenarioShown(s, w)), doc, w, format)
/** The merged list of ideas and scenarios. A line of its JSON can be read again as an idea. */
export const formatEntries = (merged: Merged, doc: MapDoc, w: ScenarioWords, format: Format): string =>
  format === 'json' ? merged.entries.map((e) => JSON.stringify(e)).join('\n') : write(merged.entries.map((e) => entryShown(e, doc, w)), doc, w, format)

/** What the map said about the ideas, and what they missed. */
export function mergedText({ entries, summary: s, notCovered }: Merged, doc: MapDoc, w: ScenarioWords): string[] {
  const guard = (id: string) => `"${doc.safeguards.find((x) => x.id === id)?.label ?? doc.assumptions.find((a) => a.id === id)?.text ?? id}" [${id}]`, g = s.guards, r = s.results
  return [
    w.merged(entries.length, entries.filter((e) => e.from === 'idea').length, entries.filter((e) => e.from === 'tool').length), w.results(r.possible, r.refused, r.breaks, r.outside, s.testing), w.same(s.sameIdea, s.sameTool),
    w.guardsBy(g.byIdeas.length + g.onlyByTool.length + g.harmless.length + g.unexamined.length, g.byIdeas.length, g.onlyByTool.length),
    ...(g.onlyByTool.length ? [w.onlyTool(g.onlyByTool.map(guard).join('; '))] : []), ...(g.harmless.length ? [w.harmless(g.harmless.map(guard).join('; '))] : []),
    ...(g.unexamined.length ? [w.guardsMissing(g.unexamined.map(guard).join('; '))] : []),
    ...(s.dropped.length ? [w.dropped(s.dropped.length, s.dropped.join(', '))] : []), ...(notCovered.length ? [w.notCovered(notCovered.join('; '))] : []),
  ]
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
