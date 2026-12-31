/**
 * Every pair of classes that can occur together, in few rows.
 *
 * An invalid value usually stops the work before anything else is looked at, and so does a failing environment.
 * Two of them in one row would hide each other, so a row has at most one, and a pair of ordinary values counts
 * as tried only in a row without any, unless the constraints never let it occur in such a row.
 */
import { ENVIRONMENT, NORMAL, type Choice, type ValueTable } from './types.ts'

export type ValueRef = { field: string; class: string }
/** `clean`: counts only in a row without an invalid value or condition. */
export type Pair = { a: ValueRef; b: ValueRef; clean: boolean }
export type Row = {
  /** Field to class, for every field; `environment` is there if the table has conditions. */
  classes: Record<string, string>
  /** The one invalid value or condition of this row. */
  alone: ValueRef | null
}
export type Pairwise = {
  rows: Row[]
  /** Every pair that can occur. `rows` has all of them. */
  pairs: Pair[]
  /** Pairs that cannot occur, and what forbids them. */
  impossible: { a: ValueRef; b: ValueRef; why: 'constraints' | 'one-invalid' }[]
  /** Classes that cannot occur in any row. */
  neverUsed: ValueRef[]
}

type Factor = { field: string; values: { name: string; alone: boolean }[] }
type Side = { factor: number; values: Set<number> }[]
type Model = { factors: Factor[]; constraints: { if: Side; then: Side }[]; bound: number[] }
const EMPTY = -1

function modelOf(table: ValueTable): Model {
  const factors: Factor[] = table.fields.map((f) => ({ field: f.field, values: f.classes.map((c) => ({ name: c.class, alone: !c.valid })) }))
  if (table.environment.length > 0) factors.push({ field: ENVIRONMENT, values: [{ name: NORMAL, alone: false }, ...table.environment.map((c) => ({ name: c.condition, alone: true }))] })
  const side = (choice: Choice): Side => Object.entries(choice).map(([field, wanted]) => {
    const factor = factors.findIndex((f) => f.field === field)
    return { factor, values: new Set([wanted].flat().map((name) => factors[factor]!.values.findIndex((v) => v.name === name))) }
  })
  const constraints = table.constraints.map((c) => ({ if: side(c.if), then: side(c.then) }))
  const bound = new Set(constraints.flatMap((c) => [...c.if, ...c.then]).map((s) => s.factor))
  return { factors, constraints, bound: [...bound].sort((a, b) => a - b) }
}

const aloneIn = (model: Model, row: number[]) => row.reduce((n, v, f) => n + (v !== EMPTY && model.factors[f]!.values[v]!.alone ? 1 : 0), 0)

/** Whether a partly filled row can be completed with at most `most` invalid values. Leaves `row` as it was. */
function completable(model: Model, row: number[], most: number): boolean {
  if (aloneIn(model, row) > most) return false
  let next = EMPTY
  for (const c of model.constraints) {
    if (!c.if.every((s) => s.values.has(row[s.factor]!))) continue
    for (const s of c.then) {
      if (row[s.factor] === EMPTY) next = s.factor
      else if (!s.values.has(row[s.factor]!)) return false
    }
  }
  // What a constraint asks for right now comes first. Fields outside all constraints always have a valid class left.
  if (next === EMPTY) next = model.bound.find((f) => row[f] === EMPTY) ?? EMPTY
  if (next === EMPTY) return true
  const values = model.factors[next]!.values
  for (const alone of [false, true]) for (let v = 0; v < values.length; v++) {
    if (values[v]!.alone !== alone) continue
    row[next] = v
    const fits = completable(model, row, most)
    row[next] = EMPTY
    if (fits) return true
  }
  return false
}

/** Whether any row at all satisfies the constraints. */
export function canHold(table: ValueTable): boolean {
  const model = modelOf(table)
  return completable(model, model.factors.map(() => EMPTY), 1)
}

