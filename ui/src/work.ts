/** Reads the agent's summary for the page. No words and no elements here, so that a test can ask it. */
import type { Decision, Result, WorkCheck, WorkRow, WorkRun, WorkView } from './types.ts'

/** What shows a row in the real code: `proved` by the three runs of the tool, `red` and `green` by a test the agent names. */
export type Evidence = 'fixed' | 'proved' | 'red' | 'green' | 'none'
export type Row = {
  row: WorkRow; runId: string; run: WorkRun | null; check?: WorkCheck
  finding?: WorkRun['findings'][string]; evidence: Evidence; confirmed: boolean
}
export function rowOf(w: WorkView, main: string, row: WorkRow): Row {
  const runId = row.run ?? w.work.sections?.find((s) => s.id === row.section)?.run ?? main, run = w.runs[runId] ?? null
  const finding = row.finding === undefined ? undefined : run?.findings[row.finding], state = row.test?.state ?? 'none'
  return {
    row, runId, run, check: Object.hasOwn(w.checks, row.id) ? w.checks[row.id] : undefined, finding,
    evidence: finding?.proof === 'fixed' ? 'fixed' : state !== 'none' ? state : finding?.proof === 'red' ? 'proved' : 'none',
    // In a draft nobody agreed to the rules, so nothing can count as proven.
    confirmed: !run?.draft && (finding?.status === 'confirmed' || row.status === 'confirmed'),
  }
}
export type Group = { id: string; title?: string; run?: WorkRun | null; /** The section names a run, or the summary belongs to one. */ mapped: boolean; proven: Row[]; open: Row[] }
/** The rows as they stand on the page. Only an audit is cut into sections, and keeps proven and possible apart. */
export function groupsOf(w: WorkView, main: string): Group[] {
  const all = w.work.rows.map((r) => rowOf(w, main, r))
  if (w.work.kind !== 'audit') return [{ id: '', mapped: true, proven: [], open: all }]
  const part = (id: string, rows: Row[], more: Partial<Group>): Group => ({ id, mapped: false, ...more, proven: rows.filter((r) => r.confirmed), open: rows.filter((r) => !r.confirmed) })
  const sections = (w.work.sections ?? []).map((s) => part(s.id, all.filter((r) => r.row.section === s.id), { title: s.title, mapped: !!s.run, run: s.run ? w.runs[s.run] ?? null : undefined }))
  const rest = all.filter((r) => r.row.section === undefined)
  return rest.length ? [...sections, part('', rest, {})] : sections
}
export const inOrder = (w: WorkView, main: string): Row[] => groupsOf(w, main).flatMap((g) => [...g.proven, ...g.open])

/** The next row without a decision, from the one after `id` on and round to the front. */
export function nextOpen(rows: Row[], decided: Record<string, Decision>, id: string): string | null {
  const at = rows.findIndex((r) => r.row.id === id)
  return [...rows.slice(at + 1), ...rows.slice(0, Math.max(0, at))].find((r) => !Object.hasOwn(decided, r.row.id))?.row.id ?? null
}
export const untried = (rows: Row[]): Row[] => rows.filter((r) => !r.check)

/** The run with the situations that the ways of the summary need on the storm. */
export function withDots(r: Result, dots: WorkView['dots'][string] | undefined): Result {
  if (!dots) return r
  return { ...r, explorations: r.explorations.map((e) => {
    const extra = dots[e.variant] ?? [], known = new Set(e.sample.nodes.map((n) => n.id)), fresh = extra.filter((n) => !known.has(n.id))
    return fresh.length ? { ...e, sample: { ...e.sample, nodes: [...e.sample.nodes, ...fresh] } } : e
  }) }
}

export type ListWords = { draft: string; planned: string; waiting: string; known: string; no: string; advice: string; order: string; test: string; questions: string; notChecked: string; tests: Record<'red' | 'green', string> }
/** The list to take along: what was chosen, with everything one needs to begin. */
export function asText(w: WorkView, main: string, decided: Record<string, Decision>, t: ListWords): string {
  const rows = inOrder(w, main), of = (d: Decision | null) => rows.filter((r) => (decided[r.row.id] ?? null) === d), out = [w.work.title, ...(Object.values(w.runs).some((x) => x?.draft) ? [t.draft] : [])]
  const plan = of('plan')
  if (plan.length) out.push('', t.planned, ...plan.flatMap((r, i) => [`${i + 1}. ${r.row.happens}`, `   ${t.advice}: ${r.row.advice}`, `   ${t.order}: ${r.row.story.map((s) => s.replace(/[.\s]+$/, '')).join(' > ')}`,
    ...(r.row.test?.where && r.row.test.state !== 'none' ? [`   ${t.test}: ${t.tests[r.row.test.state]}, ${r.row.test.where}`] : [])]))
  const plain = (title: string, list: string[]) => { if (list.length) out.push('', title, ...list.map((x) => `- ${x}`)) }
  plain(t.waiting, of(null).map((r) => r.row.happens)); plain(t.known, of('known').map((r) => r.row.happens)); plain(t.no, of('no').map((r) => r.row.happens))
  plain(t.questions, w.work.questions ?? []); plain(t.notChecked, w.work.notChecked)
  return out.join('\n')
}
