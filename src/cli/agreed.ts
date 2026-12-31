/**
 * Asks removed and rewritten rules again, in the form the user said ok to, on the map as it is now.
 * Each question is a map of its own: the present steps with the old rule.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { MapDoc, PathStep, StateView } from '../contract.ts'
import { rulesIn, withRulesOf } from './bloodSource.ts'
import type { Snapshot } from './loosen.ts'
import type { EnginePart, ExploreCall } from './tools.ts'

export type AgreedAnswer = { variant: 'before' | 'after'; outcome: 'broken' | 'held' | 'untested'; reason?: string; path?: PathStep[]; start?: StateView }
export type AgreedCheck = { rule: MapDoc['rules'][number]; answers: AgreedAnswer[] }

const untested = (reason: string): AgreedAnswer[] => [{ variant: 'before', outcome: 'untested', reason }, { variant: 'after', outcome: 'untested', reason }]

export async function askAsAgreed(engine: EnginePart, asked: { rule: MapDoc['rules'][number]; from: Snapshot | null }[], now: Snapshot, opts: Pick<ExploreCall, 'after' | 'maxStates' | 'signal'>): Promise<AgreedCheck[]> {
  const out: AgreedCheck[] = [], steps = new Set(now.doc.steps.map((s) => s.id))
  for (const { rule: agreed, from } of asked) {
    const { id } = agreed, today = now.doc.rules.find((r) => r.id === id), old = from ? rulesIn(from.source).get(id) : undefined
    // The examples may name steps that were renamed since; the rule itself is what counts.
    const playable = [agreed, today].find((r) => r && r.forbidden.length > 0 && [...r.allowed, ...r.forbidden].every((s) => steps.has(s)))
    if (!old) { out.push({ rule: agreed, answers: untested('its code was not found in the map the user agreed to') }); continue }
    if (!playable) { out.push({ rule: agreed, answers: untested('its examples use steps the map no longer has') }); continue }
    const { allowedAfter: _, ...bare } = agreed, after = playable.allowedAfter ?? (today?.allowed.join() === playable.allowed.join() ? today.allowedAfter : undefined)
    const rule = { ...bare, allowed: playable.allowed, forbidden: playable.forbidden, ...(after ? { allowedAfter: after } : {}) }
    const dir = mkdtempSync(join(tmpdir(), 'map-agreed-'))
    try {
      writeFileSync(join(dir, 'map.json'), JSON.stringify({ ...now.doc, rules: [rule] }))
      writeFileSync(join(dir, 'map.blood'), withRulesOf(now.source, [old]))
      const result = await engine.exploreMap(dir, { ...opts, runDir: null, runId: 'agreed', tables: false })
      out.push({ rule: agreed, answers: result.explorations.map((e): AgreedAnswer => {
        const r = e.rules.find((x) => x.id === id)
        if (r?.outcome === 'broken') return { variant: e.variant, outcome: 'broken', path: r.path, start: r.start }
        const whole = e.verdict !== 'BROKEN_MAP' && e.verdict !== 'PARTIAL' && e.verdict !== 'SAMPLED'
        return whole && r?.outcome === 'held' ? { variant: e.variant, outcome: 'held' } : { variant: e.variant, outcome: 'untested', reason: (e.reason ?? e.verdict).split('\n').slice(0, 3).join(' ') }
      }) })
    } catch (e) {
      out.push({ rule: agreed, answers: untested((e as Error).message) })
    } finally { rmSync(dir, { recursive: true, force: true }) }
  }
  return out
}
