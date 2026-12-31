/** Reads a value table and says everything that is wrong with it at once. */
import { readFile } from 'node:fs/promises'
import { canHold } from './pairwise.ts'
import { ENVIRONMENT, NORMAL, type ValueTable } from './types.ts'

type Bag = Record<string, unknown>
const isBag = (x: unknown): x is Bag => typeof x === 'object' && x !== null && !Array.isArray(x)
const isText = (x: unknown): x is string => typeof x === 'string' && x.trim() !== ''

/** Every problem of a parsed table, in the order of the file. Empty: `value` is a usable table. */
export function valueTableProblems(value: unknown): string[] {
  const out: string[] = []
  if (!isBag(value)) return ['the value table must be an object with fields, environment and constraints']
  const known = new Map<string, Set<string>>()
  // A misspelt optional key would otherwise lose an expected result without a word.
  const keys = (at: string, bag: Bag, allowed: string[]) => {
    for (const key of Object.keys(bag)) if (!allowed.includes(key)) out.push(`${at}: unknown key "${key}"; allowed are ${allowed.join(', ')}`)
  }
  const texts = (at: string, bag: Bag, required: string[], optional: string[]) => {
    for (const key of required) if (!isText(bag[key])) out.push(`${at}: ${key} is missing or not a text`)
    for (const key of optional) if (bag[key] !== undefined && !isText(bag[key])) out.push(`${at}: ${key} must be a text; leave it out if there is none`)
  }
  const steps = (at: string, bag: Bag, mayBeEmpty: boolean) => {
    if (bag.at === undefined) return
    if (!Array.isArray(bag.at) || !bag.at.every(isText)) out.push(`${at}: at must be a list of step ids`)
    else if (bag.at.length === 0 && !mayBeEmpty) out.push(`${at}: at is empty; leave it out if no step fits`)
  }
  const list = (key: string, required: boolean): unknown[] => {
    if (value[key] === undefined && !required) return []
    if (Array.isArray(value[key])) return value[key]
    out.push(`${key} must be a list`)
    return []
  }
  keys('table', value, ['fields', 'environment', 'constraints'])

  list('fields', true).forEach((field, i) => {
    if (!isBag(field)) { out.push(`fields[${i}] must be an object`); return }
    const at = isText(field.field) ? `field ${field.field}` : `fields[${i}]`
    keys(at, field, ['field', 'text', 'classes', 'at', 'with', 'ordinary', 'note'])
    texts(at, field, ['field', 'text'], ['ordinary', 'note'])
    steps(at, field, false)
    if (field.field === ENVIRONMENT) out.push(`${at}: the name "${ENVIRONMENT}" is reserved for conditions; choose another`)
    const names = new Set<string>()
    if (isText(field.field)) {
      if (known.has(field.field)) out.push(`${at} appears twice`)
      else known.set(field.field, names)
    }
    if (!Array.isArray(field.classes) || field.classes.length === 0) { out.push(`${at}: classes must be a list with at least one class`); return }
    let valid = false, unclear = false
    field.classes.forEach((c: unknown, j) => {
      if (!isBag(c)) { out.push(`${at}, classes[${j}] must be an object`); unclear = true; return }
      const name = isText(c.class) ? c.class : `classes[${j}]`, here = `${at}, class ${name}`
      keys(here, c, ['class', 'value', 'valid', 'expected', 'changesOrder', 'at', 'source', 'note'])
      texts(here, c, ['class', 'source'], ['expected', 'changesOrder', 'note'])
      steps(here, c, true)
      if (names.has(name)) out.push(`${here} appears twice`)
      names.add(name)
      if (c.value === undefined) out.push(`${here}: value is missing; write the value itself, null is allowed`)
      if (typeof c.valid !== 'boolean') { out.push(`${here}: valid must be true or false`); unclear = true }
      else valid ||= c.valid
    })
    if (!valid && !unclear) out.push(`${at}: needs at least one valid class, otherwise no other field can be tried without an error in this one`)
    if (isText(field.ordinary) && !field.classes.some((c: unknown) => isBag(c) && c.class === field.ordinary && c.valid === true)) out.push(`${at}: ordinary must name one of its valid classes`)
  })
  for (const field of Array.isArray(value.fields) ? value.fields : []) {
    if (!isBag(field) || field.with === undefined) continue
    if (!Array.isArray(field.with)) { out.push(`field ${field.field}: with must be a list of field names`); continue }
    for (const other of field.with) if (other === field.field || !known.has(other)) out.push(`field ${field.field}: with names ${other === field.field ? 'the field itself' : `unknown field ${JSON.stringify(other)}`}`)
  }

  const conditions = new Set<string>()
  list('environment', false).forEach((c, i) => {
    if (!isBag(c)) { out.push(`environment[${i}] must be an object`); return }
    const at = isText(c.condition) ? `condition ${c.condition}` : `environment[${i}]`
    keys(at, c, ['condition', 'text', 'expected', 'at', 'source', 'note'])
    texts(at, c, ['condition', 'text', 'source'], ['expected', 'note'])
    steps(at, c, false)
    if (!isText(c.condition)) return
    if (c.condition === NORMAL) out.push(`${at}: the name "${NORMAL}" is reserved for "nothing is wrong"`)
    if (conditions.has(c.condition)) out.push(`${at} appears twice`)
    conditions.add(c.condition)
  })
  if (conditions.size > 0) known.set(ENVIRONMENT, new Set([NORMAL, ...conditions]))
  if (Array.isArray(value.fields) && value.fields.length === 0 && conditions.size === 0) out.push('the table is empty: it has no field and no condition')

  list('constraints', false).forEach((c, i) => {
    const at = `constraints[${i}]`
    if (!isBag(c)) { out.push(`${at} must be an object with if and then`); return }
    keys(at, c, ['if', 'then'])
    for (const side of ['if', 'then'] as const) {
      const choice = c[side]
      if (!isBag(choice) || Object.keys(choice).length === 0) { out.push(`${at}: ${side} must name at least one field and its class`); continue }
      for (const [field, wanted] of Object.entries(choice)) {
        const classes = known.get(field), names: unknown[] = Array.isArray(wanted) ? wanted : [wanted]
        if (!classes) { out.push(`${at}: ${side} uses unknown field "${field}"`); continue }
        if (names.length === 0) out.push(`${at}: ${side}.${field} is an empty list`)
        for (const name of names) if (typeof name !== 'string' || !classes.has(name)) out.push(`${at}: ${side}.${field} uses unknown class ${JSON.stringify(name)}; known are ${[...classes].join(', ')}`)
        if (side === 'then' && isBag(c.if) && Object.hasOwn(c.if, field)) out.push(`${at}: "${field}" is on both sides`)
      }
    }
  })
  if (out.length === 0 && !canHold(filled(value))) out.push('the constraints contradict each other: no combination with at most one invalid value or condition satisfies all of them')
  return out
}

const filled = (table: Bag) => ({ fields: table.fields, environment: table.environment ?? [], constraints: table.constraints ?? [] }) as ValueTable

/** Parses the text of a table. Throws one error that lists every problem. */
export function parseValueTable(text: string, name = 'value table'): ValueTable {
  let value: unknown
  try { value = JSON.parse(text) } catch (error) { throw new Error(`${name} is not valid JSON: ${(error as Error).message}`) }
  const problems = valueTableProblems(value)
  if (problems.length > 0) throw new Error(`${name} has ${problems.length} problem${problems.length === 1 ? '' : 's'}:\n${problems.map((p) => `- ${p}`).join('\n')}`)
  return filled(value as Bag)
}

export async function loadValueTable(path: string): Promise<ValueTable> {
  return parseValueTable(await readFile(path, 'utf8'), path)
}
