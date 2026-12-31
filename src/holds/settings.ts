/** The settings file of `holds`: what the agent claims about a fix, and the orders its test can play. */
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

/** What can come at a bad moment. The tool counts which of these were tried; the agent cannot leave one out silently. */
export const KINDS = ['dies', 'twice', 'second-writer', 'expires', 'exhausted', 'late', 'leftover'] as const
export type OrderKind = (typeof KINDS)[number]

export type Place = { id: string; at: string; what: string }
export type Order = {
  id: string; kind: OrderKind
  /** The order in words, one event each. */
  steps: string[]
  /** Id of the write after which the first one stands still, is killed, loses its claim or waits for an answer. */
  at?: string
  /** second-writer: id of the path that comes in between. */
  writer?: string
  /** exhausted: how many tries the code allows. */
  attempts?: number
  /** With "mysql": the statement of process "a" at which the tool holds it. */
  hold?: { before: string } | { after: string }
}
export type HoldsSettings = {
  mustNotHappen: string
  /** Why one constraint or one statement does not settle it. */
  whyNotOneConstraint: string
  old: string; new: string
  command: string
  carry: string[]
  /** Names of the tables, models or files the rule is about; the tool looks for writers with them. */
  data: string[]
  writes: Place[]; writers: Place[]
  notWriters: Record<string, string>
  breaking: Order; neighbours: Order[]
  notPossible: Record<string, string>; notTried: Record<string, string>
  repeats: number; timeoutSeconds: number
  mysql?: { schema?: string }
}

export const HOLDS_HELP = {
  mustNotHappen: 'One order is charged twice.',
  whyNotOneConstraint: 'The charge is made at the payment service; a unique key in our database cannot stop the call.',
  old: 'HEAD~1', new: '.', command: 'node tests/holds/charge.mjs', carry: ['tests/holds', 'node_modules'],
  data: ['charges', 'Charge'],
  writes: [{ id: 'claim', at: 'src/pay.ts:31', what: 'marks the order as being paid' }, { id: 'charged', at: 'src/pay.ts:40', what: 'the payment service took the money' }],
  writers: [{ id: 'checkout', at: 'src/pay.ts:22', what: 'the pay button' }, { id: 'retry-job', at: 'src/jobs/retry.ts:14', what: 'pays failed orders again every minute' }],
  notWriters: { 'src/reports/': 'only reads' },
  breaking: { id: 'two-clicks', kind: 'second-writer', at: 'claim', writer: 'checkout', steps: ['a claims the order', 'b pays the same order', 'a goes on'] },
  neighbours: [
    { id: 'dies-after-charge', kind: 'dies', at: 'charged', steps: ['a takes the money and dies', 'the job runs again'] },
    { id: 'job-meets-click', kind: 'second-writer', at: 'claim', writer: 'retry-job', steps: ['a claims the order', 'the retry job picks it up', 'a goes on'] },
  ],
  notPossible: { expires: 'the claim has no time limit (src/pay.ts:31)' },
  notTried: { leftover: 'no copy of old records here' },
}

export class BadSettings extends Error {}
const TOP = new Set(['mustNotHappen', 'whyNotOneConstraint', 'old', 'new', 'command', 'carry', 'data', 'writes', 'writers', 'notWriters', 'breaking', 'neighbours', 'notPossible', 'notTried', 'repeats', 'timeoutSeconds', 'mysql'])
const ORDER = new Set(['id', 'kind', 'steps', 'at', 'writer', 'attempts', 'hold'])
const ID = /^[A-Za-z0-9][\w.-]*$/
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Everything the agent has to speak about: a kind, or a kind at one place. */
export function wanted(s: Pick<HoldsSettings, 'writes' | 'writers'>): string[] {
  return KINDS.flatMap((k) => (k === 'dies' ? s.writes.map((w) => `dies:${w.id}`) : k === 'second-writer' ? s.writers.map((w) => `second-writer:${w.id}`) : [k]))
}
export const covers = (o: Order) => (o.kind === 'dies' ? `dies:${o.at}` : o.kind === 'second-writer' ? `second-writer:${o.writer}` : o.kind)

