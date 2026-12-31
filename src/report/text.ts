/**
 * The report as text. The order is fixed: result, tie to the code and what was not looked at;
 * what was loosened; open decisions; assumptions and numbers; confirmed, then possible bugs;
 * the fix; what was set aside.
 */
import type { Binding, Exploration, Finding, MapDoc, WorkView } from '../contract.ts'
import { fieldLabel, valueText } from '../words.ts'
import type { Lang } from '../cli/text.ts'
import { reportWords, type Words } from './words.ts'
import type { FullRun } from './run.ts'

const capital = (s: string, w: Words) => s.charAt(0).toLocaleUpperCase(w === reportWords.tr ? 'tr' : 'en') + s.slice(1)

/** The tie to the code always comes with its two numbers, the agent's own choices and unmapped writes. */
export function bindingLines(b: Binding, w: Words, map?: MapDoc): string[] {
  const more = b as Binding & { calls?: Record<string, string>; when?: string[]; skip?: string[]; notObserved?: string[]; unmappedWrites?: string[] }
  const out = [`${w.binding}: ${w.bound[b.state]} (${b.checked}/${b.total}). ${b.state === 'UNBOUND' ? w.notCompared : `${capital(w.counted(b.checked, b.total), w)}.`}`]
  const calls = Object.entries(more.calls ?? {}).map(([k, v]) => `${k} = ${v}`)
  const picks = [[w.calls, calls], [w.when, more.when], [w.skip, more.skip], [w.notObserved, more.notObserved?.map((n) => (map ? fieldLabel(map, n) : n))]] as const
  if (picks.some(([, list]) => list?.length)) out.push(`  ${w.choices}:`, ...picks.filter(([, l]) => l?.length).map(([head, l]) => `  - ${head}: ${l!.join('; ')}`))
  if (more.unmappedWrites?.length) out.push(`  ${w.unmapped}: ${more.unmappedWrites.join('; ')}`)
  return out
}

function explorationLines(e: Exploration, w: Words): string[] {
  const out = [`${e.variant === 'after' ? w.after : w.before}: ${w.verdict[e.verdict]}.`, `  ${w.numbers(e.states, e.edges, e.depth)}${e.verdict === 'PARTIAL' ? `; ${w.upTo(e.depth)}` : ''}`]
  if (e.reason) out.push(`  ${w.why}: ${e.reason}`)
  return out
}

