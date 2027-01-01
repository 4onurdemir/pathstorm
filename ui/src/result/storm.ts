/**
 * The search of a plan as a storm. The plate of maps (Plate.tsx) draws it as it always did; here the result of `plan` is given the shape that it
 * reads. Every dot is a real situation of the search, and the numbers of each ring are exact. Nothing is added to make a small plan look big.
 */
import type { Messages } from '../i18n/en.ts'
import type { Exploration, PathStep, Result, SampleNode, StateView } from '../types.ts'
import { list, num, obj, str } from './data.ts'
import type { Place } from './follow.ts'
import type { Names } from './names.ts'
import { type Finding, type Sentence, DIES, stopOf } from './plan.ts'

export type Storm = { result: Result; /** The same plan before it was repaired is there, too. */ pair: boolean; /** What the hot dots are: a broken promise, or a moment without a sentence. */ hot: 'broken' | 'silent' | 'both' }
/** In the sample: nobody has a sentence for what can happen here. */
const SILENT = '?'

const moveKey = (m: unknown) => { const step = str(obj(m).step), stop = stopOf(obj(m).stop); return step ? (stop ? `${step}:${stop}` : step) : null }
/** Everything that is so at one moment, as the plate reads it. */
const viewOf = (v: unknown): StateView => Object.fromEntries([...list(obj(v).facts), ...list(obj(v).notes)].map((h) => [str(obj(h).name), obj(h).value as string | number | boolean]))

function search(v: unknown, variant: 'before' | 'after', rules: string[], label: (key: string) => string): Exploration | null {
  const s = obj(v), layers = list(s.layers).map(obj).map((l) => ({ depth: num(l.depth), states: num(l.states), bad: num(l.bad) })).filter((l) => l.states > 0)
  const nodes = list(s.sample).map(obj).map((x): SampleNode => ({ id: num(x.id), depth: num(x.depth), parent: typeof x.parent === 'number' ? x.parent : null, step: moveKey(x.move), bad: list(x.bad).map(str).filter(Boolean) }))
  if (!layers.length || !nodes.length) return null
  // The shortest way to something wrong, for the opening. The sample always holds it.
  const at = new Map(nodes.map((x) => [x.id, x])), worst = nodes.filter((x) => x.bad.length).sort((a, b) => a.depth - b.depth)[0], path: PathStep[] = []
  for (let x = worst, n = 0; x && x.parent !== null && n < nodes.length; x = at.get(x.parent)!, n++) path.unshift({ step: x.step ?? '', actor: '', label: label(x.step ?? ''), state: {}, changed: [] })
  const broken = new Set(nodes.flatMap((x) => x.bad)), cut = s.cut === true
  return {
    variant, verdict: cut ? 'PARTIAL' : broken.size ? 'POSSIBLE_BUG' : 'NO_BUG_PATH', states: num(s.states), edges: num(s.moves), depth: Math.max(...layers.map((l) => l.depth)), elapsedMs: num(s.ms), layers,
    sample: { nodes, total: num(s.states) }, rules: [...new Set([...rules, ...broken])].map((id) => ({ id, outcome: broken.has(id) ? 'broken' : 'held', whenSeen: null, ...(worst?.bad[0] === id && path.length ? { path } : {}) })),
    steps: [], boundsHit: [], stuck: { count: 0 }, controlRuleCaught: true,
  }
}

/** Null: this result has no storm, and the page does without. `turns`: moves whose values the plate names beside a dot. */
export function stormOf(data: unknown, p: { names: Names; sentences: Sentence[]; turns: unknown[] }, words: { dies: string; dead: string; silent: string; broken: (s: string) => string }): Storm | null {
  const r = obj(data), s = obj(r.storm), n = p.names
  const label = (key: string) => { const [step = '', stop] = key.split(':'); return step === DIES ? words.dies : `${n.name(step)}${stop ? ` (${words.dead})` : ''}` }
  const promises = p.sentences.filter((x) => /^P/i.test(x.number)), rules = promises.map((x) => x.number), was = search(s.before, 'before', rules, label), now = search(s, was ? 'after' : 'before', rules, label)
  if (!now) return null
  const both = [was, now].filter((e) => !!e), bad = new Set(both.flatMap((e) => e.sample.nodes.flatMap((x) => x.bad)))
  const keys = [...new Set(both.flatMap((e) => e.sample.nodes.map((x) => x.step)).filter((x): x is string => !!x))]
  const seen = new Map<string, Set<string | number | boolean>>()
  for (const t of p.turns) for (const v of [viewOf(obj(t).from), viewOf(obj(t).to)]) for (const [name, x] of Object.entries(v)) seen.set(name, (seen.get(name) ?? new Set()).add(x))
  const text = (id: string) => (id === SILENT ? words.silent : words.broken(promises.find((x) => x.number === id)?.text || id))
  const result: Result = {
    schema: 1, runId: str(r.name), mapHash: '', startedAt: '', finishedAt: '', explorations: both, binding: { state: 'UNBOUND', checked: 0, total: 0 } as Result['binding'],
    map: {
      schema: 1, id: str(r.name), title: str(r.name), goal: '', language: '', actors: [], safeguards: [], assumptions: [], bounds: [], willTry: [], notCovered: [],
      steps: keys.map((id) => ({ id, label: label(id), actor: '', kind: 'normal', refs: [] })), rules: [...new Set([...rules, ...bad])].map((id) => ({ id, text: text(id), harm: text(id), source: [], allowed: [], forbidden: [] })),
      fields: Object.fromEntries([...seen].map(([name, all]) => [name, { label: n.name(name), values: Object.fromEntries([...all].map((v) => [String(v), n.value(v)])) }])),
    },
    safeguardTable: [], assumptionTable: [], findings: [], loosened: [], pendingDecisions: [], notCovered: [],
  }
  return { result, pair: !!was, hot: !bad.has(SILENT) ? 'broken' : bad.size > 1 ? 'both' : 'silent' }
}

