/**
 * One run as a reader should see it: the engine's result, plus what was added later beside it
 * (binding, proofs, the agent's words). result.json itself is written once and never changed.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Binding, Exploration, Finding, MapDoc, Result } from '../contract.ts'
import { keptMap } from '../cli/approval.ts'
import type { AgreedCheck } from '../cli/agreed.ts'
import { changeText, type MapChange } from '../cli/loosen.ts'
import { readJson, type Project } from '../cli/project.ts'
import type { Lang } from '../cli/text.ts'
import type { EnginePart } from '../cli/tools.ts'
import { fixLine, noteText, reasonText } from './reasons.ts'

/** Written when a run starts. */
export type Context = { mapId: string; mapHash: string; /** Missing for a draft. */ approval?: { userReply: string; at: string; relayedBy?: string }; changes: MapChange[]
  /** Rules that have to be asked in the form the user agreed to. The answers are in agreed.json, written before the run begins. */
  askAgain: MapDoc['rules']
  /** A run of an example that ships with the tool. Nobody had to agree to it. */
  example?: true
  /** Explored without the user's ok. Stays so for ever: after an ok the map is explored again. */
  draft?: true }
export type RaceRow = { name: string; outcome: string; ending?: string; heldAt?: string; fits: boolean | null; reason?: string }
export type SavedBinding = { mapHash: string; at: string; binding: Binding; outcome: string; reason?: string; difference?: unknown; notes: string[]; races: RaceRow[]; splitWrites?: string[]; tamperCheck?: string }
export type SavedProof = { mapHash: string; at: string; findingId: string; verdict: string; why: string; proof: NonNullable<Finding['proof']>; fix?: { summary: string; diff: string } }
export type Words = { findings?: (Partial<Finding> & { id: string; userReply?: string })[]; pendingDecisions?: string[] }

export type FullRun = {
  runId: string; state: 'running' | 'finished' | 'interrupted'
  startedAt: string; mapId: string | null; result: Result
  /** Corrections and additions since the ok, in words. */
  changed: string[]
  /** Rules a run that is not finished has seen broken, in the code as it is and only on the map with the planned fix. */
  found: string[]; foundWithFix: string[]
  context: Context | null; bound: SavedBinding | null; proofs: SavedProof[]
}

const EMPTY: Omit<MapDoc, 'id' | 'title'> = { schema: 1, goal: '', language: 'en', actors: [], steps: [], rules: [], safeguards: [], assumptions: [], bounds: [], willTry: [], notCovered: [] }

export async function loadRun(project: Project, engine: EnginePart, runId: string, lang: Lang): Promise<FullRun> {
  const dir = project.runDir(runId), disk = await engine.readRun(dir)
  const context = readJson<Context>(join(dir, 'context.json'))
  const events = join(dir, 'events.ndjson')
  const state = disk.state === 'finished' ? 'finished' : disk.state === 'running' ? 'running' : 'interrupted'
  const startedAt = disk.result?.startedAt ?? startOf(events)
  let result = disk.result
  if (!result) {
    const kept = context && disk.mapHash ? keptMap(project, context.mapId, disk.mapHash) : null
    result = cutShort(runId, disk, kept?.doc ?? { ...EMPTY, id: context?.mapId ?? 'unknown', title: context?.mapId ?? runId }, startedAt)
  }
  for (const e of result.explorations) { const why = reasonText(e, lang); if (why) e.reason = why }
  if (result.fixDiff) result.fixDiff = { newlyAllowed: result.fixDiff.newlyAllowed.map((l) => fixLine(l, result!.map, lang)), newlyRefused: result.fixDiff.newlyRefused.map((l) => fixLine(l, result!.map, lang)) }
  const changed = (context?.changes ?? []).filter((c) => c.weight === 'other').map((c) => changeText(c, lang))
  if (context) {
    result.loosened = [...context.changes.filter((c) => c.weight !== 'other').map((c) => changeText(c, lang)), ...result.loosened]
    askedAsAgreed(result, context, readJson<AgreedCheck[]>(join(dir, 'agreed.json')) ?? [], lang)
  }

  const draft = context?.draft === true
  if (draft) markDraft(result, lang)
  // A binding or proof made for another version of the map says nothing about this one.
  const saved = draft ? null : readJson<SavedBinding>(join(dir, 'binding.json'))
  const bound = saved && saved.mapHash === result.mapHash ? { ...saved, notes: saved.notes.map((n) => noteText(n, lang)), ...(saved.reason ? { reason: noteText(saved.reason, lang) } : {}) } : null
  if (bound) result.binding = bound.binding
  const proofDir = join(dir, 'proofs')
  const proofs = (!draft && existsSync(proofDir) ? readdirSync(proofDir) : []).filter((f) => f.endsWith('.json')).sort()
    .map((f) => readJson<SavedProof>(join(proofDir, f))!).filter((p) => p.mapHash === result!.mapHash)
  applyWords(result, readJson<Words>(join(dir, 'words.json')))
  for (const p of proofs) {
    const finding = result.findings.find((f) => f.id === p.findingId)
    if (!finding) continue
    finding.proof = { ...p.proof, output: noteText(p.proof.output, lang) }
    // Red only when the requests overlap: that is what makes a possible bug a confirmed one.
    if (p.proof.overlappedOld === 'red' && p.proof.serialOld === 'green' && (finding.status === 'possible' || finding.status === 'unknown')) finding.status = 'confirmed'
    if (p.fix) finding.fix = { ...p.fix, newlyAllowed: result.fixDiff?.newlyAllowed ?? [], testedOnMapFirst: triedOnMap(result, finding.ruleId) }
  }
  return { runId, state, startedAt, mapId: context?.mapId ?? null, result, changed, found: disk.found.map((f) => f.ruleId), foundWithFix: disk.foundWithFix.map((f) => f.ruleId), context, bound, proofs }
}

