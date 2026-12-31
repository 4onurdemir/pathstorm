/**
 * Turns what a map program said into a verdict. No process and no file is touched here.
 *
 * Order of precedence: a broken map says nothing; a way to break a rule stands even when the run was
 * cut short; a cut run is partial; an empty check is undecided; only then may "no bug path" be said.
 */
import type { Exploration, Gate, GateCode, MapDoc, PathStep, StateView, Verdict } from '../contract.ts'
import type { Declared, ExampleRun, ProgramRun, RawPath } from './program.ts'

export type Evidence = {
  doc: MapDoc
  variant: 'before' | 'after'
  fixes: string[]
  run: ProgramRun
  /** Rules whose forbidden example raised their own alarm somewhere: in this variant or in a loosened one. */
  canFail: Set<string>
  /** Rules whose allowed example could be played before the fix. */
  allowedBefore?: Set<string>
  /** Bounds that cut the map without any step saying so, and bounds where that could not be found out. */
  silentBounds: string[]
  uncheckedBounds: string[]
  crash?: { path: string[]; step: string | null; message: string }
  /** For rules with `cannotBreak`: a way that breaks it in a looser variant, or null if a variant could not be explored to its end. Absent: the claim holds. */
  claims?: Map<string, { variant: string; path: string[] } | null>
}

/** Differences between map.json and map.blood, both ways. */
export function idProblems(doc: MapDoc, d: Declared): string[] {
  const out: string[] = []
  const compare = (what: string, json: string[], blood: string[]) => {
    for (const id of json) if (!blood.includes(id)) out.push(`${what} "${id}" is in map.json but not in map.blood`)
    for (const id of blood) if (!json.includes(id)) out.push(`${what} "${id}" is in map.blood but not in map.json`)
    for (const id of new Set(blood)) if (blood.indexOf(id) !== blood.lastIndexOf(id)) out.push(`${what} "${id}" appears twice in map.blood`)
  }
  compare('step', doc.steps.map((s) => s.id), d.steps)
  compare('rule', doc.rules.map((r) => r.id), d.rules)
  compare('safeguard', doc.safeguards.filter((s) => !s.planned).map((s) => s.id), d.safeguards)
  compare('planned safeguard', doc.safeguards.filter((s) => s.planned).map((s) => s.id), d.planned)
  compare('assumption', doc.assumptions.map((a) => a.id), d.assumptions)
  compare('bound', doc.bounds.map((b) => b.id), [...d.bounds, ...d.missingBounds])
  compare('rule with a "when" condition (rule_when)', doc.rules.filter((r) => r.when).map((r) => r.id), d.when)
  return out
}

export function toPath(doc: MapDoc, raw: RawPath): PathStep[] {
  let before = raw.start
  return raw.path.map(({ step, state }) => {
    const known = doc.steps.find((s) => s.id === step)
    const changed = Object.keys(state).filter((k) => state[k] !== before[k])
    before = state
    return { step, actor: known?.actor ?? '', label: known?.label ?? step, state, changed }
  })
}

const quote = (ids: string[]) => ids.map((id) => `"${id}"`).join(', ')

/** Allowed examples that do not hold: not playable, or the rule raises its alarm on them. */
export function badAllowed(examples: ExampleRun[]): { rule: string; why: 'alarm' | 'refused'; text: string }[] {
  return examples.filter((e) => e.kind === 'allowed' && (e.alarm || e.played < e.of)).map((e) => e.played < e.of
    ? { rule: e.rule, why: 'refused' as const, text: `the allowed example of rule "${e.rule}" cannot be played: step ${e.played + 1} is refused` }
    : { rule: e.rule, why: 'alarm' as const, text: `rule "${e.rule}" raises its alarm on its own allowed example` })
}

