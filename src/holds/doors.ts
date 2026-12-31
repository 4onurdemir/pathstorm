/** The result as doors: one for each order that was tried, was not tried, or was said to be impossible. For the page; without Node. */
import { covers, type Order, type OrderKind, type Place } from './kinds.ts'
import type { HoldsRecord } from './store.ts'
import type { Side } from './run.ts'

export type DoorState = 'held' | 'broken' | 'stuck' | 'stuck-before' | 'not-counted' | 'not-tried' | 'ruled-out'
export type Door = {
  id: string; state: DoorState; kind: OrderKind
  /** The order from the bug report. */
  reported?: boolean
  /** Broken or stuck: was the old code like that too? */
  since?: 'before' | 'fix' | 'unknown'
  order?: Order; at?: Place; writer?: Place; old?: Side; new?: Side
  reason?: string; doubt?: string
  /** Not tried only at these writes. */
  points?: Place[]
}
const BAD: DoorState[] = ['broken', 'stuck']
const RANK: DoorState[] = ['broken', 'stuck', 'stuck-before', 'held']

export function doorsOf({ settings: s, result: r }: Pick<HoldsRecord, 'settings' | 'result'>): Door[] {
  const write = (id?: string) => s.writes.find((w) => w.id === id), writer = (id?: string) => s.writers.find((w) => w.id === id)
  const played = [{ order: r.breaking.order, new: r.breaking.new, old: r.breaking.old as Side | undefined }, ...r.neighbours].filter((t) => t.new.kind !== 'not-run')
  const tried = played.map((t, i): Door => {
    const k = t.new.kind, state: DoorState = k === 'holds' ? 'held' : k === 'broken' || k === 'stuck' || k === 'stuck-before' ? k : 'not-counted'
    const old = t.old?.kind, since = !BAD.includes(state) ? undefined : old === 'broken' || old === k ? 'before' : old === 'holds' ? 'fix' : 'unknown'
    return { id: t.order.id, state, kind: t.order.kind, order: t.order, new: t.new, ...(t.old ? { old: t.old } : {}), ...(t.order === r.breaking.order ? { reported: true } : {}), ...(since ? { since } : {}), ...(write(t.order.at) ? { at: write(t.order.at)! } : {}), ...(writer(t.order.writer) ? { writer: writer(t.order.writer)! } : {}) }
  })
  const named = (what: string) => { const [kind, id] = what.split(':') as [OrderKind, string?]; return { kind, ...(kind === 'dies' && write(id) ? { at: write(id)! } : {}), ...(kind === 'second-writer' && writer(id) ? { writer: writer(id)! } : {}) } }
  const counted = new Set(tried.filter((d) => d.state === 'not-counted').map((d) => covers(d.order!)))
  const gaps = r.gaps.filter((g) => !counted.has(g.what)).map((g): Door => ({ id: `gap-${g.what}${g.points ? '-points' : ''}`, state: 'not-tried', ...named(g.what), ...(g.reason ? { reason: g.reason } : {}), ...(g.points ? { points: g.points.flatMap((p) => write(p) ?? []) } : {}) }))
  const out = Object.entries(s.notPossible).map(([what, reason]): Door => ({ id: `out-${what}`, state: 'ruled-out', ...named(what), reason, ...(r.doubts[what] ? { doubt: r.doubts[what] } : {}) }))
  const good = tried.filter((d) => d.state !== 'not-counted').sort((a, b) => Number(b.reported ?? false) - Number(a.reported ?? false) || RANK.indexOf(a.state) - RANK.indexOf(b.state))
  return [...good, ...tried.filter((d) => d.state === 'not-counted'), ...gaps, ...out]
}

export type Event = { verb: string; name: string; rest: string }
export const eventOf = (line: string): Event => { const [verb = '', name = '', ...rest] = line.split(/\s+/); return { verb, name, rest: rest.join(' ') } }
const key = (line: string) => { const e = eventOf(line); return e.verb === 'rule' || e.verb === 'work' || e.verb === 'left' ? e.verb : `${e.verb} ${e.name}` }

/** The same events side by side: what only one of the two did stands alone in its row. */
export function pairUp(a: string[], b: string[]): [string | null, string | null][] {
  const n = a.length, m = b.length, longest = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) longest[i]![j] = key(a[i]!) === key(b[j]!) ? longest[i + 1]![j + 1]! + 1 : Math.max(longest[i + 1]![j]!, longest[i]![j + 1]!)
  const rows: [string | null, string | null][] = []
  let i = 0, j = 0
  while (i < n || j < m) {
    if (i < n && j < m && key(a[i]!) === key(b[j]!)) rows.push([a[i++]!, b[j++]!])
    else if (j >= m || (i < n && longest[i + 1]![j]! >= longest[i]![j + 1]!)) rows.push([a[i++]!, null])
    else rows.push([null, b[j++]!])
  }
  return rows
}
