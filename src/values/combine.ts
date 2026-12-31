/**
 * Adds the values of a table to scenarios that so far only have an order of steps. The orders stay as they are;
 * each row of values becomes one scenario of its own, so there is no product of the two.
 *
 * - A valid value that changes the order goes on a whole order whose last two steps, the ones it was chosen for,
 *   include the step it changes, if there is such an order: an ordinary order if there is one, and another one for each value of a field.
 * - Any other value matters at one step only: the scenario is the shortest way there and ends there.
 * - A value that belongs to no step is tried without an order: one step, layer "data" only.
 *
 * With a limit every kind of scenario keeps a share, and what is left goes to the kinds in the order of `KINDS`.
 */
import type { Lang } from '../cli/text.ts'
import { pairwise, rowCovers, rowHas, sameValue, type Pair, type Pairwise, type Row, type ValueRef } from './pairwise.ts'
import { ENVIRONMENT, UNDECIDED, type Expected, type Layer, type Scenario, type ValueTable } from './types.ts'
import { valueWords, type ValueWords } from './words.ts'

/** Severe orders, values that change the order, other values at a step, other orders, values without a step. */
export const KINDS = ['severe', 'changes', 'value', 'order', 'data'] as const
export type Kind = typeof KINDS[number]
export type CombineOptions = { /** The most scenarios to return. */ limit?: number; lang?: Lang }
export type Coverage = {
  kinds: Record<Kind, { total: number; kept: number }>
  /** Linked pairs that can occur; `missing`: those of them that no returned scenario has. */
  pairs: { total: number; covered: number; missing: Pair[]; impossible: Pairwise['impossible'] }
  /** `missing` includes the classes that the constraints never allow. */
  values: { total: number; covered: number; missing: ValueRef[] }
  orders: { total: number; covered: number; /** Ids. */ missing: string[] }
  /** For each value that changes the order: its steps, how many orders have one of them, and how many of those it is tried on. */
  changesOrder: (ValueRef & { how: string; steps: string[]; orders: number; tried: number })[]
  /** Values that belong to no step. `lost`: `at` names steps, but no scenario has them. */
  withoutStep: (ValueRef & { lost: boolean })[]
  /** What the fields have that a scenario does not mention. */
  ordinary: ValueRef[]
  /** Values and conditions without an expected result. */
  decisions: ValueRef[]
  /** The same in sentences, for a report. */
  notCovered: string[]
}
export type Combined = { scenarios: Scenario[]; coverage: Coverage }

type Entry = ValueRef & {
  /** Field and class for a reader. */
  label: string; name: string; value: string; expected?: string; note?: string; source: string
  /** Steps where it matters, best first; those it changes; and whether `at` named only unknown ones. */
  at: string[]; moves: string[][]; how?: string; lost: boolean
}
type Placed = { kind: Kind; order: number | null; row: Row | null; scenario: Scenario; group: string; sort: number }
const RANK = { high: 0, medium: 1, low: 2 }

/** The steps that a `changesOrder` text names, as alternatives: "send, stop > send: ...", or else ids anywhere in the sentence. */
function stepsIn(text: string, ids: Set<string>): string[][] {
  const head = text.split(':', 1)[0]!.split(',').map((x) => x.split('>').map((s) => s.trim()))
  if (text.includes(':') && head.flat().every((x) => ids.has(x))) return head
  const words = new Set(text.match(/[\p{L}\p{N}_-]+/gu) ?? [])
  return [...ids].filter((id) => words.has(id)).map((id) => [id])
}
/** Where the last of these steps is done, if they are done one after the other; -1 if not. */
function endOf(run: string[], steps: Scenario['steps'], refusedToo = false): number {
  let at = -1
  for (const step of run) {
    at = steps.findIndex((s, i) => i > at && s.step === step && (refusedToo || s.result === 'accepted'))
    if (at < 0) return -1
  }
  return at
}
/** Without the technical remark that a long name ends with. */
const brief = (name: string) => name.replace(/\s*(\[[^\]]*\]|\([^()]*\))$/, '') || name