/** The way of a finding as the plate reads it: each step with everything that is so after it. The sentence stands where a map names who acts. */
export function pathOf(f: Finding, label: (step: { text: string; dies: boolean; stop?: string }) => string): { path: PathStep[]; start: StateView } {
  const path = f.turns.map((t, i): PathStep => {
    const from = viewOf(obj(t).from), to = viewOf(obj(t).to), s = f.steps[i]!
    return { step: moveKey(obj(t).move_) ?? '', actor: s.sources.join(', '), label: label(s), state: to, changed: Object.keys(to).filter((k) => from[k] !== to[k]) }
  })
  return { path, start: viewOf(obj(f.turns[0]).from) }
}

/** The way to a difference, as far as the result tells what the plan says on it. The names and values are in words already. */
export function partingOf(p: Place, label: (step: { text: string; dies: boolean; stop?: string }) => string): { path: PathStep[]; start: StateView } {
  const start: StateView = {}, now: StateView = {}
  for (const m of p.moves) for (const c of m.changes) if (!(c.name in start)) start[c.name] = c.from
  Object.assign(now, start)
  const path = p.moves.map((m): PathStep => { for (const c of m.changes) now[c.name] = c.to; return { step: `${m.raw}${m.stop ? `:${m.stop}` : ''}`, actor: m.sources.join(', '), label: label(m), state: { ...now }, changed: m.changes.map((c) => c.name) } })
  return { path, start }
}

/** The plate speaks of maps, rules and runs; a plan has promises and moments. Everything else it says stays. */
export function plateWords(t: Messages, hot: Storm['hot'], said: string): Messages {
  const tr = t.code === 'tr', { n } = t
  const broke = tr ? { broken: [(v: number) => `${n(v)} tanesinde söz bozuluyor`, 'hiçbirinde söz bozulmuyor'], silent: [(v: number) => `${n(v)} tanesinde plan susuyor`, 'hiçbirinde plan susmuyor'], both: [(v: number) => `${n(v)} tanesinde söz bozuluyor ya da plan susuyor`, 'hiçbirinde söz bozulmuyor'] }
    : { broken: [(v: number) => `a promise is broken in ${n(v)}`, 'no promise is broken'], silent: [(v: number) => `the plan is silent in ${n(v)}`, 'the plan is silent nowhere'], both: [(v: number) => `a promise is broken or the plan is silent in ${n(v)}`, 'no promise is broken'] }
  const [some, none] = broke[hot] as [(v: number) => string, string]
  return {
    ...t,
    plate: { ...t.plate, broke: (v) => (v ? some(v) : none), only: tr ? 'Denenen plan' : 'The plan that was tried', planned: t.plate.after, hot: tr ? { broken: 'Söz bozuluyor', silent: 'Plan susuyor', both: 'Söz bozuluyor ya da plan susuyor' }[hot] : { broken: 'Breaks a promise', silent: 'The plan is silent', both: 'Breaks a promise, or the plan is silent' }[hot] },
    opening: { ...t.opening, again: tr ? 'Düzeltilmiş plan yeniden deneniyor' : 'The repaired plan is tried again', againPlanned: tr ? 'Düzeltilmiş plan yeniden deneniyor' : 'The repaired plan is tried again' },
    situation: { ...t.situation, fine: tr ? 'Burada bozulan söz yok.' : 'No promise is broken here.' },
    headline: { ...t.headline, possibleNoFinding: said, partial: said, undecided: said, cleanUnbound: said, sampled: said },
  }
}
