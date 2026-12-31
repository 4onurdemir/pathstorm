/**
 * Puts the rows of a value table on scenarios that so far only have an order of steps. No product of the two:
 * at most one scenario per order plus one per row.
 *
 * - A row of ordinary values goes onto an order that has none yet. Values that change the order choose first,
 *   among the orders with their step.
 * - A row with an invalid value or a condition always gets a copy of an order: it may stop the steps early, and
 *   the order itself must still be tried without it.
 * - Orders left over get a row again only if that brings a value that changes the order to a step it changes.
 *
 * The result is ranked, and `limit` cuts it off at the end, so a smaller limit gives the start of the same list.
 */
import { pairwise, rowCovers, type Pair, type Pairwise, type Row, type ValueRef } from './pairwise.ts'
import { ENVIRONMENT, NORMAL, type Expected, type Layer, type Scenario, type ValueTable } from './types.ts'

export type CombineOptions = { /** The most scenarios to return. */ limit?: number }
export type Coverage = {
  /** `total`: pairs that can occur. `missing`: those of them that no returned scenario has. */
  pairs: { total: number; covered: number; missing: Pair[]; impossible: Pairwise['impossible'] }
  /** `missing` includes the classes that the constraints never allow. */
  values: { total: number; covered: number; missing: ValueRef[] }
  orders: { total: number; covered: number; /** Ids. */ missing: string[] }
  /** For each value that changes the order: its steps, how many orders have one of them, and how many of those it is tried on. */
  changesOrder: (ValueRef & { how: string; steps: string[]; orders: number; tried: number })[]
  /** Values and conditions without an expected result. */
  decisions: ValueRef[]
  /** The same in sentences, for a report. */
  notCovered: string[]
}
export type Combined = { scenarios: Scenario[]; coverage: Coverage }

type Change = ValueRef & { how: string; steps: string[]; /** Per order: 0 has no such step, 1 only refused, 2 accepted. */ weight: number[]; tried: Set<number> }
type Candidate = { order: number; row: number | null; /** First scenario of this order. */ first: boolean; hits: number; repeat: boolean }
const RANK = { high: 0, medium: 1, low: 2 }
const say = (x: ValueRef) => `${x.field}=${x.class}`

/** The step ids that a `changesOrder` text names: "send: two parts", or an id anywhere in the sentence. */
function stepsIn(text: string, ids: Set<string>): string[] {
  const head = text.split(':', 1)[0]!.trim()
  if (ids.has(head)) return [head]
  const words = new Set(text.match(/[\p{L}\p{N}_-]+/gu) ?? [])
  return [...ids].filter((id) => words.has(id))
}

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