const DRAFT: Record<Lang, { title: string; clean: string }> = {
  en: { title: 'DRAFT', clean: 'this is a draft. No order breaks a rule on this map, but the agent wrote the rules and the user has not agreed to them' },
  tr: { title: 'TASLAK', clean: 'bu bir taslak. Bu haritada hiçbir sıra kural bozmuyor, ama kuralları ajan yazdı, kullanıcı onaylamadı' },
}
/** Changed here, so that the text, the page, the exported file and the exit code all say it. */
function markDraft(result: Result, lang: Lang): void {
  result.draft = true
  result.map = { ...result.map, title: `${DRAFT[lang].title}: ${result.map.title}` }
  for (const e of result.explorations) if (e.verdict === 'NO_BUG_PATH') { e.verdict = 'UNDECIDED'; e.reason = DRAFT[lang].clean }
}

const AGREED: Record<Lang, { as: string; missing: string; open: (ids: string) => string }> = {
  en: { as: ' (as the user agreed to it)', missing: 'it was not asked in its agreed form', open: (ids) => `not tested in the form the user agreed to: ${ids}` },
  tr: { as: ' (kullanıcının "tamam" dediği haliyle)', missing: '"tamam" denen haliyle sorulmadı', open: (ids) => `kullanıcının "tamam" dediği haliyle sınanmadı: ${ids}` },
}

/** A changed rule cannot make a result cleaner: its agreed form is a rule of the run like any other. */
function askedAsAgreed(result: Result, context: Context, checks: AgreedCheck[], lang: Lang): void {
  const w = AGREED[lang]
  for (const rule of context.askAgain) {
    const id = `${rule.id}_as_agreed`, answers = checks.find((c) => c.rule.id === rule.id)?.answers
    result.map = { ...result.map, rules: [...result.map.rules, { ...rule, id, text: rule.text + w.as }] }
    for (const e of result.explorations) {
      const a = answers?.find((x) => x.variant === e.variant) ?? { outcome: 'untested' as const, reason: w.missing, path: undefined, start: undefined }
      e.rules = [...e.rules, { id, outcome: a.outcome, whenSeen: null, ...(a.path ? { path: a.path } : {}), ...(a.start ? { start: a.start } : {}) }]
      if (a.outcome === 'broken' && e.verdict !== 'BROKEN_MAP') {
        e.verdict = 'POSSIBLE_BUG'
        if (!result.findings.some((f) => f.ruleId === id)) {
          const path = a.path ?? [], refs = path.flatMap((p) => result.map.steps.find((s) => s.id === p.step)?.refs ?? [])
          result.findings.push({ id: `A${result.findings.filter((f) => f.id.startsWith('A')).length + 1}`, ruleId: id, status: 'possible', harm: rule.harm ?? rule.text, expected: rule.text, actual: path.map((p) => p.label).join(' > '), automatic: ['actual', 'expected'], origin: 'map', path, refs: refs.filter((r, i) => refs.findIndex((x) => x.file === r.file && x.line === r.line) === i) })
        }
      } else if (a.outcome === 'untested' && e.verdict === 'NO_BUG_PATH') e.verdict = 'UNDECIDED'
      if (a.outcome === 'untested') e.reason = [e.reason, `${w.open(rule.id)}${a.reason ? ` (${a.reason})` : ''}`].filter(Boolean).join('; ')
    }
  }
}

