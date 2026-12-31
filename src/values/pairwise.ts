/**
 * The combinations of values worth a test: every value once, and every pair of values that can affect each other.
 *
 * Two fields affect each other if one names the other in `with`; a constraint links only the classes it names. All
 * other fields keep their ordinary value, which a row does not mention. A row mentions at most three values.
 *
 * An invalid value usually stops the work before anything else is looked at, and so does a failing environment.
 * Two of them in one row would hide each other, so a row has at most one, and ordinary values count as tried only
 * in a row without any, unless the constraints never let them occur in such a row.
 */
import { ENVIRONMENT, NORMAL, type Choice, type ValueTable } from './types.ts'

export type ValueRef = { field: string; class: string }
/** `clean`: counts only in a row without an invalid value or condition. */
export type Pair = { a: ValueRef; b: ValueRef; clean: boolean }
export type Row = {
  /** The values this row is about. Every field that is not here has its ordinary value. */
  values: ValueRef[]
  /** The one invalid value or condition of this row. */
  alone: ValueRef | null
  /** Values that are here only because a constraint rules out the ordinary one next to another value of the row. */
  context: ValueRef[]
}
export type Pairwise = {
  rows: Row[]
  /** Every pair of linked values that can occur. `rows` has all of them. */
  pairs: Pair[]
  /** Linked pairs that cannot occur, and what forbids them. */
  impossible: { a: ValueRef; b: ValueRef; why: 'constraints' | 'one-invalid' | 'too-many' }[]
  /** Classes that cannot occur in any row. */
  neverUsed: ValueRef[]
}
export const MOST_VALUES = 3

type Factor = { field: string; ordinary: number; values: { name: string; alone: boolean; moves: boolean }[] }
type Side = { factor: number; values: Set<number> }[]
type Model = { factors: Factor[]; constraints: { if: Side; then: Side }[]; bound: number[] }
type Spot = [factor: number, value: number]
const EMPTY = -1

function modelOf(table: ValueTable): Model {
  const factors: Factor[] = table.fields.map((f) => ({
    field: f.field, ordinary: f.classes.findIndex((c) => f.ordinary === undefined ? c.valid : c.class === f.ordinary),
    values: f.classes.map((c) => ({ name: c.class, alone: !c.valid, moves: c.changesOrder !== undefined })),
  }))
  if (table.environment.length > 0) factors.push({ field: ENVIRONMENT, ordinary: 0, values: [{ name: NORMAL, alone: false, moves: false }, ...table.environment.map((c) => ({ name: c.condition, alone: true, moves: false }))] })
  const side = (choice: Choice): Side => Object.entries(choice).map(([field, wanted]) => {
    const factor = factors.findIndex((f) => f.field === field)
    return { factor, values: new Set([wanted].flat().map((name) => factors[factor]!.values.findIndex((v) => v.name === name))) }
  })
  const constraints = table.constraints.map((c) => ({ if: side(c.if), then: side(c.then) }))
  const bound = new Set(constraints.flatMap((c) => [...c.if, ...c.then]).map((s) => s.factor))
  return { factors, constraints, bound: [...bound].sort((a, b) => a - b) }
}

/**
 * Completes a partly filled row with at most `most` invalid values and at most `extra` values that are not the
 * ordinary ones. Returns the values it had to add beyond the ordinary, or null.
 */
function complete(model: Model, row: number[], most: number, extra: number): Spot[] | null {
  const alone = row.reduce((n, v, f) => n + (v !== EMPTY && model.factors[f]!.values[v]!.alone ? 1 : 0), 0)
  if (alone > most) return null
  let next = EMPTY
  for (const c of model.constraints) {
    if (!c.if.every((s) => s.values.has(row[s.factor]!))) continue
    for (const s of c.then) {
      if (row[s.factor] === EMPTY) next = s.factor
      else if (!s.values.has(row[s.factor]!)) return null
    }
  }
  // What a constraint asks for right now comes first. Fields outside all constraints simply stay ordinary.
  if (next === EMPTY) next = model.bound.find((f) => row[f] === EMPTY) ?? EMPTY
  if (next === EMPTY) return []
  const { ordinary, values } = model.factors[next]!
  const order = [ordinary, ...values.flatMap((v, i) => i === ordinary || v.alone ? [] : [i]), ...values.flatMap((v, i) => v.alone ? [i] : [])]
  for (const v of order) {
    if (v !== ordinary && extra === 0) break
    const added = complete(model, row.with(next, v), most, v === ordinary ? extra : extra - 1)
    if (added) return v === ordinary ? added : [[next, v], ...added]
  }
  return null
}
const rowWith = (model: Model, spots: Spot[]) => {
  const row = model.factors.map(() => EMPTY)
  for (const [f, v] of spots) row[f] = v
  return row
}

/** Whether any combination at all satisfies the constraints. */
export function canHold(table: ValueTable): boolean {
  const model = modelOf(table)
  return complete(model, rowWith(model, []), 1, Infinity) !== null
}

type Target = { spots: Spot[]; clean: boolean }
const keyOf = (spots: Spot[]) => spots.map(([f, v]) => `${f}.${v}`).sort().join('/')

