/**
 * Runs scenarios in the real code and judges them. The holding and letting go is done by the stage of the
 * stepped replay; this file only follows the wanted order and keeps apart what a run can mean:
 *
 *   failed     a rule of the scenario broke, and the run shows that it broke for the reason given
 *   uncertain  the steps ran, but a part of that evidence is missing
 *   not-built  the order could not be set up: settings, database, driver, an error of the code or of a stand-in
 */
import { Bench } from '../bind/bench.ts'
import { NotDrivable, roleOf, specOf, Stage, type Moved } from '../bind/stepped.ts'
import { withDatabase } from '../bind/withDatabase.ts'
import { canonical, CannotCompare, messageOf, type DbTarget, type DriverCommand, type State } from '../bind/types.ts'
import type { Case, Node, Stepped, Texts } from './case.ts'
import type { TestWords } from './words.ts'

export type Outcome = 'passed' | 'failed' | 'uncertain' | 'not-built'
export type Overlap = { request: string; heldAt: string; meanwhile: string[] }
export type CaseResult = {
  id: string; title: string; outcome: Outcome
  /** Only for "failed". `at`: number of the step after which the rule was broken, counted from 1. */
  rules?: { id: string; text: string }[]
  at?: number; step?: string
  reason?: string
  overlaps: Overlap[]
  /** The same requests one after another. "not-needed": nothing overlaps in this scenario. */
  oneAtATime?: 'holds' | 'breaks' | 'unknown' | 'not-needed'
  evidence: string[]
  runs: number
}
export type Setting = { driver: DriverCommand; stepped: Stepped; db: DbTarget; allowDatabase?: string; texts: Texts; words: TestWords; /** Default 3. */ repeats?: number }

/** The steps ran, but nobody can say what the end means. */
class Unjudged extends Error {}

/** One place in one form of the map that fits everything seen so far. */
type Place = { form: number; node: number; broke: { at: number; rules: string[] } | null }
type Entry = { step: string; request: string | null; copy: number; how: Moved['how'] | 'crash' | 'hand' | 'absent'; at?: string }
type Walk = { broke: { at: number; rules: string[] } | null; unclear: string[]; overlaps: Overlap[]; waits: string[]; seen: State }
type Plan = Case['steps']

/** Which request a step belongs to, and which copy of it: a request may be started again after its end. */
export type Owned = { step: string; request: string | null; copy: number }
export function copies(steps: string[], o: Stepped): Owned[] {
  const count = new Map<string, number>()
  return steps.map((step) => {
    const role = roleOf(step, o)
    if (role.kind !== 'part' && role.kind !== 'dies') return { step, request: null, copy: 0 }
    if (role.kind === 'part' && role.index === 0) count.set(role.request, (count.get(role.request) ?? 0) + 1)
    return { step, request: role.request, copy: count.get(role.request) ?? 0 }
  })
}
export const same = (a: { request: string | null; copy: number }, b: { request: string | null; copy: number }) => a.request === b.request && a.copy === b.copy

/** Does another request act between two steps of the same one? */
export function overlapsIn(all: Owned[]): boolean {
  return all.some((a, i) => a.request !== null && all.some((c, k) => k > i && same(a, c) && all.slice(i + 1, k).some((b) => b.request !== null && !same(a, b))))
}

/** The same steps with every request kept together: once in the order the requests begin, once in the order they end. */
export function oneAfterAnother(all: Owned[]): string[][] {
  const blocks: { request: string | null; copy: number; steps: string[]; last: number }[] = []
  all.forEach((s, i) => {
    // What a person or the clock does stays behind the step it followed.
    const block = s.request === null ? blocks.find((b) => b.last === i - 1) : blocks.find((b) => same(b, s))
    if (block) { block.steps.push(s.step); block.last = i } else blocks.push({ request: s.request, copy: s.copy, steps: [s.step], last: i })
  })
  const orders = [blocks, blocks.toSorted((a, b) => a.last - b.last)].map((list) => list.flatMap((b) => b.steps))
  return orders.filter((x, i) => orders.findIndex((y) => y.join() === x.join()) === i)
}

class Walker {
  private stage: Stage
  private c: Case
  private s: Setting
  private views: string[]
  constructor(stage: Stage, c: Case, s: Setting) { this.stage = stage; this.c = c; this.s = s; this.views = c.views.map(canonical) }