type Target = { at: [factor: number, value: number][]; clean: boolean }
const keyOf = (f: number, v: number, g: number, w: number) => f < g ? `${f}.${v}/${g}.${w}` : `${g}.${w}/${f}.${v}`

/** Expects a table without problems. The same table always gives the same rows. */
export function pairwise(table: ValueTable): Pairwise {
  const model = modelOf(table), { factors } = model
  const ref = (f: number, v: number): ValueRef => ({ field: factors[f]!.field, class: factors[f]!.values[v]!.name })
  const fits = (at: Target['at'], most: number) => {
    const row = factors.map(() => EMPTY)
    for (const [f, v] of at) row[f] = v
    return completable(model, row, most)
  }
  const pairs: Pair[] = [], impossible: Pairwise['impossible'] = [], neverUsed: ValueRef[] = []
  const open = new Map<string, Target>()
  factors.forEach((factor, f) => factor.values.forEach((_, v) => {
    if (!fits([[f, v]], 1)) neverUsed.push(ref(f, v))
    // One factor has no pairs; its classes are still worth one row each.
    else if (factors.length === 1) open.set(`${f}.${v}`, { at: [[f, v]], clean: false })
    for (let g = f + 1; g < factors.length; g++) for (let w = 0; w < factors[g]!.values.length; w++) {
      const at: Target['at'] = [[f, v], [g, w]], a = ref(f, v), b = ref(g, w), clean = fits(at, 0)
      if (clean || fits(at, 1)) { pairs.push({ a, b, clean }); open.set(keyOf(f, v, g, w), { at, clean }) }
      else impossible.push({ a, b, why: fits(at, factors.length) ? 'one-invalid' : 'constraints' })
    }
  }))

  const used = factors.map((f) => f.values.map(() => 0)), rows: Row[] = []
  const fill = (seed: Target): number[] => {
    const row = factors.map(() => EMPTY), most = seed.clean ? 0 : 1
    for (const [f, v] of seed.at) row[f] = v
    while (row.includes(EMPTY)) {
      const options: { f: number; v: number; alone: number; gain: number }[] = []
      row.forEach((taken, f) => {
        if (taken !== EMPTY) return
        factors[f]!.values.forEach((value, v) => {
          let gain = 0
          row.forEach((w, g) => { if (w !== EMPTY && open.get(keyOf(f, v, g, w))?.clean === seed.clean) gain++ })
          options.push({ f, v, alone: value.alone ? 1 : 0, gain })
        })
      })
      options.sort((x, y) => x.alone - y.alone || y.gain - x.gain || used[x.f]![x.v]! - used[y.f]![y.v]! || x.f - y.f || x.v - y.v)
      const best = options.find(({ f, v }) => {
        row[f] = v
        const good = completable(model, row, most)
        row[f] = EMPTY
        return good
      })
      if (!best) throw new Error('internal error: a row that could be completed has no next value')
      row[best.f] = best.v
    }
    return row
  }
  // Clean pairs are all done before the first row with an invalid value, so such a row never takes one away.
  for (const clean of [true, false]) for (const [key, seed] of open) {
    if (seed.clean !== clean || !open.has(key)) continue
    const row = fill(seed), odd = row.findIndex((v, f) => factors[f]!.values[v]!.alone)
    row.forEach((v, f) => {
      used[f]![v]!++
      open.delete(`${f}.${v}`)
      for (let g = f + 1; g < row.length; g++) {
        open.delete(keyOf(f, v, g, row[g]!))
      }
    })
    rows.push({ classes: Object.fromEntries(row.map((v, f) => [factors[f]!.field, factors[f]!.values[v]!.name])), alone: odd < 0 ? null : ref(odd, row[odd]!) })
  }
  return { rows, pairs, impossible, neverUsed }
}

export const rowCovers = (row: Row, pair: Pair) =>
  row.classes[pair.a.field] === pair.a.class && row.classes[pair.b.field] === pair.b.class && (!pair.clean || row.alone === null)