export function reportText(run: FullRun, lang: Lang): string {
  const w = reportWords[lang], r = run.result, out: string[] = []
  const part = (title: string, lines: string[]) => { if (lines.length) out.push('', `## ${title}`, ...lines) }
  const ruleText = (id: string) => id === 'stuck' ? w.stuckRule : r.map.rules.find((x) => x.id === id)?.text ?? id

  // 1. Result, tie to the code, what was not looked at.
  out.push(`# ${w.title}: ${r.map.title}`, `${w.map}: ${r.map.id} · ${w.run}: ${run.runId}`, '')
  if (run.state === 'running') out.push(w.running)
  for (const e of r.explorations) out.push(...explorationLines(e, w))
  out.push(...withFixLine(run, w), ...bindingLines(r.binding, w, r.map))
  if (run.bound) out.push(...boundLines(run, w))
  out.push(`${w.notCovered}: ${r.notCovered.length ? r.notCovered.join('; ') : w.nothingNamed}`)

  // The summary of the agent with what the user decided; only a run that has one shows it.
  if (r.work) part(`${w.work}: ${r.work.work.title}`, workLines(r.work, w))

  // 2. Loosened or disputed.
  part(w.loosened, r.loosened.map((l) => `- ${l}`))
  // 3. Open decisions.
  part(w.decisions, r.pendingDecisions.map((l) => `- ${l}`))

  // 4. What the result rests on.
  const last = r.explorations.at(-1)
  const basis: string[] = [run.context?.example ? w.exampleRun : run.context?.draft ? w.draftRun : run.context?.approval ? `${w.agreed(run.context.approval.userReply, run.context.approval.at)}${run.context.approval.relayedBy ? ` ${w.relayed(run.context.approval.relayedBy)}` : ''}` : w.noApproval]
  for (const a of r.map.assumptions) {
    const row = r.assumptionTable.find((x) => x.assumption === a.id)
    basis.push(`- ${w.assumption}: ${a.text}${row ? ` (${w.without}: ${w.verdict[row.withoutIt].split(':')[0]}${row.brokenRules.length ? `, ${w.breaks} ${row.brokenRules.join(', ')}` : ''}${row.noEffect ? `, ${w.noEffect}` : ''})` : ''}`)
  }
  for (const b of r.map.bounds) {
    const full = last?.boundsHit.find((x) => x.id === b.id)?.times ?? 0, row = r.boundTable?.find((x) => x.bound === b.id)
    basis.push(`- ${w.bound1}: ${b.label} = ${b.value}. ${b.why}${full ? ` (${w.hit(full)})` : ''}${row ? ` (${w.raised(row.tried, w.verdict[row.verdict].split(':')[0]!)})` : ''}${row?.silent ? ` ${w.silent}` : ''}`)
  }
  part(w.basis, basis)
  part(w.changedMap, run.changed.map((l) => `- ${l}`))
  part(w.rules, r.map.rules.map((rule) => {
    const each = (say: (e: Exploration) => string) => r.explorations.map((e) => `${r.explorations.length > 1 ? `${e.variant === 'after' ? w.after : w.before}: ` : ''}${say(e)}`).join(' · ')
    return `- ${rule.text} [${rule.id}] ${each((e) => { const o = e.rules.find((x) => x.id === rule.id); return o?.cannotBreak ? w.cannotBreak(o.cannotBreak) : w.outcome[o?.outcome ?? 'untested'] })}`
  }).concat(r.explorations.map((e) => `- ${w.stuckRule} [stuck] ${r.explorations.length > 1 ? `${e.variant === 'after' ? w.after : w.before}: ` : ''}${stuckWords(e, w)}`)))
  part(w.guards, [...new Set(r.safeguardTable.map((s) => s.safeguard))].map((id) => {
    const rows = r.safeguardTable.filter((s) => s.safeguard === id), alarms = rows.filter((s) => s.alarm && !s.alreadyBroken).map((s) => (s.rule === 'stuck' ? w.stuckRule : s.rule))
    return `- ${r.map.safeguards.find((s) => s.id === id)?.label ?? id}: ${alarms.length ? w.guardAlarm(alarms.join(', ')) : w.guardQuiet}`
  }))

  // 5. Bugs, confirmed first. 6. The fix. 7. What was set aside.
  const isOpen = (f: Finding) => f.status === 'possible' || f.status === 'unknown'
  const isOut = (f: Finding) => !isOpen(f) && f.status !== 'confirmed'
  const show = (list: Finding[]) => list.length ? list.flatMap((f) => findingLines(f, w, r.map, ruleText, (id) => r.map.actors.find((a) => a.id === id)?.label ?? id)) : [w.none]
  part(w.confirmed, show(r.findings.filter((f) => f.status === 'confirmed')))
  part(w.possible, show(r.findings.filter(isOpen)))
  const fixes: string[] = []
  for (const f of r.findings) if (f.fix) fixes.push(`- ${f.id}: ${f.fix.summary} (${f.fix.testedOnMapFirst ? w.onMap : w.notOnMap})`)
  if (r.fixDiff?.newlyAllowed.length) fixes.push(`${w.newlyAllowed}:`, ...r.fixDiff.newlyAllowed.map((l) => `- ${l}`))
  if (r.fixDiff?.newlyRefused.length) fixes.push(`${w.newlyRefused}:`, ...r.fixDiff.newlyRefused.map((l) => `- ${l}`))
  part(w.fix, fixes)
  part(w.dropped, r.findings.filter(isOut).map((f) => `- ${f.id} [${f.ruleId}] ${w.status[f.status]}: ${f.summary ?? f.actual}`))
  return out.join('\n')
}

function workLines({ work, checks, decisions }: WorkView, w: Words): string[] {
  const rows = work.rows.map((row) => {
    const check = checks[row.id], d = decisions[row.id], about = [d ? w.decided[d] : w.undecided, ...(check ? (check.breaks.length || row.finding ? [] : [w.breaksNone]) : [w.offMap])]
    return `- ${row.id} [${about.join('; ')}] ${row.happens} ${row.advice}`
  })
  return [...rows, ...(work.questions?.length ? [`${w.questions}:`, ...work.questions.map((q) => `- ${q}`)] : []), ...(work.notChecked.length ? [`${w.notCovered}:`, ...work.notChecked.map((q) => `- ${q}`)] : [])]
}
/** Said to the agent when it hands the summary in. */
export function workNotes(done: { rows: number; walked: number; offMap: string[]; harmless: string[]; undrawn: string[]; forgotten: string[] }, lang: Lang): string[] {
  const w = reportWords[lang]
  return [w.workSaved(done.rows, done.walked), ...([['offMap', w.workOff], ['harmless', w.workHarmless], ['undrawn', w.workUndrawn], ['forgotten', w.workForgotten]] as const).flatMap(([k, say]) => (done[k].length ? [say(done[k].join(', '))] : []))]
}

/** Without this line a fix that breaks a rule would vanish from the report of a cut run. */
const withFixLine = (run: FullRun, w: Words) => run.state !== 'finished' && run.foundWithFix.length ? [`${w.after}: ${w.cutWithFix(run.foundWithFix.join(', '))}`] : []