  private node(p: Place): Node { return this.c.forms[p.form]![p.node]! }
  private label(step: string) { return this.s.texts.steps[step] ?? step }

  private async observe(): Promise<State> {
    const seen = await this.stage.observe(), got = Object.keys(seen).sort().join(', '), want = Object.keys(this.c.views[0]!).sort().join(', ')
    if (got !== want) throw new CannotCompare(this.s.words.names(got, want))
    return seen
  }

  async walk(plan: Plan): Promise<Walk> {
    const { stage } = this, o = this.s.stepped, w = this.s.words
    await stage.restart()
    let seen = await this.observe(), places: Place[] = this.c.forms.map((_, form) => ({ form, node: 0, broke: null }))
    places = places.filter((p) => this.views[this.node(p).view] === canonical(seen))
    if (places.length === 0) throw new CannotCompare(w.startDiffers(JSON.stringify(seen)))

    const log: Entry[] = [], waits: string[] = [], pending = new Map<string, string>(), owners = copies(plan.map((p) => p.step), o)
    let queue = plan.map((p, i) => ({ ...p, ...owners[i]!, place: i + 1 })), later: typeof queue = [], at = 0, edge = false
    /** `did`: the code went through with the step, or did not; undefined when a run cannot tell. The same reading as in the stepped replay. */
    const move = (step: string, did?: boolean) => {
      places = places.flatMap((p): Place[] => {
        const next = this.node(p).next[step]
        if (next === 'edge') { edge = true; return [] }
        if (next === undefined) return did === true ? [] : [p]
        return did === false ? [] : next.map((node) => ({ ...p, node }))
      })
    }
    /** The driver's yes or no speaks for a step only if the step is the whole request. An early end can be a refusal or just the end. */
    const didIt = (request: string, step: string, m: Moved): boolean | undefined => {
      const { parts } = specOf(request, o)
      if (m.how === 'ended' && parts.length === 1) return m.answer && 'accepted' in m.answer ? m.answer.accepted : undefined
      return m.how === 'ended' && parts.find((p) => p.step === step)?.until ? undefined : true
    }

    for (;;) {
      if (queue.length === 0) {
        if (pending.size === 0) { if (later.length === 0) break; queue = later; later = []; continue }
        // A lock changed the order. The others go on to their end, so that the waiting request gets its turn.
        const holder = [...new Set(owners.map((x) => x.request))].find((r) => r !== null && !pending.has(r) && stage.done(r) > 0)
        if (!holder) throw new NotDrivable(w.waited(this.label([...pending.values()][0]!), '?'))
        const step = specOf(holder, o).parts[stage.done(holder)]!.step
        queue.push({ step, planned: 'accepted', request: holder, copy: owners.findLast((x) => x.request === holder)!.copy, place: plan.length })
      }
      const now = queue.shift()!, { step } = now, role = roleOf(step, o)
      if (now.request !== null && pending.has(now.request)) { later.push(now); continue }
      at = Math.max(at, now.place)
      let how: Entry['how'] = 'hand', held: string | undefined, slipped = false
      if (role.kind === 'skip') throw new NotDrivable(w.skipped(this.label(step)))
      else if (role.kind === 'nothing') move(step)
      else if (role.kind === 'hand') {
        if (places.every((p) => this.node(p).next[step] === undefined)) throw new NotDrivable(w.handRefused(this.label(step)))
        await stage.byHand(step)
        move(step, true)
      } else {
        const done = stage.done(role.request), there = role.kind === 'dies' ? done > 0 : done === role.index
        if (!there) {
          if (role.kind === 'part' && role.index === 0) throw new NotDrivable(w.secondCopy(this.label(step)))
          // The step a scenario tries in vain has to be tried, or the run says nothing.
          if (now.planned === 'refused') throw new NotDrivable(w.nothingStands(this.label(step)))
          how = 'absent'; slipped = true
          move(step, false)
        } else if (role.kind === 'dies') { await stage.kill(role.request); how = 'crash'; move(step, true) }
        else {
          const m = await stage.advance(role.request, specOf(role.request, o))
          how = m.how; held = m.at
          if (m.how === 'waits') { pending.set(role.request, step); waits.push(w.waited(this.label(step), m.what ?? '')) }
          else {
            move(step, didIt(role.request, step, m))
            slipped = m.how === 'ended' && queue.some((x) => same(x, now))
          }
        }
      }
      const entry: Entry = { step, request: now.request, copy: now.copy, how, at: held }
      log.push(entry)
      if (how !== 'waits') for (const [request, waiting] of [...pending]) {
        const m = await stage.settle(request)
        if (m.how === 'waits') continue
        pending.delete(request)
        move(waiting, didIt(request, waiting, m))
        const its = log.findLast((e) => e.request === request)!
        log.push({ ...its, how: m.how, at: m.at })
        queue = [...later.filter((x) => x.request === request), ...queue]; later = later.filter((x) => x.request !== request)
      }
      seen = await this.observe()
      places = places.filter((p) => this.views[this.node(p).view] === canonical(seen))
      if (places.length === 0) throw new Unjudged(slipped ? w.notHeld(this.label(step)) : edge ? w.mapEnds(this.label(step)) : w.unknownState(this.label(step), JSON.stringify(seen)))
      places = places.map((p) => { const rules = this.node(p).breaks.filter((r) => r !== 'stuck'); return p.broke || rules.length === 0 ? p : { ...p, broke: { at, rules } } })
      if (places.every((p) => p.broke)) break
    }
    const all = places.map((p) => p.broke?.rules ?? []), certain = (all[0] ?? []).filter((r) => all.every((x) => x.includes(r)))
    return {
      broke: certain.length ? { at, rules: certain } : null, unclear: certain.length ? [] : [...new Set(all.flat())],
      overlaps: this.overlaps(log), waits, seen,
    }
  }

