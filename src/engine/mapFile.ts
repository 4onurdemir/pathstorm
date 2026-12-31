/** Reads map.json and map.blood, checks the shape, computes the hash. */
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { MapDoc } from '../contract.ts'

export type LoadedMap = { dir: string; doc: MapDoc; hash: string; source: string; problems: string[] }

/** sha256 over map.json and map.blood, each with its length in front so that text cannot move between them. */
export function hashOf(json: string, source: string): string {
  const hash = createHash('sha256')
  for (const text of [json, source]) hash.update(`${Buffer.byteLength(text)}\n`).update(text)
  return hash.digest('hex')
}

export async function loadMap(dir: string): Promise<LoadedMap> {
  const json = await readFile(join(dir, 'map.json'), 'utf8')
  const source = await readFile(join(dir, 'map.blood'), 'utf8')
  let doc: MapDoc
  try { doc = JSON.parse(json) } catch (error) { throw new Error(`map.json is not valid JSON: ${(error as Error).message}`) }
  return { dir, doc, hash: hashOf(json, source), source, problems: problemsOf(doc) }
}

const ID = /^[A-Za-z][A-Za-z0-9_-]*$/

/** Everything wrong with map.json itself. Whether it matches map.blood is checked once the map runs. */
export function problemsOf(doc: MapDoc): string[] {
  const out: string[] = []
  if (typeof doc !== 'object' || doc === null) return ['map.json must be an object']
  if (doc.schema !== 1) out.push('schema must be 1')
  for (const key of ['id', 'title', 'goal', 'language'] as const) if (typeof doc[key] !== 'string' || doc[key] === '') out.push(`${key} is missing`)
  if (doc.stakes !== undefined && doc.stakes !== 'low' && doc.stakes !== 'high') out.push('stakes must be "low" or "high"')
  for (const key of ['actors', 'steps', 'rules', 'safeguards', 'assumptions', 'bounds'] as const) {
    if (!Array.isArray(doc[key])) { out.push(`${key} must be a list`); continue }
    const seen = new Set<string>()
    for (const item of doc[key]) {
      if (!ID.test(item?.id ?? '')) out.push(`${key}: "${item?.id}" is not a usable id (letters, digits, _ and -)`)
      else if (seen.has(item.id)) out.push(`${key}: "${item.id}" appears twice`)
      seen.add(item?.id)
    }
  }
  for (const key of ['willTry', 'notCovered'] as const) if (!Array.isArray(doc[key])) out.push(`${key} must be a list`)
  if (out.length > 0) return out
  if (doc.steps.length === 0) out.push('a map needs at least one step')
  if (doc.rules.length === 0) out.push('a map needs at least one rule')
  const switches = [...doc.safeguards, ...doc.assumptions].map((s) => s.id)
  for (const id of switches) if (switches.indexOf(id) !== switches.lastIndexOf(id)) out.push(`"${id}" is both a safeguard and an assumption`)
  const actors = new Set(doc.actors.map((a) => a.id)), steps = new Set(doc.steps.map((s) => s.id))
  for (const step of doc.steps) {
    if (!actors.has(step.actor)) out.push(`step ${step.id}: no actor "${step.actor}"`)
    if (step.kind !== 'normal' && step.kind !== 'fault') out.push(`step ${step.id}: kind must be normal or fault`)
    if (step.only !== undefined && step.only !== 'before' && step.only !== 'after') out.push(`step ${step.id}: only must be before or after`)
    if (step.repairs !== undefined && typeof step.repairs !== 'boolean') out.push(`step ${step.id}: repairs must be true or false`)
    if (step.repairs === true && step.kind === 'fault') out.push(`step ${step.id}: a fault cannot be a repair; put repairs on the step it cuts`)
    if (step.cannotBeCut !== undefined && (typeof step.cannotBeCut !== 'string' || step.cannotBeCut.trim() === '')) out.push(`step ${step.id}: cannotBeCut needs a reason`)
    if (step.cuts !== undefined) {
      if (step.kind !== 'fault') out.push(`step ${step.id}: only a fault can have cuts`)
      if (!Array.isArray(step.cuts) || step.cuts.length === 0) out.push(`step ${step.id}: cuts must be a list of step ids`)
      else for (const id of step.cuts) if (!steps.has(id)) out.push(`step ${step.id}: cuts names unknown step "${id}"`)
    }
    if (typeof step.label !== 'string' || !Array.isArray(step.refs)) out.push(`step ${step.id}: needs label and refs`)
  }
  for (const rule of doc.rules) {
    if (typeof rule.text !== 'string' || rule.text === '') out.push(`rule ${rule.id}: text is missing`)
    if (!Array.isArray(rule.source) || rule.source.length === 0) out.push(`rule ${rule.id}: needs at least one source`)
    if (rule.allowedAfter !== undefined) {
      const only = new Map(doc.steps.map((s) => [s.id, s.only]))
      const shared = (list: string[]) => list.filter((id) => only.get(id) === undefined).sort().join(', ')
      if (!Array.isArray(rule.allowedAfter) || rule.allowedAfter.length === 0) out.push(`rule ${rule.id}: allowedAfter must be a list of step ids`)
      else {
        for (const id of rule.allowedAfter) if (!steps.has(id)) out.push(`rule ${rule.id}: allowedAfter uses unknown step "${id}"`)
        // Otherwise a fix that forbids normal use could be hidden behind an easier example.
        if (Array.isArray(rule.allowed) && shared(rule.allowed) !== shared(rule.allowedAfter)) out.push(`rule ${rule.id}: allowedAfter must be the same use as allowed in another order; only steps marked "only" may differ`)
      }
    }
    for (const kind of ['allowed', 'forbidden'] as const) {
      const example = rule[kind]
      if (kind === 'forbidden' && rule.cannotBreak !== undefined) {
        if (typeof rule.cannotBreak !== 'string' || rule.cannotBreak.trim() === '') out.push(`rule ${rule.id}: cannotBreak needs a reason`)
        if (!Array.isArray(example) || example.length > 0) out.push(`rule ${rule.id}: with cannotBreak, forbidden must be an empty list`)
        continue
      }
      if (!Array.isArray(example) || example.length === 0) { out.push(`rule ${rule.id}: needs a ${kind} example, a list of step ids`); continue }
      for (const id of example) if (!steps.has(id)) out.push(`rule ${rule.id}: the ${kind} example uses unknown step "${id}"`)
    }
  }
  if (doc.rules.length > 0 && doc.rules.every((r) => r.cannotBreak !== undefined)) out.push('every rule has cannotBreak; at least one rule must be able to fail, otherwise the map checks nothing')
  if (doc.fields !== undefined) {
    if (typeof doc.fields !== 'object' || doc.fields === null || Array.isArray(doc.fields)) out.push('fields must be an object: { "<name>": { "label": "...", "values": { "<value>": "..." } } }')
    else for (const [name, f] of Object.entries(doc.fields)) {
      if (typeof f?.label !== 'string' || f.label.trim() === '') out.push(`fields: "${name}" needs a label`)
      const words = f?.values
      if (words !== undefined && (typeof words !== 'object' || words === null || Object.values(words).some((w) => typeof w !== 'string' || w.trim() === ''))) out.push(`fields: the values of "${name}" need words`)
    }
  }
  for (const bound of doc.bounds) if (!Number.isInteger(bound.value) || bound.value < 0 || bound.value > 250) out.push(`bound ${bound.id}: value must be a whole number from 0 to 250`)
  return out
}