function entriesOf(table: ValueTable, ids: Set<string>): Entry[] {
  const known = (at: string[] | undefined) => ({ at: (at ?? []).filter((s) => ids.has(s)), lost: (at ?? []).length > 0 && !at!.some((s) => ids.has(s)) })
  return [
    ...table.fields.flatMap((f) => f.classes.map((c): Entry => ({
      field: f.field, class: c.class, label: brief(f.text), name: brief(c.class), value: typeof c.value === 'string' ? c.value : JSON.stringify(c.value),
      expected: c.expected, note: c.note, source: c.source, how: c.changesOrder, moves: c.changesOrder === undefined ? [] : stepsIn(c.changesOrder, ids), ...known(c.at ?? f.at),
    }))),
    ...table.environment.map((c): Entry => ({
      field: ENVIRONMENT, class: c.condition, label: '', name: c.text.replace(/\.$/, ''), value: c.text, expected: c.expected, note: c.note, source: c.source, moves: [], ...known(c.at),
    })),
  ]
}
const say = (e: Entry) => e.label === '' ? e.name : `${e.label}: ${e.name}`

function checkOrders(orders: Scenario[]) {
  const problems: string[] = [], seen = new Set<string>()
  if (orders.length === 0) problems.push('there is no order scenario to put values on')
  for (const o of orders) {
    if (seen.has(o.id)) problems.push(`scenario ${o.id} appears twice`)
    seen.add(o.id)
    if (o.values.length > 0) problems.push(`scenario ${o.id} already has values`)
    if (!Object.hasOwn(RANK, o.severity)) problems.push(`scenario ${o.id}: severity must be high, medium or low`)
  }
  if (problems.length > 0) throw new Error(`cannot combine:\n${problems.map((p) => `- ${p}`).join('\n')}`)
}

