/** A rule as data, so that neither the driver nor project code decides whether it held. */
import { canonical, CannotCompare, type State, type Value } from './types.ts'

/**
 * Every line must hold. `left` and `right` are a name from `observe`, a sum of names, or a value.
 * Example: stock and paid orders add up to 1:
 *   { left: { sum: ["stock", "paid"] }, op: "==", right: { value: 1 } }
 * `accepted.a` and `accepted.b` are the answers of the two racing calls.
 */
export type Side = { name: string } | { sum: string[] } | { value: Value }
export type Check = { left: Side; op: '==' | '!=' | '<' | '<=' | '>' | '>='; right: Side }
export type RuleCheck = { id: string; text: string; holds: Check[] }

function valueOf(side: Side, state: State): Value {
  const get = (name: string): Value => {
    if (!(name in state)) throw new CannotCompare(`the rule names "${name}", which observe does not return`)
    return state[name]!
  }
  if ('value' in side) return side.value
  if ('name' in side) return get(side.name)
  return side.sum.reduce((total, name) => {
    const n = get(name)
    if (typeof n !== 'number' && typeof n !== 'boolean') throw new CannotCompare(`the rule adds up "${name}", which is not a number`)
    return total + Number(n)
  }, 0)
}

export function ruleHolds(rule: RuleCheck, state: State): boolean {
  if (rule.holds.length === 0) throw new CannotCompare(`rule "${rule.id}" checks nothing`)
  return rule.holds.every(({ left, op, right }) => {
    const a = valueOf(left, state), b = valueOf(right, state)
    if (op === '==') return canonical(a) === canonical(b)
    if (op === '!=') return canonical(a) !== canonical(b)
    if (typeof a !== 'number' || typeof b !== 'number') throw new CannotCompare(`rule "${rule.id}" compares ${canonical(a)} ${op} ${canonical(b)}, which are not both numbers`)
    return op === '<' ? a < b : op === '<=' ? a <= b : op === '>' ? a > b : a >= b
  })
}