/** Expects a table without problems (`parseValueTable`). The same input always gives the same result. */
export function combineScenarios(orders: Scenario[], table: ValueTable, options: CombineOptions = {}): Combined {
  const { limit = Infinity } = options
  if (limit !== Infinity && (!Number.isInteger(limit) || limit < 1)) throw new Error('limit must be a whole number of at least 1')
  checkOrders(orders)
  const { rows, pairs, impossible, neverUsed } = pairwise(table)
  const ids = new Set(orders.flatMap((o) => o.steps.map((s) => s.step)))
  const changes: Change[] = table.fields.flatMap((f) => f.classes.filter((c) => c.changesOrder !== undefined).map((c) => {
    const steps = stepsIn(c.changesOrder!, ids)
    const weight = orders.map((o) => Math.max(0, ...o.steps.filter((s) => steps.includes(s.step)).map((s) => s.result === 'accepted' ? 2 : 1)))
    return { field: f.field, class: c.class, how: c.changesOrder!, steps, weight, tried: new Set<number>() }
  }))
  const changesOf = rows.map((row) => changes.filter((c) => row.classes[c.field] === c.class))
  const hits = (order: number, row: number) => changesOf[row]!.reduce((n, c) => n + c.weight[order]!, 0)

  // Which row goes on which order.
  const uses = orders.map(() => 0), all: Candidate[] = []
  const place = (order: number, row: number | null, repeat = false) => {
    all.push({ order, row, first: row === null || (rows[row]!.alone === null && uses[order] === 0), hits: row === null ? 0 : hits(order, row), repeat })
    if (row === null) return
    uses[order]!++
    for (const c of changesOf[row]!) if (c.weight[order]! > 0) c.tried.add(order)
  }
  const best = (row: number) => orders.map((o, i) => ({ i, hits: hits(i, row), uses: uses[i]!, rank: RANK[o.severity] }))
    .sort((x, y) => y.hits - x.hits || x.uses - y.uses || x.rank - y.rank || x.i - y.i)[0]!.i
  const hasValues = (row: Row) => Object.entries(row.classes).some(([field, name]) => field !== ENVIRONMENT || name !== NORMAL)
  const clean = rows.flatMap((row, i) => row.alone === null && hasValues(row) ? [i] : [])
  const wanted = (row: number) => changesOf[row]!.some((c) => c.steps.length > 0)
  for (const row of [...clean.filter(wanted), ...clean.filter((r) => !wanted(r))]) place(best(row), row)
  orders.forEach((_, order) => {
    if (uses[order]! > 0) return
    // The value tried on the fewest orders so far goes next.
    const fewest = (row: number) => Math.min(...changesOf[row]!.filter((c) => c.weight[order]! > 0).map((c) => c.tried.size))
    const again = clean.filter((row) => hits(order, row) > 0).sort((x, y) => fewest(x) - fewest(y) || hits(order, y) - hits(order, x) || x - y)[0]
    place(order, again ?? null, again !== undefined)
  })
  rows.forEach((row, i) => { if (row.alone !== null) place(best(i), i) })

  // Rank. Severe orders are never the ones to go; then new pairs; then orders that bring no new pair.
  const pairsOf = rows.map((row) => pairs.flatMap((pair, i) => rowCovers(row, pair) ? [i] : []))
  const tier = (c: Candidate) => c.first && orders[c.order]!.severity === 'high' ? 0 : c.row === null || c.repeat ? 3 : c.hits > 0 && rows[c.row]!.alone === null ? 1 : 2
  const seen = new Set<number>(), ranked: { at: Candidate; fresh: number[] }[] = []
  const freshOf = (c: Candidate) => c.row === null ? [] : pairsOf[c.row]!.filter((p) => !seen.has(p))
  for (const level of [0, 1, 2, 3]) {
    let left = all.filter((c) => tier(c) === level).map((at) => ({ at, fresh: freshOf(at) }))
    while (left.length > 0) {
      left.sort((x, y) => y.fresh.length - x.fresh.length || y.at.hits - x.at.hits || RANK[orders[x.at.order]!.severity] - RANK[orders[y.at.order]!.severity] || x.at.order - y.at.order || (x.at.row ?? -1) - (y.at.row ?? -1))
      // Nothing new in any of them, and that cannot change any more: they stay in this order.
      if (left[0]!.fresh.length === 0) { ranked.push(...left); break }
      const next = left.shift()!
      ranked.push(next)
      for (const p of next.fresh) seen.add(p)
      left = left.map((c) => c.fresh.some((p) => seen.has(p)) ? { at: c.at, fresh: freshOf(c.at) } : c)
    }
  }
  const kept = ranked.slice(0, limit), taken = new Set(orders.map((o) => o.id))
  const scenarios = kept.map(({ at, fresh }) => at.row === null ? orders[at.order]!
    : build(orders[at.order]!, rows[at.row]!, at.row, changesOf[at.row]!.filter((c) => c.weight[at.order]! > 0), fresh.map((p) => pairs[p]!), table, taken))
  return { scenarios, coverage: coverageOf(kept.map((k) => k.at), { orders, table, rows, pairs, impossible, neverUsed, changes, dropped: ranked.length - kept.length }) }
}

function build(order: Scenario, row: Row, number: number, changes: Change[], fresh: Pair[], table: ValueTable, taken: Set<string>): Scenario {
  const { alone } = row, values: Scenario['values'] = [], expected: Expected[] = [], why = [order.why]
  const expect = (at: ValueRef, text: string, entry: { expected?: string; source: string }) => {
    // The values next to an invalid one do not get their own result: the work stops, or may stop, before them.
    if (alone && (alone.field !== at.field || alone.class !== at.class)) return
    expected.push(entry.expected !== undefined ? { text: entry.expected, from: 'rule', rule: entry.source }
      : { text: `Not decided: what must happen with ${say(at)} (${text})?`, from: 'decision-needed' })
  }
  for (const field of table.fields) {
    const c = field.classes.find((x) => x.class === row.classes[field.field])!
    values.push({ field: field.field, class: c.class, value: c.value })
    expect({ field: field.field, class: c.class }, field.text, c)
  }
  const condition = table.environment.find((c) => c.condition === row.classes[ENVIRONMENT])
  if (condition) {
    values.push({ field: ENVIRONMENT, class: condition.condition, value: condition.text })
    expect({ field: ENVIRONMENT, class: condition.condition }, condition.text, condition)
  }
  for (const c of changes) why.push(`${say(c)} changes the order: ${c.how}`)
  if (alone) why.push(`${say(alone)} is the only thing wrong here; steps marked accepted may be refused because of it.`)
  const layers = new Set<Layer>(order.layers)
  if (table.fields.length > 0) layers.add('data')
  if (condition) layers.add('environment')
  let id = `${order.id}+v${number + 1}`
  while (taken.has(id)) id += '_'
  taken.add(id)
  const named = alone ? [alone] : changes.length > 0 ? changes : values
  return {
    ...order, id, title: `${order.title} [${named.slice(0, 3).map(say).join(', ')}${named.length > 3 ? ', ...' : ''}]`,
    layers: [...layers], values, expected: [...order.expected, ...expected], why: why.filter((w) => w !== '').join(' '),
    covers: [...order.covers, ...fresh.map((p) => `pair:${say(p.a)},${say(p.b)}`)],
  }
}