function groupBy<T>(list: T[], key: (x: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>()
  for (const x of list) { const k = key(x), of = out.get(k); if (of) of.push(x); else out.set(k, [x]) }
  return out
}

/** Compares lists of numbers, the first difference decides. */
const before = (x: number[], y: number[]) => { const i = x.findIndex((v, k) => v !== y[k]); return i < 0 ? 0 : x[i]! - y[i]! }
function least<T>(list: T[], cost: (x: T) => number[] | null): T | undefined {
  let best: { x: T; cost: number[] } | undefined
  for (const x of list) { const c = cost(x); if (c && (!best || before(c, best.cost) < 0)) best = { x, cost: c } }
  return best?.x
}

/** Expects a table without problems (`parseValueTable`). The same input always gives the same result. */
export function combineScenarios(orders: Scenario[], table: ValueTable, options: CombineOptions = {}): Combined {
  const { limit = Infinity, lang = 'en' } = options, w = valueWords[lang]
  if (limit !== Infinity && (!Number.isInteger(limit) || limit < 1)) throw new Error('limit must be a whole number of at least 1')
  checkOrders(orders)
  const found = pairwise(table), entries = entriesOf(table, new Set(orders.flatMap((o) => o.steps.map((s) => s.step))))
  const entry = (ref: ValueRef) => entries.find((e) => sameValue(e, ref))!
  const taken = new Set(orders.map((o) => o.id)), uses = new Set<string>(), all = orders.map((_, i) => i)

  const known = new Map<string, number[]>()
  /** `endOf` for every order; the same few runs of steps are asked for again and again. */
  const ends = (run: string[], refusedToo = false) => {
    const key = `${refusedToo} ${run.join('>')}`, had = known.get(key) ?? orders.map((o) => endOf(run, o.steps, refusedToo))
    known.set(key, had)
    return had
  }
  /** Some order really has the steps that this value changes. */
  const movable = (e: Entry) => e.moves.some((run) => ends(run).some((at) => at >= 0))

  /** A whole order for a value that changes it. */
  const wholeOrder = (mover: Entry, others: Entry[]) => least(all, (i) => {
    const { steps, severity } = orders[i]!, last = Math.max(-1, ...mover.moves.map((run) => ends(run)[i]!))
    // Elsewhere in the order, or with a refused step at the end, the order is about something else.
    if (last < Math.max(0, steps.length - 2) || steps.at(-1)!.result === 'refused' || !others.every((e) => e.at.length === 0 || e.at.some((s) => ends([s])[i]! >= 0))) return null
    // Fewer actors: less that has nothing to do with the value.
    return [uses.has(`${i} ${mover.field}`) ? 1 : 0, -RANK[severity], new Set(steps.map((s) => s.actor)).size, steps.length, i]
  })
  /** The shortest way to where the values matter: which order, and where it is cut. */
  const shortWay = (row: Entry[], alone: Entry | undefined) => {
    for (const refusedToo of [false, true]) {
      const needs = row.map((e) => ({ e, runs: (movable(e) && (e === alone || !alone) ? e.moves : e.at.map((s) => [s])).map((run) => ends(run, refusedToo)) })).filter((n) => n.runs.length > 0)
      const cuts = all.flatMap((order) => {
        let rank = 0, cut = 0
        for (const { e, runs } of needs) {
          const places = runs.map((at, r) => ({ r, at: at[order]! })).filter((p) => p.at >= 0)
          // Next to an invalid value the others only have to be there; the way ends with the invalid one.
          const place = alone && e !== alone ? least(places, (p) => [p.at]) : least(places, (p) => [p.r])
          if (!place) return []
          if (!alone || e === alone) rank += place.r
          cut = Math.max(cut, place.at)
        }
        return [{ order, cut, rank }]
      })
      // The last step of a severe order breaks a rule, which is another matter than the value.
      const best = least(cuts, (c) => [orders[c.order]!.severity === 'high' && c.cut === orders[c.order]!.steps.length - 1 ? 1 : 0, c.rank, c.cut, c.order])
      if (best) return best
    }
    return undefined
  }

  const placed: Placed[] = orders.map((o, i) => ({ kind: o.severity === 'high' ? 'severe' : 'order', order: i, row: null, scenario: o, group: '', sort: i }))
  found.rows.forEach((row, number) => {
    const values = row.values.map(entry), alone = row.alone ? values.find((e) => sameValue(e, row.alone!)) : undefined
    const mover = alone ? undefined : values.find(movable), context = values.filter((e) => row.context.some((c) => sameValue(c, e)))
    const lead = alone ?? (mover && !context.includes(mover) ? mover : undefined) ?? values.find((e) => !context.includes(e))!
    let id = `V${number + 1}`
    while (taken.has(id)) id += '_'
    taken.add(id)
    const whole = mover && wholeOrder(mover, values.filter((e) => e !== mover)), attached = values.some((e) => e.at.length > 0 || movable(e))
    const way = whole === undefined && attached ? shortWay(values, alone) : undefined
    if (whole !== undefined) uses.add(`${whole} ${mover!.field}`)
    const base = whole !== undefined ? { order: orders[whole]!, cut: orders[whole]!.steps.length - 1 } : way ? { order: orders[way.order]!, cut: way.cut } : undefined
    const scenario = build(id, values, alone, context, base, whole !== undefined, w)
    placed.push({
      kind: base === undefined ? 'data' : (movable(lead) || whole !== undefined ? 'changes' : 'value'), order: whole ?? way?.order ?? null, row, scenario, group: lead.field,
      // Invalid values and conditions before valid ones, otherwise as in the table.
      sort: (alone ? 0 : entries.length) + entries.indexOf(lead),
    })
  })

  const kept = choose(placed, limit)
  return { scenarios: kept.map((p) => p.scenario), coverage: coverageOf(kept, placed, orders, table, entries, found, w) }
}

/** Every kind keeps a share of a tight limit, and within a kind the fields take turns. */
function choose(placed: Placed[], limit: number): Placed[] {
  const queues = KINDS.map((kind) => {
    const groups = [...groupBy(placed.filter((p) => p.kind === kind).sort((x, y) => x.sort - y.sort), (p) => p.group).values()]
    return groups.flatMap((g) => g.map((p, turn) => ({ p, turn }))).sort((x, y) => x.turn - y.turn).map((x) => x.p)
  })
  const share = Math.max(1, Math.floor(limit / (2 * KINDS.length))), counts = queues.map(() => 0)
  let left = limit
  for (const most of [share, Infinity]) queues.forEach((q, i) => {
    const more = Math.min(q.length - counts[i]!, most, left)
    counts[i]! += more
    left -= more
  })
  // Chosen in turns, shown field by field.
  const at = new Map(placed.map((p, i) => [p, i]))
  return queues.flatMap((q, i) => {
    const part = q.slice(0, counts[i]!), fields = [...new Set(q.map((p) => p.group))]
    return part.sort((x, y) => fields.indexOf(x.group) - fields.indexOf(y.group) || x.sort - y.sort || at.get(x)! - at.get(y)!)
  })
}

const cutText = (s: string) => { const c = [...s.replace(/\s+/g, ' ')]; return c.length > 60 ? `${c.slice(0, 40).join('')}… (${[...s].length})` : c.join('') }

function build(id: string, values: Entry[], alone: Entry | undefined, context: Entry[], base: { order: Scenario; cut: number } | undefined, whole: boolean, w: ValueWords): Scenario {
  const expected: Expected[] = values.flatMap((e): Expected[] => {
    // The values next to an invalid one do not get their own result: the work stops, or may stop, before them.
    // Neither does one that is here only to make another possible: its result holds for the ordinary case.
    if ((alone && e !== alone) || context.includes(e)) return []
    if (e.expected !== undefined && e.expected !== UNDECIDED) return [{ text: e.expected, from: 'rule', rule: e.source }]
    return [{ text: [w.ask(say(e)), e.note].filter(Boolean).join(' '), from: 'decision-needed' }]
  })
  const layers = new Set<Layer>(base ? base.order.layers : [])
  for (const e of values) layers.add(e.field === ENVIRONMENT ? 'environment' : 'data')
  const shown = values.map((e) => e.field === ENVIRONMENT ? e.name : `${e.label} = "${cutText(e.value)}" (${e.name})`).join('; ')
  const why = [w.tries(shown), ...(whole ? [w.sameOrder(base!.order.id)] : base ? [alone && alone.field !== ENVIRONMENT ? w.stopsInvalid : w.stops] : [w.noOrder])]
  for (const e of values) if (e.moves.length > 0 && (!alone || e === alone)) why.push(w.changes(say(e), e.how!.replace(/^[\w\s,>-]*:\s*/, '')))
  const names = values.map(say).join(' + '), lead = values[0]!
  return {
    id, title: whole ? `${names} [${base!.order.title}]` : base ? names : `${w.noOrderTitle}: ${names}`, layers: [...layers],
    steps: base ? base.order.steps.slice(0, base.cut + 1) : [{ step: `data:${lead.field}`, actor: '', text: w.useValue(names), result: 'accepted' }],
    values: values.map((e) => ({ field: e.field, class: e.class, value: e.value })),
    expected: whole ? [...expected, ...base!.order.expected] : expected, why: why.join(' '),
    severity: whole && base!.order.severity === 'high' ? 'high' : alone || values.some((e) => e.moves.length > 0) ? 'medium' : 'low',
    covers: [
      ...(whole ? base!.order.covers : []), ...values.map((e) => `value:${e.field}=${e.class}`),
      ...values.flatMap((a, i) => values.slice(i + 1).map((b) => `pair:${a.field}=${a.class}+${b.field}=${b.class}`)),
    ],
  }
}

function coverageOf(kept: Placed[], placed: Placed[], orders: Scenario[], table: ValueTable, entries: Entry[], found: Pairwise, w: ValueWords): Coverage {
  const { pairs, impossible, neverUsed } = found, rows = kept.flatMap((p) => p.row ? [p.row] : [])
  const missingPairs = pairs.filter((pair) => !rows.some((row) => rowCovers(row, pair))), ref = ({ field, class: name }: ValueRef): ValueRef => ({ field, class: name })
  // A valid value seen only next to an invalid one has not been tried, unless there is no other way.
  const tried = (e: ValueRef) => {
    const clean = found.rows.some((row) => row.alone === null && rowHas(row, e))
    return rows.some((row) => rowHas(row, e) && (!clean || row.alone === null))
  }
  const missingValues = entries.filter((e) => !tried(e)), complete = new Set(kept.flatMap((p) => p.row === null ? [p.order!] : []))
  const missingOrders = orders.filter((_, i) => !complete.has(i)).map((o) => o.id)
  const changesOrder = entries.filter((e) => e.how !== undefined).map((e) => ({
    ...ref(e), how: e.how!, steps: e.moves.map((run) => run.join(' > ')), orders: orders.filter((o) => e.moves.some((run) => endOf(run, o.steps) >= 0)).length,
    tried: new Set(kept.filter((p) => p.row && p.kind === 'changes' && rowHas(p.row, e)).map((p) => p.order)).size,
  }))
  const loose = entries.filter((e) => placed.some((p) => p.kind === 'data' && p.row && rowHas(p.row, e))), withoutStep = loose.map((e) => ({ ...ref(e), lost: e.lost }))
  const decisions = entries.filter((e) => e.expected === undefined || e.expected === UNDECIDED).map(ref)
  const ordinary = table.fields.map((f) => ({ field: f.field, class: f.ordinary ?? f.classes.find((c) => c.valid)!.class }))
  const label = (r: ValueRef) => { const e = entries.find((x) => sameValue(x, r)); return e ? say(e) : `${r.field}=${r.class}` }
  const some = (list: string[], most = 5) => list.slice(0, most).join('; ') + (list.length > most ? `; ${w.andMore(list.length - most)}` : '')
  const both = (list: { a: ValueRef; b: ValueRef }[]) => some(list.map((p) => label(p.a) + w.with + label(p.b)))
  const because = (why: Pairwise['impossible'][number]['why']) => impossible.filter((p) => p.why === why)
  /** A field once with its number of values instead of every value. */
  const byField = (list: Entry[]) => some([...groupBy(list, (e) => e.field === ENVIRONMENT ? e.name : e.label)].map(([name, of]) => of.length > 1 ? `${name} (${of.length})` : of[0]!.field === ENVIRONMENT ? name : say(of[0]!)), 20)

  const notCovered: string[] = [], add = (n: number, text: () => string) => { if (n > 0) notCovered.push(text()) }
  add(placed.length - kept.length, () => w.dropped(placed.length - kept.length, placed.length))
  add(missingOrders.length, () => w.orders(missingOrders.length, orders.length, some(missingOrders)))
  add(missingPairs.length, () => w.pairs(missingPairs.length, pairs.length, both(missingPairs)))
  add(missingValues.length, () => w.values(missingValues.length, some(missingValues.map(say))))
  add(neverUsed.length, () => w.never(some(neverUsed.map(label))))
  for (const [why, text] of [['constraints', w.forbidden], ['one-invalid', w.hidden], ['too-many', w.tooMany]] as const) add(because(why).length, () => text(because(why).length, both(because(why))))
  add(loose.filter((e) => !e.lost).length, () => w.noAt(byField(loose.filter((e) => !e.lost))))
  add(loose.filter((e) => e.lost).length, () => w.lostAt(byField(loose.filter((e) => e.lost))))
  for (const c of changesOrder) if (c.orders === 0) notCovered.push(c.steps.length === 0 ? w.lostChange(label(c), c.how) : w.noSuchOrder(label(c), c.steps.join(', ')))
  const partly = changesOrder.filter((c) => c.tried < c.orders)
  add(partly.length, () => w.someOrders(partly.length, some(partly.map((c) => w.ofOrders(label(c), c.tried, c.orders)))))
  add(ordinary.length, () => w.ordinary(some(ordinary.map(label), 20)))
  add(table.fields.length > 1 ? 1 : 0, () => w.onlyLinked)
  const kinds = Object.fromEntries(KINDS.map((k) => [k, { total: placed.filter((p) => p.kind === k).length, kept: kept.filter((p) => p.kind === k).length }])) as Coverage['kinds']
  return {
    kinds, pairs: { total: pairs.length, covered: pairs.length - missingPairs.length, missing: missingPairs, impossible },
    values: { total: entries.length, covered: entries.length - missingValues.length, missing: missingValues.map(ref) },
    orders: { total: orders.length, covered: orders.length - missingOrders.length, missing: missingOrders },
    changesOrder, withoutStep, ordinary, decisions, notCovered,
  }
}
