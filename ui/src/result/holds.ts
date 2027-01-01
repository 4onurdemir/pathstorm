/** The result of `holds` as doors: one for each order that was played, was not, or is said to be impossible, and the table of who comes right after which write. */
import type { OrderKind, Place } from '../../../src/holds/kinds.ts'
import { KINDS } from '../../../src/holds/kinds.ts'
import type { Side } from '../../../src/holds/run.ts'
import type { Look, OrderDoor } from '../order.tsx'
import { list, num, obj, str, strings } from './data.ts'

/** Somebody who loses what it wrote, and the author of the test calls it right. */
export type Loss = { who: string; why: string; at: { door: string; what: string }[] }
export type Door = OrderDoor & { /** "editor-save@charged", or a kind. */ what: string; /** Why it is right that the work of the one in between is gone. */ mayLose?: string }
/** `doors`: every order that was played for it, the worst first. */
export type Cell = { who: string; at: string; state: Look; doors: Door[] }
export type Table = { columns: Place[]; rows: Place[]; cells: Cell[]; tried: number; of: number }
export type Holds = {
  verdict: 'held' | 'not-held' | 'unknown'; never: string; again: string
  settings: { old: string; new: string; writes: Place[]; writers: Place[] }
  doors: Door[]; first?: Door; table: Table | null
  /** Losses that were seen and are called right; for results that bring them only as sentences, those. */
  losses: Loss[]; lossTexts: string[]
  /** Did the old code break and the new one stand in the reported order? */
  closed: boolean
}
/** The worst first. */
const RANK: Look[] = ['broken', 'lost', 'stuck', 'asks', 'stuck-before', 'held', 'not-counted', 'not-tried', 'ruled-out']
export const isBad = (d: { state: Look }) => d.state === 'broken' || d.state === 'lost' || d.state === 'stuck'
const byRank = (a: Door, b: Door) => RANK.indexOf(a.state) - RANK.indexOf(b.state)

const placesOf = (v: unknown): Place[] => list(v).map((x) => { const p = obj(x); return { id: str(p.id), at: str(p.at), what: str(p.what) || str(p.id) } }).filter((p) => p.id)
function sideOf(v: unknown): Side | undefined {
  const s = obj(v), calm = obj(s.calm)
  if (!str(s.kind)) return undefined
  return {
    kind: str(s.kind) as Side['kind'], runs: num(s.runs), brokenSeen: s.brokenSeen === true, lines: strings(s.lines), output: str(s.output),
    ...(Array.isArray(s.why) ? { why: strings(s.why) as Side['why'] } : {}), ...(s.counts ? { counts: obj(s.counts) as Side['counts'] } : {}), ...(str(calm.kind) ? { calm: { kind: str(calm.kind) as Side['kind'] } } : {}),
  }
}
/** "dies:charged" of 0.4.0 and "dies@charged" are the same, and "second-writer:cancel" names only the one who comes. */
function named(what: string, writes: Place[], writers: Place[]): { kind: OrderKind; at?: Place; writer?: Place } {
  const place = (all: Place[], id: string) => all.find((p) => p.id === id) ?? { id, at: '', what: id }
  const cut = what.indexOf('@')
  if (cut >= 0) { const who = what.slice(0, cut), at = place(writes, what.slice(cut + 1)); return who === 'dies' ? { kind: 'dies', at } : { kind: 'second-writer', at, writer: place(writers, who) } }
  const [kind = '', id] = what.split(':')
  return { kind: kind as OrderKind, ...(kind === 'dies' && id ? { at: place(writes, id) } : {}), ...(kind === 'second-writer' && id ? { writer: place(writers, id) } : {}) }
}