type Parts = Pick<Pairwise, 'rows' | 'pairs' | 'impossible' | 'neverUsed'> & { orders: Scenario[]; table: ValueTable; changes: Change[]; dropped: number }
function coverageOf(kept: Candidate[], { orders, table, rows, pairs, impossible, neverUsed, changes, dropped }: Parts): Coverage {
  const used = [...new Set(kept.flatMap((c) => c.row === null ? [] : [c.row]))].map((r) => rows[r]!)
  const missingPairs = pairs.filter((pair) => !used.some((row) => rowCovers(row, pair)))
  const refs: ValueRef[] = [...table.fields.flatMap((f) => f.classes.map((c) => ({ field: f.field, class: c.class }))), ...table.environment.map((c) => ({ field: ENVIRONMENT, class: c.condition }))]
  const missingValues = refs.filter((v) => !used.some((row) => row.classes[v.field] === v.class))
  const usedOrders = new Set(kept.map((c) => c.order)), missingOrders = orders.filter((_, i) => !usedOrders.has(i)).map((o) => o.id)
  const changesOrder = changes.map((c) => ({
    field: c.field, class: c.class, how: c.how, steps: c.steps, orders: c.weight.filter((w) => w > 0).length,
    tried: new Set(kept.filter((k) => k.row !== null && c.weight[k.order]! > 0 && rows[k.row]!.classes[c.field] === c.class).map((k) => k.order)).size,
  }))
  const decisions: ValueRef[] = [
    ...table.fields.flatMap((f) => f.classes.filter((c) => c.expected === undefined).map((c) => ({ field: f.field, class: c.class }))),
    ...table.environment.filter((c) => c.expected === undefined).map((c) => ({ field: ENVIRONMENT, class: c.condition })),
  ]
  const some = (list: string[]) => list.slice(0, 5).join('; ') + (list.length > 5 ? `; and ${list.length - 5} more` : '')
  const pairText = (p: { a: ValueRef; b: ValueRef }) => `${say(p.a)} with ${say(p.b)}`
  const forbidden = impossible.filter((p) => p.why === 'constraints'), hidden = impossible.filter((p) => p.why === 'one-invalid')
  const notCovered: string[] = []
  if (dropped > 0) notCovered.push(`${dropped} scenarios were left out because of the limit.`)
  if (missingOrders.length > 0) notCovered.push(`${missingOrders.length} of ${orders.length} orders are not in the list: ${some(missingOrders)}.`)
  if (missingPairs.length > 0) notCovered.push(`${missingPairs.length} of ${pairs.length} possible pairs of values are not tried: ${some(missingPairs.map(pairText))}.`)
  if (missingValues.length > 0) notCovered.push(`${missingValues.length} values or conditions are not tried at all: ${some(missingValues.map(say))}.`)
  if (neverUsed.length > 0) notCovered.push(`The constraints never allow these, not even alone: ${some(neverUsed.map(say))}.`)
  if (forbidden.length > 0) notCovered.push(`${forbidden.length} pairs are impossible because of the constraints: ${some(forbidden.map(pairText))}.`)
  if (hidden.length > 0) notCovered.push(`${hidden.length} pairs are not tried because two invalid values or conditions would hide each other: ${some(hidden.map(pairText))}.`)
  for (const c of changesOrder) {
    if (c.steps.length === 0) notCovered.push(`${say(c)} is said to change the order ("${c.how}"), but the text names no step id of any scenario.`)
    else if (c.tried < c.orders) notCovered.push(`${say(c)} is tried on ${c.tried} of the ${c.orders} orders with ${c.steps.join(' or ')}.`)
  }
  if (table.fields.length + (table.environment.length > 0 ? 1 : 0) > 2) notCovered.push('Three or more values that fail only together are not looked for; pairs are.')
  return {
    pairs: { total: pairs.length, covered: pairs.length - missingPairs.length, missing: missingPairs, impossible },
    values: { total: refs.length, covered: refs.length - missingValues.length, missing: missingValues },
    orders: { total: orders.length, covered: orders.length - missingOrders.length, missing: missingOrders },
    changesOrder, decisions, notCovered,
  }
}
