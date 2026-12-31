/**
 * The agent's summary of a whole work: what the user goes through, row by row. It is the agent's text, so every
 * part that can be checked is checked before it is stored: ids, findings, and above all the ways, which are walked
 * on the map. All mistakes are named at once. Pure; reading and writing is in workStore.ts.
 */
import type { Decision, Finding, MapDoc, Work, WorkRow } from '../contract.ts'

export const KINDS = ['scenarios', 'debug', 'design', 'audit'] as const
export const DECISIONS: readonly Decision[] = ['plan', 'known', 'no']
const KNOWN = ['new', 'known', 'has-test', 'unknown'], STATUS = ['possible', 'confirmed', 'found-in-design', 'idea'], TEST = ['red', 'green', 'none']
const FIELDS = {
  work: ['kind', 'title', 'rows', 'recommendation', 'notChecked', 'questions', 'sections'], section: ['id', 'title', 'run'], test: ['state', 'where'],
  row: ['id', 'happens', 'finding', 'path', 'story', 'often', 'known', 'status', 'test', 'advice', 'section', 'run'],
}
/** The example for --help, and the shape in one look. */
export const WORK_HELP: Work = {
  kind: 'scenarios', title: 'What can happen to an upload', recommendation: 'Fix the cleanup job first.',
  rows: [{ id: 'S1', happens: 'The user loses a file that was shown as saved.', finding: 'F1', path: ['a_begin', 'a_write'], story: ['An upload is slow.', 'It ends just after the cleanup job listed it.'], often: 'unknown', known: 'new', status: 'possible', test: { state: 'none' }, advice: 'Look at the status again before deleting.' }],
  notChecked: ['a full disk'],
}

/** What the check needs to know about a run. */
export type Facts = { /** Explored without the user's ok. */ draft?: boolean; doc: MapDoc; findings: Pick<Finding, 'id' | 'status' | 'path' | 'ruleId'>[] }

const isText = (v: unknown): v is string => typeof v === 'string' && v.trim() !== ''
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const texts = (v: unknown): v is string[] => Array.isArray(v) && v.every(isText)
const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/

/** Runs that are named besides the main one. */
export function runsNamed(input: unknown): string[] {
  if (!isObject(input)) return []
  return [...new Set([input.rows, input.sections].flatMap((l) => (Array.isArray(l) ? l : [])).flatMap((x) => (isObject(x) && isText(x.run) ? [x.run] : [])))]
}
export const runOf = (work: Work, row: WorkRow, main: string): string => row.run ?? work.sections?.find((s) => s.id === row.section)?.run ?? main
/** The steps to walk: those of the row, else those of its finding. Empty: the row was not tried on a map. */
export const wayOf = (row: WorkRow, facts: Facts | undefined): string[] =>
  row.path ?? facts?.findings.find((f) => f.id === row.finding)?.path.map((p) => p.step).filter(Boolean) ?? []