/** Names all mistakes at once. */
export function readSettings(file: string): HoldsSettings {
  if (!existsSync(file)) throw new BadSettings(`${file} does not exist`)
  let v: unknown
  try { v = JSON.parse(readFileSync(file, 'utf8')) } catch (e) { throw new BadSettings(`${file} is not valid JSON: ${(e as Error).message}`) }
  if (!isRecord(v)) throw new BadSettings(`${file}: an object is needed`)
  const bad: string[] = [], s = v
  const text = (at: Record<string, unknown>, key: string, where = '') => { const x = at[key]; if (typeof x !== 'string' || !x.trim()) { bad.push(`${where}${key}: a text is needed`); return '' } return x.trim() }
  const list = (key: string, need: boolean) => { const x = s[key] ?? []; if (!Array.isArray(x) || (need && !x.length)) { bad.push(`${key}: a list${need ? ' with at least one entry' : ''} is needed`); return [] } return x as unknown[] }
  const reasons = (key: string) => {
    const x = s[key] ?? {}
    if (!isRecord(x)) { bad.push(`${key}: an object of names and reasons is needed`); return {} }
    for (const [k, why] of Object.entries(x)) if (typeof why !== 'string' || why.trim().length < 8) bad.push(`${key}.${k}: a reason is needed`)
    return x as Record<string, string>
  }
  for (const k of Object.keys(s)) if (!TOP.has(k)) bad.push(`${k}: unknown`)
  const places = (key: string) => {
    const all = list(key, true).map((p, i): Place => {
      if (!isRecord(p)) { bad.push(`${key}[${i}]: an object is needed`); return { id: '', at: '', what: '' } }
      const where = `${key}[${i}].`, one = { id: text(p, 'id', where), at: text(p, 'at', where), what: text(p, 'what', where) }
      if (one.id && !ID.test(one.id)) bad.push(`${where}id: letters, digits, _ . and - only`)
      if (one.at && !/^.+:\d+$/.test(one.at)) bad.push(`${where}at: write file:line`)
      return one
    })
    for (const [i, p] of all.entries()) if (all.findIndex((x) => x.id === p.id) !== i) bad.push(`${key}: "${p.id}" is there twice`)
    return all
  }
  const strings = (key: string, need: boolean) => list(key, need).map((x, i) => { if (typeof x !== 'string' || !x.trim()) bad.push(`${key}[${i}]: a text is needed`); return String(x) })
  const writes = places('writes'), writers = places('writers')
  const order = (o: unknown, where: string): Order => {
    if (!isRecord(o)) { bad.push(`${where}: an object is needed`); return { id: '', kind: 'twice', steps: [] } }
    for (const k of Object.keys(o)) if (!ORDER.has(k)) bad.push(`${where}.${k}: unknown`)
    const id = text(o, 'id', `${where}.`), kind = o.kind as OrderKind
    if (id && !ID.test(id)) bad.push(`${where}.id: letters, digits, _ . and - only`)
    if (!KINDS.includes(kind)) bad.push(`${where}.kind: one of ${KINDS.join(', ')}`)
    if (!Array.isArray(o.steps) || !o.steps.length || o.steps.some((x) => typeof x !== 'string' || !x.trim())) bad.push(`${where}.steps: the events in words are needed`)
    if (['dies', 'second-writer', 'expires', 'late'].includes(kind) && !writes.some((w) => w.id === o.at)) bad.push(`${where}.at: the id of one of "writes" is needed`)
    if (kind === 'second-writer' && !writers.some((w) => w.id === o.writer)) bad.push(`${where}.writer: the id of one of "writers" is needed`)
    if (kind === 'exhausted' && !(Number.isInteger(o.attempts) && Number(o.attempts) > 0)) bad.push(`${where}.attempts: how many tries does the code allow?`)
    if (o.hold !== undefined) {
      const h = o.hold, how = isRecord(h) ? Object.keys(h) : []
      if (!isRecord(h) || how.length !== 1 || !['before', 'after'].includes(how[0]!) || typeof h[how[0]!] !== 'string') bad.push(`${where}.hold: {"before": "<regex>"} or {"after": "<regex>"}`)
      else try { new RegExp(String(h[how[0]!])) } catch { bad.push(`${where}.hold: not a regular expression`) }
      if (s.mysql === undefined) bad.push(`${where}.hold: needs "mysql"`)
      if (!o.at) bad.push(`${where}.hold: needs "at"`)
    }
    return o as unknown as Order
  }
  const breaking = order(s.breaking, 'breaking'), neighbours = list('neighbours', false).map((o, i) => order(o, `neighbours[${i}]`)), ids = [breaking, ...neighbours].map((o) => o.id)
  for (const [i, id] of ids.entries()) if (ids.indexOf(id) !== i) bad.push(`the order "${id}" is there twice`)
  const notPossible = reasons('notPossible'), notTried = reasons('notTried'), all = wanted({ writes, writers })
  for (const [name, r] of [['notPossible', notPossible], ['notTried', notTried]] as const) for (const k of Object.keys(r)) if (!all.includes(k)) bad.push(`${name}.${k}: unknown; possible: ${all.join(', ')}`)
  const number = (key: string, or: number, least: number) => { const x = s[key] ?? or; if (!(Number.isInteger(x) && Number(x) >= least)) bad.push(`${key}: a whole number of at least ${least} is needed`); return Number(x) }
  if (s.mysql !== undefined && (!isRecord(s.mysql) || Object.keys(s.mysql).some((k) => k !== 'schema') || (s.mysql.schema !== undefined && typeof s.mysql.schema !== 'string'))) bad.push('mysql: {} or {"schema": "<file.sql>"}')
  const settings: HoldsSettings = {
    mustNotHappen: text(s, 'mustNotHappen'), whyNotOneConstraint: text(s, 'whyNotOneConstraint'), old: text(s, 'old'), new: text(s, 'new'), command: text(s, 'command'),
    carry: strings('carry', false), data: strings('data', true), writes, writers, notWriters: reasons('notWriters'), breaking, neighbours, notPossible, notTried,
    repeats: number('repeats', 3, 2), timeoutSeconds: number('timeoutSeconds', 60, 1), ...(s.mysql ? { mysql: s.mysql as { schema?: string } } : {}),
  }
  if (bad.length) throw new BadSettings(`${file}:\n${bad.map((b) => `- ${b}`).join('\n')}`)
  return settings
}

/** A line that is not there means the agent did not look at the code it speaks of. */
export function badPlaces(s: HoldsSettings, code: string): string[] {
  return [...s.writes, ...s.writers].flatMap((p) => {
    const [, file, line] = /^(.+):(\d+)$/.exec(p.at)!, path = resolve(code, file!)
    if (relative(code, path).startsWith('..')) return [`${p.at} is outside the code`]
    if (!existsSync(path) || !statSync(path).isFile()) return [`${p.at}: there is no such file in the new code`]
    const text = readFileSync(path, 'utf8').split('\n')[Number(line) - 1]
    if (!text?.trim()) return [`${p.at}: that line is empty or missing in the new code`]
    // The repaired file inside the old code would test the fix against itself.
    const with_ = s.carry.find((c) => { const r = relative(join(code, c), path); return r === '' || !r.startsWith('..') })
    return with_ ? [`"carry" would put ${file} into the old code (${with_}); carry only the test and installed packages`] : []
  })
}