function startOf(events: string): string {
  const first = existsSync(events) ? readFirstLine(events) : null
  return typeof first?.at === 'string' ? first.at : ''
}
function readFirstLine(path: string): { at?: string } | null {
  try { return JSON.parse(readFileSync(path, 'utf8').split('\n', 1)[0]!) } catch { return null }
}

/** The fix counts as tried on the map only when the map with the fix was explored to the end and the rule held. */
function triedOnMap(result: Result, ruleId: string): boolean {
  const after = result.explorations.find((e) => e.variant === 'after')
  return after?.verdict === 'NO_BUG_PATH' && (ruleId === 'stuck' || after.rules.some((r) => r.id === ruleId && r.outcome === 'held'))
}

function applyWords(result: Result, words: Words | null): void {
  for (const w of words?.findings ?? []) {
    const { id, status, userReply: _, proof: _p, ...rest } = w
    const safe = status === 'confirmed' ? undefined : status
    const known = result.findings.find((f) => f.id === id)
    const fix = rest.fix ? { fix: { ...rest.fix, newlyAllowed: result.fixDiff?.newlyAllowed ?? [], testedOnMapFirst: triedOnMap(result, known?.ruleId ?? rest.ruleId ?? '') } } : {}
    if (known) {
      const still = (known.automatic ?? []).filter((k) => !rest[k]?.trim())
      if (still.length) known.automatic = still; else delete known.automatic
    }
    if (known) Object.assign(known, { ...(rest.summary ? { summary: rest.summary } : {}), harm: rest.harm ?? known.harm, expected: rest.expected ?? known.expected, actual: rest.actual ?? known.actual, status: safe ?? known.status }, fix)
    else result.findings.push({ ruleId: '', harm: '', expected: '', actual: '', origin: 'reading', path: [], refs: [], ...rest, ...fix, id, status: safe ?? 'possible' })
  }
  if (words?.pendingDecisions) result.pendingDecisions = [...result.pendingDecisions, ...words.pendingDecisions]
}

/** A run without its last line. A rule it saw broken is broken; everything else is untested. */
function cutShort(runId: string, disk: Awaited<ReturnType<EnginePart['readRun']>>, map: MapDoc, startedAt: string): Result {
  const p = disk.progress
  const exploration: Exploration = {
    variant: 'before', verdict: disk.found.length > 0 ? 'POSSIBLE_BUG' : 'PARTIAL', reason: 'the run did not finish',
    states: p?.states ?? 0, edges: p?.edges ?? 0, depth: p?.depth ?? 0, elapsedMs: p?.elapsedMs ?? 0,
    layers: [], sample: { nodes: [], total: 0 }, steps: [], boundsHit: [], stuck: { count: 0 }, controlRuleCaught: false,
    rules: map.rules.map((r) => ({ id: r.id, outcome: disk.found.some((f) => f.ruleId === r.id) ? 'broken' : 'untested', whenSeen: null })),
  }
  return {
    schema: 1, runId, map, mapHash: disk.mapHash ?? '', startedAt, finishedAt: '', explorations: [exploration],
    binding: { state: 'UNBOUND', checked: 0, total: 0 }, safeguardTable: [], assumptionTable: [], findings: [], loosened: [], pendingDecisions: [], notCovered: [...map.notCovered],
  }
}

/** Findings that nothing has confirmed, fixed or ruled out. */
export const unproven = (run: Pick<FullRun, 'result'>) => run.result.findings.filter((f) => f.status === 'possible' || f.status === 'unknown').map((f) => f.id)
