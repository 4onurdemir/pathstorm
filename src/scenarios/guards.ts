/**
 * "What if this protection were missing?" For one safeguard or assumption switched off: the shortest way to
 * every rule that breaks only because of it, and one more way per set of faults (a death, a late arrival, a
 * repeat) that breaks the rule differently. Pure, like select.ts.
 *
 * The engine explored both maps already. They are walked here side by side, because a test runs on a system
 * that has the protection: a step the full map refuses leaves that system as it was. If the full map breaks
 * the same rule with these steps, or with some of them, the way says nothing about the protection.
 */
import type { MapDoc } from '../contract.ts'
import type { ReadMap } from '../bind/transitions.ts'
import { roomKeeper, tidy, TooLarge } from '../room.ts'
import { graphOf, type Graph } from './select.ts'

/** The map without one protection; without `map`, why it could not be read. */
export type Variant = { id: string; map: ReadMap } | { id: string; reason: string }
export type GuardWay = {
  guards: string[]
  /** `today`: what the map with every protection does with the step. `idle`: it takes the step and nothing changes. */
  steps: { step: string; today: 'accepted' | 'refused' | 'idle' }[]
  breaks: string[]; unclear: boolean; covers: string[]
}
export type GuardWays = { /** The shortest way for every guard, then the others. */ ways: GuardWay[]; targets: string[]; /** Without it no other rule breaks. */ harmless: string[]; unexamined: { id: string; reason: string }[] }

type Today = GuardWay['steps'][number]['today']
type Node = { off: string; on: string; used: number; before: Node | null; step: string; today: Today; unclear: boolean }
type Pair = Pick<Node, 'off' | 'on'>
/** Faults that a way may need together. A rule that needs more still gets its shortest way. */
const TOGETHER = 2
/** How many ways with needless faults are passed over before a set of faults is given up. */
const PATIENCE = 200

export function guardWays(full: ReadMap, doc: MapDoc, variants: Variant[]): GuardWays {
  const on = graphOf(full), faults = doc.steps.filter((s) => s.kind === 'fault').map((s) => s.id)
  const out: GuardWays = { ways: [], targets: [], harmless: [], unexamined: [] }, byText = new Map<string, GuardWay>(), first: GuardWay[] = [], more: GuardWay[] = []
  for (const v of variants) {
    if (!('map' in v)) { out.unexamined.push(v); continue }
    let own: ReturnType<typeof waysOf>
    // One protection that needs too much memory does not take the others with it.
    tidy()
    try { own = waysOf(on, graphOf(v.map), faults) } catch (e) { if (!(e instanceof TooLarge)) throw e; out.unexamined.push({ id: v.id, reason: e.message }); continue }
    const rules = new Set(own.flatMap((w) => w.breaks))
    if (own.length === 0) out.harmless.push(v.id)
    out.targets.push(...[...rules].map((r) => targetOf(v.id, r)))
    own.sort((a, b) => a.steps.length - b.steps.length)
    own.forEach((w, i) => {
      const covers = w.breaks.map((r) => targetOf(v.id, r)), key = w.steps.map((s) => s.step).join('>'), same = byText.get(key)
      // One test can check two protections: the number we send and the operator that knows it.
      if (same && same.breaks.join() === w.breaks.join()) { same.guards.push(v.id); same.covers.push(...covers); return }
      const way = { ...w, guards: [v.id], covers }
      if (!same) byText.set(key, way)
      ;(i === 0 ? first : more).push(way)
    })
  }
  out.ways = [...first, ...more.sort((a, b) => a.steps.length - b.steps.length)]
  return out
}
const targetOf = (guard: string, rule: string) => `~${guard}#${rule}`