/** `work` is there unless the input is no summary at all. Rows named in `broken` cannot be walked. */
export function readWork(input: unknown, main: string, runs: ReadonlyMap<string, Facts>): { work: Work | null; problems: string[]; broken: Set<string> } {
  const problems: string[] = [], broken = new Set<string>()
  if (!isObject(input)) return { work: null, problems: ['expected one object: {"kind","title","rows","recommendation","notChecked"}'], broken }
  const strange = (x: object, known: string[], where: string) => { for (const k of Object.keys(x)) if (!known.includes(k)) problems.push(`${where}"${k}" is not a known field`) }
  const oneOf = (v: unknown, all: readonly string[], what: string) => { if (!all.includes(v as string)) problems.push(`${what} must be one of ${all.join(', ')}`) }
  strange(input, FIELDS.work, '')
  oneOf(input.kind, KINDS, 'kind')
  if (!isText(input.title)) problems.push('title is missing')
  if (input.recommendation !== undefined && typeof input.recommendation !== 'string') problems.push('recommendation must be a text')
  if (!texts(input.notChecked)) problems.push('notChecked must be a list of texts: what was not looked at')
  if (input.questions !== undefined && !texts(input.questions)) problems.push('questions must be a list of texts')
  const factsOf = (run: unknown, where: string): Facts | undefined => {
    if (run === undefined) return runs.get(main)
    const facts = isText(run) ? runs.get(run) : undefined
    if (!facts) problems.push(`${where}there is no finished run ${JSON.stringify(run)}`)
    return facts
  }

  const sections = new Map<string, unknown>()
  if (input.sections !== undefined && !Array.isArray(input.sections)) problems.push('sections must be a list')
  for (const [i, s] of (Array.isArray(input.sections) ? input.sections : []).entries()) {
    const where = `section ${isObject(s) && isText(s.id) ? s.id : i + 1}: `
    if (!isObject(s) || !isText(s.id) || !ID.test(s.id) || !isText(s.title)) { problems.push(`${where}needs an id (letters, digits, _ and -) and a title`); continue }
    strange(s, FIELDS.section, where)
    if (sections.has(s.id)) problems.push(`${where}the id appears twice`)
    if (s.run !== undefined) factsOf(s.run, where)
    sections.set(s.id, s.run)
  }

  const ids = new Set<string>()
  if (!Array.isArray(input.rows)) problems.push('rows must be a list')
  for (const [i, row] of (Array.isArray(input.rows) ? input.rows : []).entries()) {
    const where = `row ${isObject(row) && isText(row.id) ? row.id : i + 1}: `, bad = (what: string) => problems.push(where + what)
    if (!isObject(row)) { bad('must be an object'); continue }
    strange(row, FIELDS.row, where)
    if (!isText(row.id) || !ID.test(row.id)) bad('needs an id (letters, digits, _ and -)')
    else if (ids.has(row.id)) bad('the id appears twice')
    else ids.add(row.id)
    if (!isText(row.happens)) bad('happens is missing: what the user goes through')
    if (!isText(row.advice)) bad('advice is missing')
    if (!texts(row.story) || row.story.length === 0) bad('story must be a list of short steps')
    if (row.often !== undefined && !isText(row.often)) bad('often must be a text; leave it out if it is not known')
    oneOf(row.known, KNOWN, `${where}known`); oneOf(row.status, STATUS, `${where}status`)
    const test = row.test
    if (test !== undefined) {
      if (!isObject(test)) bad('test must be {"state","where"}')
      else {
        strange(test, FIELDS.test, `${where}test: `)
        oneOf(test.state, TEST, `${where}test.state`)
        if (test.where !== undefined && !isText(test.where)) bad('test.where must be a text')
        else if (['red', 'green'].includes(test.state as string) && !test.where) bad(`a ${test.state} test needs "where": its file and name`)
      }
    }
    const state = isObject(test) ? test.state : 'none'
    if (row.known === 'has-test' && state !== 'red' && state !== 'green') bad('known is "has-test", so test must say which one and whether it is red or green')
    if (row.section !== undefined && !sections.has(row.section as string)) bad(`there is no section ${JSON.stringify(row.section)}`)
    const facts = row.run !== undefined ? factsOf(row.run, where) : sections.get(row.section as string) !== undefined ? runs.get(sections.get(row.section as string) as string) : runs.get(main)
    if (!facts) { broken.add(String(row.id)); continue }
    const finding = row.finding === undefined ? undefined : facts.findings.find((f) => f.id === row.finding)
    if (row.finding !== undefined && !finding) { bad(`the run has no finding ${JSON.stringify(row.finding)}${facts.findings.length ? `; there are: ${facts.findings.map((f) => f.id).join(', ')}` : ''}`); broken.add(String(row.id)) }
    // "Confirmed" is a claim about the real code. Something must have shown it there.
    if (row.status === 'confirmed' && facts.draft) bad('"confirmed" is not possible: its run is a draft, the user has not agreed to the rules')
    else if (row.status === 'confirmed' && finding?.status !== 'confirmed' && state !== 'red') bad('"confirmed" needs a finding that "prove" confirmed, or a red test on the unchanged code')
    if (row.path !== undefined) {
      if (!texts(row.path) || row.path.length === 0) { bad('path must be a list of step ids; leave it out if the map has no such steps'); broken.add(String(row.id)) }
      else for (const id of new Set(row.path)) if (!facts.doc.steps.some((s) => s.id === id)) { bad(`the map has no step "${id}"`); broken.add(String(row.id)) }
    }
  }
  return { work: input as Work, problems, broken }
}

/** A way that the map did not walk to its end. */
export const refusedText = (row: string, stop: { at: number; step: string; bound?: string }): string => stop.bound === undefined
  ? `row ${row}: the map does not take step ${stop.at} "${stop.step}" there. Correct the path, or leave it out; then the row is shown as not tried on the map`
  : `row ${row}: at step ${stop.at} "${stop.step}" the map runs out of room (${stop.bound}). Raise that number and explore again, or leave the path out`
