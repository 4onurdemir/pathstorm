/**
 * What the list of runs says about one run. The same strict reading as the report page
 * (ui/src/judge.ts); a test compares the two.
 */
import type { Exploration, Finding, Result, Status, Verdict } from '../contract.ts'

export function strictVerdict(e: Exploration, r: Result): Verdict {
  if (!e.controlRuleCaught) return 'BROKEN_MAP'
  if (e.verdict !== 'NO_BUG_PATH') return e.verdict
  if (e.rules.some((x) => x.outcome === 'broken') || e.stuck.count > 0 || (e.recovery?.hopeless ?? 0) > 0) return 'POSSIBLE_BUG'
  const refused = (id: string) => e.gates?.some((g) => (g.code === 'claim-wrong' || g.code === 'claim-unproven') && g.ids.includes(id))
  const open = e.rules.some((x) => x.outcome === 'untested' && !(x.cannotBreak && !refused(x.id)))
  if (open || !e.rules.some((x) => x.outcome === 'held') || r.map.rules.some((m) => !e.rules.some((x) => x.id === m.id))) return 'UNDECIDED'
  return e.steps.some((s) => s.changedState === 0 && !r.map.steps.find((m) => m.id === s.id)?.offReason) ? 'UNDECIDED' : 'NO_BUG_PATH'
}

/** Confirmed on the old code, green on the fixed code, and the map with the fix holds the rule. */
export function isFixed(f: Finding, r: Result): boolean {
  const after = r.explorations.find((e) => e.variant === 'after')
  if (!f.fix || f.status !== 'confirmed' || !after?.controlRuleCaught) return false
  if (f.proof?.overlappedOld !== 'red' || f.proof.serialOld !== 'green' || f.proof.overlappedFixed !== 'green') return false
  return f.ruleId === 'stuck' ? strictVerdict(after, r) === 'NO_BUG_PATH' : after.rules.some((x) => x.id === f.ruleId && x.outcome === 'held')
}

export type Tally = { before: Verdict | null; after: Verdict | null; findings: Partial<Record<Status, number>>; fixed: number; codeChanged: boolean }
export function tally(r: Result): Tally {
  const of = (variant: 'before' | 'after') => { const e = r.explorations.find((x) => x.variant === variant); return e ? strictVerdict(e, r) : null }
  const findings: Tally['findings'] = {}
  for (const f of r.findings) findings[f.status] = (findings[f.status] ?? 0) + 1
  return { before: of('before'), after: of('after'), findings, fixed: r.findings.filter((f) => isFixed(f, r)).length, codeChanged: r.findings.some((f) => f.fix) }
}
