/** Reads a result the strict way. The page never shows something cleaner than the data allows. */
import type { Exploration, Finding, PathStep, Result, StateView, Verdict } from './types.ts'

export type Doubt = 'control' | 'untested' | 'idle-step' | 'stuck' | 'broken-rule' | null
export function verdictOf(ex: Exploration, r: Result): { verdict: Verdict; doubt: Doubt } {
  if (!ex.controlRuleCaught) return { verdict: 'BROKEN_MAP', doubt: ex.verdict === 'BROKEN_MAP' ? null : 'control' }
  if (ex.verdict !== 'NO_BUG_PATH') return { verdict: ex.verdict, doubt: null }
  if (ex.rules.some((x) => x.outcome === 'broken')) return { verdict: 'POSSIBLE_BUG', doubt: 'broken-rule' }
  if (ex.stuck.count > 0 || (ex.recovery?.hopeless ?? 0) > 0) return { verdict: 'POSSIBLE_BUG', doubt: 'stuck' }
  if (ex.rules.some((x) => x.outcome === 'untested' && !cannotBreak(ex, x.id)) || !ex.rules.some((x) => x.outcome === 'held') || r.map.rules.some((m) => !ex.rules.some((x) => x.id === m.id))) return { verdict: 'UNDECIDED', doubt: 'untested' }
  if (ex.steps.some((s) => s.changedState === 0 && !r.map.steps.find((m) => m.id === s.id)?.offReason)) return { verdict: 'UNDECIDED', doubt: 'idle-step' }
  return { verdict: 'NO_BUG_PATH', doubt: null }
}

/** The reason why this map can never break the rule. Empty when the engine did not accept that claim: then the rule is simply untested. */
export function cannotBreak(ex: Exploration | undefined, id: string): string | undefined {
  const x = ex?.rules.find((y) => y.id === id)
  const refused = ex?.gates?.some((g) => (g.code === 'claim-wrong' || g.code === 'claim-unproven') && g.ids.includes(id))
  return x?.outcome === 'untested' && !refused ? x.cannotBreak : undefined
}

/** The search a finding was made in, and the state its path starts from. A fix can bring new bugs, those live in the second search. */
export function homeOf(f: Finding, r: Result): { side: 'before' | 'after'; start?: StateView } {
  const key = (p?: PathStep[]) => p?.filter((x) => x.step).map((x) => x.step).join('\n'), own = key(f.path)
  const places = r.explorations.flatMap((e) => [...e.rules.filter((x) => x.id === f.ruleId), ...(f.ruleId === 'stuck' ? [e.stuck, e.recovery ?? {}] : [])].map((x: { path?: PathStep[]; start?: StateView }) => ({ side: e.variant, start: x.start, path: x.path })))
  const hit = places.find((x) => x.path && key(x.path) === own) ?? places.find((x) => x.path)
  return hit ? { side: hit.side, start: hit.start } : { side: 'before' }
}

/** Why the run did not end clean, in the reader's language, with the names of what it is about. */
export function reasons(ex: Exploration | undefined, r: Result, t: { gate: Record<string, string> }): string[] {
  if (!ex) return []
  if (!ex.gates?.length) return ex.reason ? [ex.reason] : []
  const name = (id: string) => r.map.steps.find((s) => s.id === id)?.label ?? r.map.rules.find((x) => x.id === id)?.text ?? r.map.bounds.find((b) => b.id === id)?.label ?? id
  return ex.gates.map((g) => { const base = t.gate[g.code] ?? g.text; return g.ids.length && !base.endsWith('.') ? `${base}: ${g.ids.map(name).join('; ')}` : base })
}

/** The second search tried a fix that no finding carries as a code change: it exists on the map only. */
export const onlyPlanned = (r: Result) => !r.findings.some((f) => f.fix)

export const proven = (f: Finding) => f.proof?.overlappedOld === 'red' && (f.proof.serialOld === 'green' || f.proof.serialOld === 'red')
/** Fixed means all of: confirmed, the three proof runs came out red, green, green, and the fixed map was explored without a broken rule for it. */
export function fixState(f: Finding, r: Result): 'fixed' | 'not-shown' | 'none' {
  if (!f.fix) return 'none'
  const after = r.explorations.find((e) => e.variant === 'after')
  const held = after?.controlRuleCaught && (f.ruleId === 'stuck' ? verdictOf(after, r).verdict === 'NO_BUG_PATH' : after.rules.find((x) => x.id === f.ruleId)?.outcome === 'held')
  return f.status === 'confirmed' && proven(f) && f.proof?.serialOld === 'green' && f.proof.overlappedFixed === 'green' && held ? 'fixed' : 'not-shown'
}
const RANK: Record<Finding['status'], number> = { confirmed: 0, possible: 1, masked: 2, 'env-insufficient': 3, unknown: 4, accepted: 5, 'map-wrong': 6, 'rule-wrong': 7 }
export const ordered = (r: Result) => [...r.findings].sort((a, b) => RANK[a.status] - RANK[b.status])

/** What the list of runs needs to know about a finished run. */
export function tally(r: Result) {
  const s = summary(r), findings: Partial<Record<Finding['status'], number>> = {}
  for (const f of r.findings) findings[f.status] = (findings[f.status] ?? 0) + 1
  return { before: s.before ? verdictOf(s.before, r).verdict : null, after: s.after ? verdictOf(s.after, r).verdict : null, findings, fixed: s.fixed.length, codeChanged: !onlyPlanned(r) }
}

export function summary(r: Result) {
  const before = r.explorations.find((e) => e.variant === 'before') ?? r.explorations[0]
  const after = r.explorations.find((e) => e.variant === 'after')
  const latest = after ?? before
  const confirmed = r.findings.filter((f) => f.status === 'confirmed')
  const possible = r.findings.filter((f) => f.status === 'possible')
  return {
    before, after, latest, now: latest ? verdictOf(latest, r) : { verdict: 'UNDECIDED' as Verdict, doubt: null },
    confirmed, possible, fixed: confirmed.filter((f) => fixState(f, r) === 'fixed'), bound: r.binding.state !== 'UNBOUND',
  }
}