export function holdsOf(data: unknown): Holds {
  const whole = obj(data), record = Object.keys(obj(whole.settings)).length > 0, r = record ? obj(whole.result) : whole, s = record ? obj(whole.settings) : whole
  const writes = placesOf(s.writes), writers = placesOf(s.writers), doubts = obj(r.doubts)

  const played = (tried: unknown, reported: boolean): Door[] => {
    const t = obj(tried), o = obj(t.order), side = sideOf(t.new), old = sideOf(t.old)
    if (!side || side.kind === 'not-run') return []
    const kind = str(o.kind) as OrderKind, at = str(o.at), writer = str(o.writer), k = side.kind as string
    const what = kind === 'dies' ? `dies@${at}` : kind === 'second-writer' ? `${writer}@${at}` : kind, gone = str(obj(t.new).theirs).startsWith('lost')
    const mayLose = typeof o.mayLose === 'string' ? o.mayLose : ''
    const state: Look = k === 'holds' ? (gone && mayLose ? 'asks' : 'held') : k === 'broken' || k === 'lost' || k === 'stuck' || k === 'stuck-before' ? k : 'not-counted'
    const was = old?.kind as string | undefined, since = !isBad({ state }) ? undefined : was === 'broken' || was === 'lost' || was === k ? 'before' : was === 'holds' ? 'fix' : 'unknown'
    return [{
      id: str(o.id) || what, what, state, ...named(what, writes, writers), kind, new: side, order: { id: str(o.id), kind, steps: strings(o.steps), ...(at ? { at } : {}), ...(writer ? { writer } : {}) },
      ...(old ? { old } : {}), ...(reported ? { reported } : {}), ...(since ? { since } : {}), ...(state === 'asks' ? { mayLose } : {}),
    }]
  }
  const tried = [...played(r.breaking, true), ...list(r.neighbours).flatMap((t) => played(t, false))]
  const uncounted = new Set(tried.filter((d) => d.state === 'not-counted').map((d) => d.what))
  const spoken = (what: string) => what.includes('@') || what.startsWith('dies:') || what.startsWith('second-writer:') || (KINDS as readonly string[]).includes(what)
  const gaps = list(r.gaps).map(obj).filter((g) => spoken(str(g.what)) && !uncounted.has(str(g.what))).map((g): Door => {
    const what = str(g.what), points = strings(g.points)
    return { id: `gap-${what}${points.length ? '-points' : ''}`, what, state: 'not-tried', ...named(what, writes, writers), ...(str(g.reason) ? { reason: str(g.reason) } : {}), ...(points.length ? { points: points.map((p) => writes.find((w) => w.id === p) ?? { id: p, at: '', what: p }) } : {}) }
  })
  const why = (v: unknown) => str(v) || str(obj(v).en)
  const out = Object.entries(obj(s.notPossible)).filter(([what]) => spoken(what)).map(([what, reason]): Door => ({ id: `out-${what}`, what, state: 'ruled-out', ...named(what, writes, writers), reason: why(reason), ...(str(doubts[what]) ? { doubt: str(doubts[what]) } : {}) }))
  const doors = [...tried, ...gaps, ...out]

  const table = tableOf(r, doors, writes, writers)
  const seen = new Set(doors), all = [...doors, ...(table?.cells.flatMap((c) => c.doors).filter((d) => !seen.has(d)) ?? [])]
  const losses: Loss[] = []
  for (const d of all) if (d.state === 'asks') {
    const who = d.writer?.what ?? d.id, at = { door: d.id, what: d.at?.what ?? '' }, known = losses.find((l) => l.who === who && l.why === d.mayLose)
    if (known) known.at.push(at); else losses.push({ who, why: d.mayLose!, at: [at] })
  }
  const short = str(obj(obj(r.shortest).order).id), breaking = obj(r.breaking), verdict = str(r.verdict)
  return {
    verdict: verdict === 'held' || verdict === 'not-held' ? verdict : 'unknown', never: str(s.mustNotHappen), again: str(whole.again),
    settings: { old: str(s.old), new: str(s.new), writes, writers }, doors: all, table, losses, lossTexts: losses.length ? [] : strings(r.letGo),
    // What went wrong, else what somebody has to decide.
    first: all.find((d) => d.order && d.id === short) ?? all.find((d) => d.state === 'asks') ?? all.find((d) => d.reported) ?? all[0],
    closed: ['broken', 'lost'].includes(str(obj(breaking.old).kind)) && str(obj(breaking.new).kind) === 'holds',
  }
}

/** Results of older versions have no table. */
function tableOf(r: Record<string, unknown>, doors: Door[], writes: Place[], writers: Place[]): Table | null {
  const e = obj(r.encounters), found = list(e.table).map(obj).filter((c) => str(c.who) && str(c.at))
  if (!found.length) return null
  const once = (ids: string[], all: Place[]) => [...new Set(ids)].map((id) => all.find((p) => p.id === id) ?? { id, at: '', what: id })
  const cells = found.map((c): Cell => {
    const who = str(c.who), at = str(c.at), what = `${who}@${at}`, here = doors.filter((d) => d.what === what).sort(byRank)
    if (here.length) return { who, at, state: here[0]!.state, doors: here }
    const state: Look = c.state === 'not-possible' ? 'ruled-out' : 'not-tried'
    return { who, at, state, doors: [{ id: what, what, state, ...named(what, writes, writers), ...(str(c.why) ? { reason: str(c.why) } : {}) }] }
  })
  return { columns: once(cells.map((c) => c.at), writes), rows: once(cells.map((c) => c.who), writers), cells, tried: num(e.tried), of: num(e.of) }
}

/** The doors that stand alone: the reported order with the worst of the others, and everything that has no place in the table. */
export function groups(h: Holds, most = h.table ? 1 : 3): { top: Door[]; hidden: number; others: Door[] } {
  const bad = h.doors.filter((d) => isBad(d) && !d.reported).sort(byRank), reported = h.doors.filter((d) => d.reported)
  const top = [...reported, ...bad.slice(0, most)], inTable = new Set(h.table?.cells.flatMap((c) => c.doors))
  return { top, hidden: Math.max(0, bad.length - most), others: h.doors.filter((d) => !top.includes(d) && !inTable.has(d)).sort(byRank) }
}