function waysOf(on: Graph, off: Graph, faults: string[]): Omit<GuardWay, 'guards' | 'covers'>[] {
  const look = roomKeeper('comparing the map with and without it'), possible = new Set([...off.edges.values()].flatMap((list) => list.map((e) => e.step)))
  // Keys of states are long; two short numbers name a pair.
  const numberOff = numbered(off), numberOn = numbered(on), isFault = new Set(faults)
  const usable = faults.filter((f) => possible.has(f)), start: Pair = { off: off.start, on: on.start }
  /** One step in both maps, or null where the full map ran out of room and cannot say what happens. */
  const move = (at: Pair, step: string): { on: string; today: Today; unclear: boolean } | null => {
    const e = on.edges.get(at.on)!.find((x) => x.step === step)
    if (!e && on.refuses(at.on, step)) return { on: at.on, today: 'refused', unclear: false }
    return e ? { on: e.to, today: e.to === at.on ? 'idle' : 'accepted', unclear: e.unclear } : null
  }
  /** Rules broken without the protection and kept with it. */
  const broken = (at: Pair) => { const kept = on.breaks(at.on); return off.breaks(at.off).filter((r) => !kept.includes(r)) }

  const nameOf = (used: number, at: Pair) => (numberOff.get(at.off)! * numberOn.size + numberOn.get(at.on)!) * (1 << TOGETHER) + used
  /** All pairs of states, nearest first, with every fault outside `set` left out. Calls `hit` where a rule starts to be broken; `true` ends the walk. */
  const walk = (set: string[] | null, hit: (rule: string, end: Node) => boolean) => {
    tidy(400e6)
    const allowed = new Set(set ?? usable), all = set ? (1 << set.length) - 1 : 0, root: Node = { ...start, used: 0, before: null, step: '', today: 'accepted', unclear: false }
    const seen = new Set([nameOf(root.used, root)]), queue = [root]
    for (const at of queue) for (const edge of off.edges.get(at.off)!) {
      if (isFault.has(edge.step) && !allowed.has(edge.step)) continue
      const there = move(at, edge.step)
      // Where the full map breaks a rule too, the way belongs to the bugs of today.
      if (!there || on.breaks(there.on).length) continue
      const bit = set ? set.indexOf(edge.step) : -1, used = bit < 0 ? at.used : at.used | (1 << bit), key = nameOf(used, { off: edge.to, on: there.on })
      const node: Node = { off: edge.to, on: there.on, used, before: at, step: edge.step, today: there.today, unclear: at.unclear || edge.unclear || there.unclear }
      if (used === all) { const old = broken(at); for (const rule of broken(node)) if (!old.includes(rule) && hit(rule, node)) return }
      if (!seen.has(key)) { look(); seen.add(key); queue.push(node) }
    }
  }
  const pathOf = (end: Node) => { const out: Node[] = []; for (let n: Node = end; n.before; n = n.before) out.unshift(n); return out }

  /** Does the rule break as well if this fault, and any other steps, are left out of the way? Then the fault is only padding. */
  const padded = (path: Node[], rule: string, fault: string) => {
    let states = new Map<string, Pair>([['', start]])
    for (const { step } of path) {
      if (step === fault) continue
      const next = new Map(states)
      for (const at of states.values()) for (const e of off.edges.get(at.off)!) {
        if (e.step !== step) continue
        const there = move(at, step)
        if (!there) continue
        const to = { off: e.to, on: there.on }
        if (broken(to).includes(rule)) return true
        next.set(`${to.off} ${to.on}`, to)
      }
      states = next
    }
    return false
  }

  /** Can the full map break the rule with some of these steps, in this order? */
  const brokenToday = (path: Node[], rule: string) => {
    const states = new Set([on.start])
    for (const { step } of path) for (const at of [...states]) for (const e of on.edges.get(at)!) { if (e.step !== step) continue; if (on.breaks(e.to).includes(rule)) return true; states.add(e.to) }
    return false
  }

  type Found = { rule: string; path: Node[]; faults: string[] }
  const found: Found[] = [], have = new Set<string>()
  const keep = (rule: string, path: Node[]) => { have.add(rule); found.push({ rule, path, faults: usable.filter((f) => path.some((n) => n.step === f)) }) }
  // The plain shortest way first, whatever it needs.
  walk(null, (rule, end) => {
    if (have.has(rule)) return false
    const path = pathOf(end)
    if (!brokenToday(path, rule)) keep(rule, path)
    return false
  })
  if (have.size > 0) for (const set of subsets(usable, TOGETHER)) {
    const done = new Set<string>(), tried = new Map<string, number>()
    walk(set, (rule, end) => {
      const n = tried.get(rule) ?? 0
      if (done.has(rule) || n >= PATIENCE || !have.has(rule)) return false
      tried.set(rule, n + 1)
      const path = pathOf(end)
      if (brokenToday(path, rule) || set.some((f) => padded(path, rule, f))) return false
      done.add(rule)
      // The shortest way of all may have this very set of faults.
      if (!found.some((f) => f.rule === rule && f.faults.join() === set.join())) keep(rule, path)
      return done.size === have.size
    })
  }
  // More faults, more steps and the same end: a detour to a way that is there already.
  const end = (f: Found) => f.path.slice(-2).map((n) => n.step).join('>')
  const detour = (f: Found) => found.some((g) => g.rule === f.rule && g.faults.length < f.faults.length && g.faults.every((x) => f.faults.includes(x)) && g.path.length < f.path.length && end(g) === end(f))
  const byText = new Map<string, Omit<GuardWay, 'guards' | 'covers'>>()
  for (const { path } of found.filter((f) => !detour(f))) {
    byText.set(path.map((n) => n.step).join('>'), { steps: path.map((n) => ({ step: n.step, today: n.today })), breaks: [...new Set(path.flatMap(broken))], unclear: path.at(-1)!.unclear })
  }
  return [...byText.values()]
}

const numbered = (g: Graph) => new Map([...g.edges.keys()].map((key, i) => [key, i]))

/** The empty set first, then every single one, then larger ones. */
function subsets(of: string[], size: number): string[][] {
  let last: string[][] = [[]]
  const out: string[][] = [[]]
  for (let n = 1; n <= size; n++) { last = last.flatMap((s) => of.slice(s.length ? of.indexOf(s.at(-1)!) + 1 : 0).map((x) => [...s, x])); out.push(...last) }
  return out
}