export function decide(e: Evidence): Exploration {
  const { doc, run } = e
  const s = run.summary
  const gates: { broken: Gate[]; cut: Gate[]; empty: Gate[] } = { broken: [], cut: [], empty: [] }
  const add = (list: Gate[], code: GateCode, ids: string[], text: string) => { list.push({ code, ids, text }) }
  const finished = run.ending === 'finished' && s !== null

  // A broken map.
  const ids = run.declared ? idProblems(doc, run.declared) : []
  if (ids.length > 0) add(gates.broken, 'ids-differ', [], ids.join('; '))
  if (run.ending === 'crash') {
    const c = e.crash
    const where = c ? ` It happened ${c.step ? `in step "${c.step}"` : 'while a rule, done or show looked at the state'} after ${c.path.length === 0 ? 'the start' : c.path.join(', ')}.` : ''
    add(gates.broken, 'crash', c?.step ? [c.step] : [], `the map crashed: ${(c?.message ?? run.message).split('\n')[0]}.${where}`)
  }
  if (finished && s.states === 0) add(gates.broken, 'no-start', [], 'the map has no start state')
  if (s?.mismatch) add(gates.broken, 'engine-mismatch', [], 'the engine and the kit do not agree on the states; does a step depend on anything but the state?')
  for (const bad of badAllowed(run.examples)) {
    if (e.variant === 'after' && e.allowedBefore?.has(bad.rule)) add(gates.empty, 'fix-refuses-allowed', [bad.rule], `with the fix, ${bad.text}${bad.why === 'refused' ? '; if the fix only changes the order of the steps, write that order as allowedAfter' : ''}`)
    else add(gates.broken, 'allowed-example', [bad.rule], bad.text)
  }
  if (finished && s.states > 0 && !run.controlCaught) add(gates.broken, 'control-not-caught', [], 'the control rule, false on purpose, was not caught: nothing ever changes in this map')

  // A run that was cut.
  if (run.ending === 'stopped') add(gates.cut, 'stopped', [], 'the run was stopped')
  if (run.ending === 'killed') add(gates.cut, 'killed', [], `the run was killed from outside (${run.message})`)
  if (run.ending === 'memory') add(gates.cut, 'memory', [], 'the run reached its memory limit')
  if (finished && !s.complete) add(gates.cut, 'state-limit', [], `the run stopped at its limit of ${s.states} states`)
  const complete = finished && s.complete

  // Checks that would pass without having checked anything.
  const steps = doc.steps.map((step) => {
    const at = run.declared?.steps.indexOf(step.id) ?? -1
    return { id: step.id, changedState: (at >= 0 && s?.changed[at]) || 0 }
  })
  const untested = new Set<string>()
  const whenSeen = new Map<string, boolean | null>()
  for (const rule of doc.rules) {
    const at = run.declared?.rules.indexOf(rule.id) ?? -1
    const seen = rule.when ? (at >= 0 && (s?.when[at] ?? 0) > 0) : null
    whenSeen.set(rule.id, seen)
    if (rule.cannotBreak !== undefined) {
      untested.add(rule.id)
      const wrong = e.claims?.get(rule.id)
      if (wrong) add(gates.empty, 'claim-wrong', [rule.id], `rule "${rule.id}" can be broken after all, ${wrong.variant}: ${wrong.path.join(', ')}. Remove cannotBreak and use this as its forbidden example`)
      else if (wrong === null) add(gates.empty, 'claim-unproven', [rule.id], `whether rule "${rule.id}" can be broken could not be found out: a looser variant is too large`)
      continue
    }
    if (complete && seen === false) { untested.add(rule.id); add(gates.empty, 'when-never-true', [rule.id], `the condition of rule "${rule.id}" never occurred`) }
    if (!e.canFail.has(rule.id) && !run.found.has(rule.id)) { untested.add(rule.id); add(gates.empty, 'rule-cannot-fail', [rule.id], `the forbidden example of rule "${rule.id}" never raises its alarm, not even with every safeguard and assumption off`) }
  }
  if (complete) {
    const other = e.variant === 'before' ? 'after' : 'before'
    const about = (id: string) => doc.steps.find((d) => d.id === id)
    const dead = steps.filter((x) => x.changedState === 0 && !about(x.id)?.offReason && about(x.id)?.only !== other).map((x) => x.id)
    const misplaced = steps.filter((x) => x.changedState > 0 && about(x.id)?.only === other).map((x) => x.id)
    if (misplaced.length > 0) add(gates.empty, 'step-wrong-variant', misplaced, `marked "only ${other}" the fix, but possible ${e.variant} it: ${quote(misplaced)}`)
    if (dead.length > 0) add(gates.empty, 'step-never-changes', dead, `never changed the state: ${quote(dead)}`)
    if (e.silentBounds.length > 0) add(gates.empty, 'silent-bound', e.silentBounds, `raising ${quote(e.silentBounds)} by one makes the map larger, but no step ever answered .Full: the bound cuts silently`)
    if (e.uncheckedBounds.length > 0) add(gates.empty, 'bound-check-cut', e.uncheckedBounds, `whether ${quote(e.uncheckedBounds)} cuts silently could not be found out`)
    if (s.open === 0) add(gates.empty, 'stuck-check-empty', [], 'done() is true for every state, so the stuck check says nothing')
    if (s.stuckAtBound + s.hopelessAtBound > 0) add(gates.empty, 'stuck-at-bound', s.boundIds, 'some unfinished states can only go on by using a bound that is full; raise it, or the map cannot tell whether work gets stuck')
  }

  const stuck = s?.stuck ?? 0
  const hopeless = s?.hopeless ?? 0
  const bug = run.found.size > 0 || stuck > 0 || hopeless > 0
  const texts: string[] = []
  let verdict: Verdict
  if (gates.broken.length > 0) { verdict = 'BROKEN_MAP'; texts.push(...gates.broken.map((g) => g.text)) }
  else if (bug && run.controlCaught) {
    verdict = 'POSSIBLE_BUG'
    if (run.found.size > 0) texts.push(`broken: ${quote([...run.found.keys()])}`)
    if (stuck > 0) texts.push(`${stuck} unfinished states where nothing can happen any more`)
    else if (hopeless > 0) texts.push(`${hopeless} states from which the work can never be finished`)
    texts.push(...gates.cut.map((g) => g.text))
  }
  else if (gates.cut.length > 0) { verdict = 'PARTIAL'; texts.push(...gates.cut.map((g) => g.text)) }
  else if (gates.empty.length > 0) { verdict = 'UNDECIDED'; texts.push(...gates.empty.map((g) => g.text)) }
  else verdict = 'NO_BUG_PATH'

  const place = (kind: 'stuck' | 'stuck-at-bound' | 'hopeless'): { path?: PathStep[]; start?: StateView } => {
    const raw = run.places.get(kind)
    return raw ? { path: toPath(doc, raw), start: raw.start } : {}
  }
  const last = run.progress
  // A broken map makes the other checks meaningless; naming them would only hide the cause.
  const all = gates.broken.length > 0 ? gates.broken : [...gates.cut, ...gates.empty]
  return {
    variant: e.variant, verdict, ...(texts.length > 0 ? { reason: texts.join('; ') } : {}),
    states: s?.states ?? last?.states ?? 0, edges: s?.edges ?? last?.edges ?? 0, depth: s?.depth ?? last?.depth ?? 0, elapsedMs: run.elapsedMs,
    layers: (last?.layers ?? []).map(([states, bad], depth) => ({ depth, states, bad })),
    sample: { nodes: run.nodes, total: s?.states ?? last?.states ?? 0 },
    rules: doc.rules.map((rule) => {
      const raw = run.found.get(rule.id)
      const usable = gates.broken.length === 0 && run.controlCaught
      const outcome = raw && usable ? 'broken' as const : complete && usable && !untested.has(rule.id) ? 'held' as const : 'untested' as const
      return { id: rule.id, outcome, whenSeen: whenSeen.get(rule.id) ?? null, ...(raw ? { path: toPath(doc, raw), start: raw.start } : {}), ...(rule.cannotBreak !== undefined && !raw && !e.claims?.has(rule.id) ? { cannotBreak: rule.cannotBreak } : {}) }
    }),
    steps,
    boundsHit: doc.bounds.map((b) => ({ id: b.id, times: s?.boundHits[s.boundIds.indexOf(b.id)] ?? 0 })).filter((b) => b.times > 0),
    stuck: { count: stuck, ...place(stuck > 0 ? 'stuck' : 'stuck-at-bound'), ...(s && s.stuckAtBound > 0 ? { atBound: s.stuckAtBound } : {}) },
    controlRuleCaught: run.controlCaught,
    recovery: complete ? { hopeless, atBound: s.hopelessAtBound, ...place('hopeless') } : null,
    ...(all.length > 0 ? { gates: all } : {}),
    ...(e.fixes.length > 0 ? { fixes: e.fixes } : {}),
    ...(e.crash ? { crash: e.crash } : {}),
  }
}

/** The result of a map that could not even start. */
export function neverRan(variant: 'before' | 'after', doc: MapDoc, gate: Gate, verdict: 'BROKEN_MAP' | 'PARTIAL' = 'BROKEN_MAP'): Exploration {
  return {
    variant, verdict, reason: gate.text, states: 0, edges: 0, depth: 0, elapsedMs: 0, layers: [], sample: { nodes: [], total: 0 },
    rules: (doc.rules ?? []).map((r) => ({ id: r.id, outcome: 'untested', whenSeen: null })), steps: [], boundsHit: [], stuck: { count: 0 },
    controlRuleCaught: false, recovery: null, gates: [gate],
  }
}