  /** What really ran while a request stood at its point and before it went on. */
  private overlaps(log: Entry[]): Overlap[] {
    const w = this.s.words, real = log.filter((e) => e.how !== 'absent' && e.how !== 'hand')
    return real.flatMap((a, i) => {
      if (a.how !== 'held') return []
      const k = real.findIndex((c, n) => n > i && same(a, c)), between = k < 0 ? [] : real.slice(i + 1, k).filter((b) => !same(a, b))
      const point = a.at?.startsWith('marker ') ? a.at.slice(7) : a.at === 'after' ? w.after : w.before(`"${(a.at ?? '').replace(/\s+/g, ' ').trim().slice(0, 100)}"`)
      return between.length ? [{ request: a.request!, heldAt: point, meanwhile: [...new Set(between.map((b) => this.label(b.step)))] }] : []
    })
  }
}

async function onStage<T>(c: Case, s: Setting, work: (walker: Walker) => Promise<T>): Promise<T> {
  // Processes of its own for every scenario: whatever one breaks, the next one starts clean.
  const bench = await Bench.open(s.db, s.allowDatabase)
  try {
    const stage = new Stage(bench, { driver: s.driver, patienceMs: s.stepped.patienceMs }), calls = await stage.open()
    const needed = c.steps.flatMap(({ step }) => { const r = roleOf(step, s.stepped); return r.kind === 'hand' ? [step] : r.kind === 'part' ? [specOf(r.request, s.stepped).call ?? r.request] : [] })
    const missing = [...new Set(needed)].filter((n) => !calls.includes(n))
    if (missing.length) throw new CannotCompare(s.words.noCall(missing.join(', ')))
    return await work(new Walker(stage, c, s))
  } finally { await bench.close() }
}