/** The pairs of classes that can affect each other, each with the lower field first. */
function linked(model: Model, table: ValueTable): Spot[][] {
  const { factors } = model, out = new Map<string, Spot[]>()
  const add = (a: Spot, b: Spot) => { const pair = a[0] < b[0] ? [a, b] : [b, a]; out.set(keyOf(pair), pair) }
  table.fields.forEach((field, f) => {
    for (const other of field.with ?? []) {
      const g = factors.findIndex((x) => x.field === other)
      factors[f]!.values.forEach((_, v) => factors[g]!.values.forEach((_, w) => add([f, v], [g, w])))
    }
  })
  for (const c of model.constraints) for (const a of c.if) for (const b of c.then) for (const v of a.values) for (const w of b.values) add([a.factor, v], [b.factor, w])
  // "Nothing is wrong" is the ordinary state, not something to try.
  const normal = ([f, v]: Spot) => factors[f]!.field === ENVIRONMENT && v === 0
  return [...out.values()].filter((pair) => !pair.some(normal)).sort((x, y) => x[0]![0] - y[0]![0] || x[1]![0] - y[1]![0] || x[0]![1] - y[0]![1] || x[1]![1] - y[1]![1])
}

/** Expects a table without problems. The same table always gives the same rows. */
export function pairwise(table: ValueTable): Pairwise {
  const model = modelOf(table), { factors } = model
  const ref = ([f, v]: Spot): ValueRef => ({ field: factors[f]!.field, class: factors[f]!.values[v]!.name })
  const value = ([f, v]: Spot) => factors[f]!.values[v]!
  /** The fewest further values that make these possible together. */
  const added = (spots: Spot[], most: number): Spot[] | null => {
    for (let extra = 0; extra <= MOST_VALUES - spots.length; extra++) {
      const found = complete(model, rowWith(model, spots), most, extra)
      if (found) return found
    }
    return null
  }
  const pairs: Pair[] = [], impossible: Pairwise['impossible'] = [], neverUsed: ValueRef[] = [], open = new Map<string, Target>()
  for (const spots of linked(model, table)) {
    const a = ref(spots[0]!), b = ref(spots[1]!), clean = added(spots, 0) !== null, fits = (most: number) => complete(model, rowWith(model, spots), most, Infinity) !== null
    if (clean || added(spots, 1)) { pairs.push({ a, b, clean }); open.set(keyOf(spots), { spots, clean }) }
    else impossible.push({ a, b, why: fits(1) ? 'too-many' : fits(factors.length) ? 'one-invalid' : 'constraints' })
  }
  factors.forEach((factor, f) => factor.values.forEach((_, v) => {
    if (factor.field === ENVIRONMENT && v === 0) return
    const spots: Spot[] = [[f, v]], clean = added(spots, 0) !== null
    if (clean || added(spots, 1)) open.set(keyOf(spots), { spots, clean })
    else neverUsed.push(ref([f, v]))
  }))

  const contextOf = (spots: Spot[]): Spot[] => {
    const at = new Map(spots), forced = model.constraints.filter((c) => c.if.every((s) => s.values.has(at.get(s.factor) ?? factors[s.factor]!.ordinary)))
      .flatMap((c) => c.then.filter((s) => !s.values.has(factors[s.factor]!.ordinary)).map((s) => s.factor))
    const context = spots.filter((s) => forced.includes(s[0]) && !value(s).alone)
    return context.length < spots.length ? context : []
  }
  const rows: Row[] = [], isOpen = (spots: Spot[]) => open.get(keyOf(spots))
  /** A third value, if it brings another open pair. Not next to a value that changes the order: it would change it too. */
  const third = (spots: Spot[]): Spot | undefined => {
    let best: Spot | undefined, most = 0
    factors.forEach((factor, f) => {
      if (spots.some(([g]) => g === f)) return
      factor.values.forEach((x, v) => {
        if (x.alone || (x.moves && spots.some((s) => value(s).moves))) return
        const gain = spots.filter((s) => isOpen([s, [f, v]])?.clean).length
        if (gain > most && added([...spots, [f, v]], 0)?.length === 0) { best = [f, v]; most = gain }
      })
    })
    return best
  }
  // Clean targets are all done before the first row with an invalid value, so such a row never takes one away.
  for (const clean of [true, false]) for (const [key, seed] of open) {
    if (seed.clean !== clean || !open.has(key)) continue
    const spots = [...seed.spots, ...added(seed.spots, clean ? 0 : 1)!]
    if (clean && spots.length === 2) { const more = third(spots); if (more) spots.push(more) }
    spots.sort((x, y) => x[0] - y[0])
    spots.forEach((s, i) => { open.delete(keyOf([s])); for (const t of spots.slice(i + 1)) open.delete(keyOf([s, t])) })
    const alone = spots.find((s) => value(s).alone)
    rows.push({ values: spots.map(ref), alone: alone ? ref(alone) : null, context: contextOf(spots).map(ref) })
  }
  return { rows, pairs, impossible, neverUsed }
}

export const sameValue = (a: ValueRef, b: ValueRef) => a.field === b.field && a.class === b.class
export const rowHas = (row: Row, ref: ValueRef) => row.values.some((v) => sameValue(v, ref))
export const rowCovers = (row: Row, pair: Pair) => rowHas(row, pair.a) && rowHas(row, pair.b) && (!pair.clean || row.alone === null)