/** Whether work can get stuck is asked in every run, so it is always answered, also when nothing is wrong. */
function stuckWords(e: Exploration, w: Words): string {
  const say = [...(e.stuck.count ? [w.stuckNow(e.stuck.count)] : []), ...(e.recovery?.hopeless ? [w.hopeless(e.recovery.hopeless)] : []), ...((e.stuck.atBound ?? 0) + (e.recovery?.atBound ?? 0) ? [w.stuckAtBound((e.stuck.atBound ?? 0) + (e.recovery?.atBound ?? 0))] : [])]
  if (say.length) return say.join('; ')
  return e.verdict === 'PARTIAL' || e.verdict === 'BROKEN_MAP' || !e.controlRuleCaught || e.gates?.some((g) => g.code === 'stuck-check-empty') ? w.outcome.untested : w.outcome.held
}

function boundLines(run: FullRun, w: Words): string[] {
  const b = run.bound!, out: string[] = []
  if (b.reason) out.push(`  ${w.why}: ${b.reason}`)
  if (b.difference) out.push(`  ${w.difference}: ${JSON.stringify(b.difference)}`)
  if (b.splitWrites?.length) out.push(`  ${w.split}: ${b.splitWrites.join('; ')}`)
  if (b.races.length) out.push(`  ${w.races}: ${b.races.filter((r) => r.fits).length}/${b.races.length}`, ...b.races.map((r) => `  - ${r.name}: ${r.fits === null ? w.fitsUnknown : r.fits ? w.fits : w.fitsNot}${r.reason ? ` (${r.reason})` : ''}`))
  out.push(...b.notes.map((n) => `  ${n}`))
  return out
}

function findingLines(f: Finding, w: Words, map: MapDoc, ruleText: (id: string) => string, actor: (id: string) => string): string[] {
  const raw = (k: 'actual' | 'expected') => (f.automatic?.includes(k) ? ` (${w.byTool})` : '')
  const out = [`### ${f.id}: ${ruleText(f.ruleId)}`, ...(f.summary ? [`${w.summary}: ${f.summary}`] : []), `${w.harm}: ${f.harm}`, `${w.actual}: ${f.actual}${raw('actual')}`, `${w.expected}: ${f.expected}${raw('expected')}`, `${w.origin}: ${w.origins[f.origin]} · ${w.status[f.status]}`]
  if (f.path.length) out.push(w.steps, ...f.path.map((p, i) => `${i + 1} | ${actor(p.actor)} | ${p.label} | ${p.changed.map((k) => `${fieldLabel(map, k)}: ${valueText(map, k, p.state[k], w.yesNo)}`).join(', ') || w.nothingVisible}`))
  if (f.afterFix) {
    const a = f.afterFix, say = [a.replaced ? w.goneOrder(a.refused!.label) : a.refused ? w.stopsAt(a.path.length + 1, a.refused.label) : w.runsOn]
    if (a.differs) say.push(w.from(a.differs.index + 1, a.differs.fields.map((k) => `${fieldLabel(map, k)}: ${valueText(map, k, a.path[a.differs!.index]!.state[k], w.yesNo)}`).join(', ')))
    if (a.because) say.push(`${w.because}: ${a.because.join('; ')}`)
    if (a.breaks.length) say.push(w.alsoBreaks(a.breaks.map(ruleText).join('; ')))
    out.push(`${w.sameOrder}: ${say.join('. ')}`)
  }
  if (f.refs.length) out.push(`${w.code}: ${f.refs.map((r) => `${r.file}:${r.line}`).join(', ')}`)
  if (f.proof) {
    const p = f.proof as typeof f.proof & { holds?: { before: string; colour: keyof Words['colours'] }[] }
    out.push(`${w.proof}: ${[p.overlappedOld, p.serialOld, p.overlappedFixed].map((c, i) => `${w.proofRuns[i]}: ${w.colours[c]}`).join(' · ')}`)
    for (const h of p.holds ?? []) if (h.colour !== 'green') out.push(`  ${w.holds} ${h.before}: ${w.colours[h.colour]}`)
    if (p.output) out.push(`  ${p.output}`)
  }
  return out
}

/** A few lines for the terminal and for agents: everything that may not be missed, and nothing else. */
export function shortText(run: FullRun, lang: Lang): string {
  const w = reportWords[lang], r = run.result, out: string[] = []
  for (const e of r.explorations) out.push(...explorationLines(e, w))
  out.push(...withFixLine(run, w), ...bindingLines(r.binding, w, r.map), `${w.notCovered}: ${r.notCovered.join('; ') || w.nothingNamed}`)
  if (r.loosened.length) out.push(`${w.loosened}:`, ...r.loosened.map((l) => `- ${l}`))
  if (run.changed.length) out.push(`${w.changedMap}: ${run.changed.length}`)
  for (const f of r.findings) out.push(`${f.id} [${f.ruleId}] ${w.status[f.status]}: ${f.summary ?? f.harm}${f.path.length ? ` (${f.path.map((p) => p.step).join(' > ')})` : ''}`)
  return out.join('\n')
}