export async function runCase(c: Case, s: Setting): Promise<CaseResult> {
  const w = s.words, result: CaseResult = { id: c.id, title: c.title, outcome: 'uncertain', overlaps: [], evidence: [], runs: 0 }
  const end = (outcome: Outcome, reason?: string): CaseResult => ({ ...result, outcome, ...(reason ? { reason } : {}) })
  const rules = c.rules.filter((r) => r !== 'stuck')
  if (rules.length === 0) return end('uncertain', c.rules.length ? w.stuck : w.noRule)
  if (c.assumes.length) result.evidence.push(...c.assumes.map(w.assumed))
  try {
    return await onStage(c, s, async (walker) => {
      const walks: Walk[] = [], repeats = Math.max(1, s.repeats ?? 3)
      const textOf = (x: Walk) => (x.broke ? `${x.broke.rules.join(', ')} (${x.broke.at})` : x.unclear.length ? w.outcome.uncertain : w.outcome.passed)
      for (let i = 0; i < repeats; i++) {
        try { walks.push(await walker.walk(c.steps)) } catch (e) {
          if (i === 0) throw e
          return end('uncertain', w.repeats(`${textOf(walks[0]!)}; ${messageOf(e)}`))
        }
        result.runs = walks.length
      }
      const first = walks[0]!, texts = [...new Set(walks.map(textOf))]
      result.overlaps = first.overlaps
      result.evidence.push(...first.overlaps.map((o) => w.held(o.request, o.heldAt, o.meanwhile.join('; '))), ...first.waits, w.seen(JSON.stringify(first.seen)))
      if (texts.length > 1) return end('uncertain', w.repeats(texts.join('; ')))
      if (repeats > 1) result.evidence.push(w.times(repeats))
      if (first.unclear.length) return end('uncertain', w.unclear(first.unclear.join(', ')))
      // Every gap was used, closed by a lock, or closed because the code refused the step: a request that slips past its point leaves no place in the map.
      if (!first.broke) return end('passed')
      const { at } = first.broke, wanted = first.broke.rules.filter((r) => rules.includes(r))
      if (wanted.length === 0) return end('uncertain', w.otherRule(first.broke.rules.join(', '), rules.join(', ')))
      const upTo = c.steps.slice(0, at).map((x) => x.step), step = upTo.at(-1)!
      const failed = { ...result, outcome: 'failed' as const, rules: wanted.map((id) => ({ id, text: s.texts.rules[id] ?? id })), at, step }
      if (!overlapsIn(copies(upTo, s.stepped))) return { ...failed, oneAtATime: 'not-needed', evidence: [...result.evidence, w.needsNone] }
      if (first.overlaps.length === 0) return end('uncertain', w.noOverlap)

      let good = 0, broken = false, missing = ''
      for (const order of oneAfterAnother(copies(upTo, s.stepped))) {
        try {
          const walk = await walker.walk(order.map((x) => ({ step: x, planned: 'accepted' })))
          if (walk.broke?.rules.some((r) => wanted.includes(r))) broken = true
          else if (walk.broke || walk.unclear.length) missing = walk.broke ? w.otherRule(walk.broke.rules.join(', '), wanted.join(', ')) : w.unclear(walk.unclear.join(', '))
          else good++
        } catch (e) { missing = messageOf(e) }
      }
      if (broken) return { ...end('uncertain', w.alsoAlone), oneAtATime: 'breaks' }
      if (good === 0 || missing) return { ...end('uncertain', w.aloneUnknown(missing)), oneAtATime: 'unknown' }
      return { ...failed, oneAtATime: 'holds', evidence: [...result.evidence, w.aloneHolds(good)] }
    })
  } catch (e) { return end(e instanceof Unjudged ? 'uncertain' : 'not-built', messageOf(e)) }
}

/** Every scenario on one database. Trouble with the database is trouble of the surroundings, whichever scenario it hits. */
export async function runCases(cases: Case[], s: Omit<Setting, 'db'>, database: 'temporary' | DbTarget, schema: string | undefined, onResult?: (r: CaseResult) => void): Promise<CaseResult[]> {
  const results: CaseResult[] = [], add = (r: CaseResult) => { results.push(r); onResult?.(r) }
  try {
    await withDatabase(database, schema, async (db) => { for (const c of cases) add(await runCase(c, { ...s, db })) })
  } catch (e) {
    for (const c of cases.slice(results.length)) add({ id: c.id, title: c.title, outcome: 'not-built', reason: messageOf(e), overlaps: [], evidence: [], runs: 0 })
  }
  return results
}

/** What a reader gets for one scenario. */
export function resultLines(r: CaseResult, texts: Texts, w: TestWords): string[] {
  return [
    `${r.id}  ${w.outcome[r.outcome]}  ${r.title}`,
    ...(r.rules ?? []).map((x) => `    ${w.rule}: ${x.text} [${x.id}]`),
    ...(r.step ? [`    ${w.step} ${r.at}: ${texts.steps[r.step] ?? r.step}`] : []),
    ...(r.reason ? r.reason.split('\n').slice(0, 6).map((l) => `    ${l}`) : []),
    ...(r.outcome === 'not-built' ? [] : r.evidence.map((e) => `    ${w.evidence}: ${e}`)),
  ]
}
