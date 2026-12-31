/**
 * A tiny, honest breadth-first explorer for one model: uploads that can be cancelled, cleaned up and retried.
 * It exists only to feed the interface with real numbers. Every count in the fixtures comes from this search.
 */
import type { Exploration, PathStep, SampleNode, Verdict } from '../src/types.ts'

export type Options = {
  uploads: number; chunks: number; restarts: number
  conditional: boolean      // finish only when the row is still active
  discard: boolean          // the loser removes its own file
  maxStates?: number; controlWorks?: boolean; sampleCap?: number; seed?: number
}
export type Words = {
  steps: Record<string, string>; vars: { row: string; server: string; file: string; chunks: string; restarts: string }
  row: string[]; server: string[]; file: string[]; upload: (n: number) => string
}
export const STEP_IDS = ['start', 'chunk', 'check', 'stop', 'save', 'complete', 'discard', 'cancel', 'cleanup', 'restart'] as const
export const STEP_ACTOR: Record<string, string> = {
  start: 'user', cancel: 'user', chunk: 'server', check: 'server', stop: 'server', save: 'server',
  complete: 'server', discard: 'server', cleanup: 'job', restart: 'server',
}
export const RULE_IDS = ['cancel-wins', 'no-leftover', 'complete-has-file', 'not-cancelled-kept'] as const

type Local = { row: number; w: number; c: number; file: number; clean: number; uc: number }
const SIZE = 4 * 5 * 4 * 2 * 2 * 2
const pack = (s: Local) => ((((s.row * 5 + s.w) * 4 + s.c) * 2 + s.file) * 2 + s.clean) * 2 + s.uc
const unpack = (n: number): Local => {
  const uc = n % 2; n = n >> 1; const clean = n % 2; n = n >> 1; const file = n % 2; n = n >> 1
  const c = n % 4; n = (n - c) / 4; const w = n % 5
  return { row: (n - w) / 5, w, c, file, clean, uc }
}

function moves(n: number, o: Options): { step: number; to: number; restart: boolean }[] {
  const s = unpack(n)
  const out: { step: number; to: number; restart: boolean }[] = []
  const add = (id: (typeof STEP_IDS)[number], patch: Partial<Local>) =>
    out.push({ step: STEP_IDS.indexOf(id), to: pack({ ...s, ...patch }), restart: id === 'restart' })
  if (s.row === 0) add('start', { row: 1, w: 1 })
  if (s.w === 1 && s.c < o.chunks) add('chunk', { c: s.c + 1 })
  if (s.w === 1 && s.c === o.chunks) {
    if (s.row === 1) add('check', { w: 2 })
    else add('stop', { w: 4, file: o.discard ? 0 : s.file })
  }
  if (s.w === 2) add('save', { w: 3, file: 1 })
  if (s.w === 3) {
    if (!o.conditional || s.row === 1) add('complete', { row: 3, w: 4 })
    else add('discard', { w: 4, file: o.discard ? 0 : s.file })
  }
  if (s.row === 1) add('cancel', { row: 2, uc: 1 })
  if (s.row === 2 && !s.clean) add('cleanup', { file: 0, clean: 1 })
  if (s.w === 2 || s.w === 3) add('restart', { w: 1 })
  return out
}

function broken(n: number): number {
  const s = unpack(n)
  let mask = 0
  if (s.uc && s.row === 3) mask |= 1
  if (s.clean && s.uc && s.file && s.w === 4) mask |= 2
  if (s.row === 3 && !s.file) mask |= 4
  if (s.row === 3 && !s.file && !s.uc) mask |= 8
  return mask
}

export type Progress = { states: number; edges: number; depth: number; elapsedMs: number; layers?: { depth: number; states: number; bad: number }[] }
export type Explored = Exploration & { progress: Progress[]; found: { ruleId: string; length: number; atStates: number }[] }

export function explore(o: Options, words: Words, variant: 'before' | 'after'): Explored {
  const t0 = performance.now()
  const table = Array.from({ length: SIZE }, (_, n) => moves(n, o))
  const bad = Array.from({ length: SIZE }, (_, n) => broken(n))
  const pow = Array.from({ length: o.uploads + 1 }, (_, i) => SIZE ** i)
  const top = pow[o.uploads]
  const cap = o.maxStates ?? Infinity

  const keys: number[] = [0]; const parent: number[] = [-1]; const via: number[] = [-1]; const who: number[] = [-1]; const depthOf: number[] = [0]
  const seen = new Map<number, number>([[0, 0]])
  const changed = new Array(STEP_IDS.length).fill(0)
  const layers = [{ depth: 0, states: 1, bad: 0 }]
  const badMask: number[] = [0]
  const first: number[] = RULE_IDS.map(() => -1)
  let edges = 0, stuck = 0, restartWanted = 0, whenCancel = false, whenDone = false, cut = false
  const progress: Progress[] = []
  const found: Explored['found'] = []

  for (let i = 0; i < keys.length && !cut; i++) {
    const key = keys[i]
    let rest = key
    const used = Math.floor(rest / top); rest -= used * top
    let outgoing = 0, live = false
    for (let u = 0; u < o.uploads; u++) {
      const local = rest % SIZE; rest = (rest - local) / SIZE
      const s = unpack(local)
      if (s.w !== 4) live = true
      for (const m of table[local]) {
        if (m.restart && used >= o.restarts) { restartWanted++; continue }
        outgoing++; edges++
        const next = key + (m.to - local) * pow[u] + (m.restart ? top : 0)
        if (next !== key) changed[m.step]++
        if (seen.has(next)) continue
        if (keys.length >= cap) { cut = true; break }
        const id = keys.length
        seen.set(next, id); keys.push(next); parent.push(i); via.push(m.step); who.push(u)
        const d = depthOf[i] + 1
        depthOf.push(d)
        let mask = 0, r = next % top
        for (let v = 0; v < o.uploads; v++) {
          const l = r % SIZE; r = (r - l) / SIZE; mask |= bad[l]
          const ls = unpack(l); if (ls.uc) whenCancel = true; if (ls.row === 3) whenDone = true
        }
        badMask.push(mask)
        layers[d] ??= { depth: d, states: 0, bad: 0 }
        layers[d].states++; if (mask) layers[d].bad++
        for (let k = 0; k < RULE_IDS.length; k++) if (mask & (1 << k) && first[k] < 0) {
          first[k] = id; found.push({ ruleId: RULE_IDS[k], length: d, atStates: id + 1 })
        }
        if (id % 4096 === 0) progress.push({ states: id + 1, edges, depth: d, elapsedMs: Math.round(performance.now() - t0), layers: layers.slice(0, -1).map((l) => ({ ...l })) })
      }
      if (cut) break
    }
    if (!outgoing && live) stuck++
  }
  const depth = layers.length - 1
  const elapsedMs = Math.max(1, Math.round(performance.now() - t0))
  progress.push({ states: keys.length, edges, depth, elapsedMs, layers: layers.map((l) => ({ ...l })) })

  const describe = (key: number): Record<string, string | number | boolean> => {
    const out: Record<string, string | number | boolean> = {}
    let rest = key % top
    for (let u = 0; u < o.uploads; u++) {
      const s = unpack(rest % SIZE); rest = Math.floor(rest / SIZE)
      const p = o.uploads > 1 ? `${words.upload(u + 1)}, ` : ''
      out[p + words.vars.row] = words.row[s.row]
      out[p + words.vars.server] = words.server[s.w]
      out[p + words.vars.chunks] = s.c
      out[p + words.vars.file] = words.file[s.file]
    }
    out[words.vars.restarts] = Math.floor(key / top)
    return out
  }
  const pathTo = (id: number): PathStep[] => {
    const ids: number[] = []
    for (let i = id; i > 0; i = parent[i]) ids.unshift(i)
    return ids.map((i) => {
      const state = describe(keys[i]), before = describe(keys[parent[i]])
      const step = STEP_IDS[via[i]]
      return {
        step, actor: STEP_ACTOR[step], state, changed: Object.keys(state).filter((k) => state[k] !== before[k]),
        label: o.uploads > 1 ? `${words.steps[step]} (${words.upload(who[i] + 1).toLowerCase()})` : words.steps[step],
      }
    })
  }

  // Sample: real states picked at random, each with its whole real parent chain, plus the shortest path to every broken rule.
  const want = new Set<number>()
  const keep = (id: number) => { for (let i = id; i >= 0 && !want.has(i); i = parent[i]) want.add(i) }
  first.forEach((id) => id >= 0 && keep(id))
  let seed = o.seed ?? 7
  const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647)
  const target = Math.min(o.sampleCap ?? 3600, keys.length)
  for (let tries = 0; want.size < target && tries < target * 60; tries++) keep(Math.floor(rnd() * keys.length))
  const nodes: SampleNode[] = [...want].sort((a, b) => a - b).map((i) => ({
    id: i, depth: depthOf[i], parent: i ? parent[i] : null, step: i ? STEP_IDS[via[i]] : null,
    bad: RULE_IDS.filter((_, k) => badMask[i] & (1 << k)),
  }))

  const control = o.controlWorks ?? true
  const anyBad = first.some((f) => f >= 0)
  const verdict: Verdict = !control ? 'BROKEN_MAP' : anyBad ? 'POSSIBLE_BUG' : cut ? 'PARTIAL' : 'NO_BUG_PATH'
  const whens = [whenCancel, whenCancel, whenDone, whenDone]
  return {
    variant, verdict, states: keys.length, edges, depth, elapsedMs, layers, sample: { nodes, total: keys.length },
    rules: RULE_IDS.map((id, k) => ({
      id, outcome: first[k] >= 0 ? 'broken' : cut || !whens[k] || !control ? 'untested' : 'held', whenSeen: whens[k],
      ...(first[k] >= 0 ? { path: pathTo(first[k]) } : {}),
    })),
    steps: STEP_IDS.map((id, k) => ({ id, changedState: changed[k] })),
    boundsHit: [
      ...(restartWanted ? [{ id: 'restarts', times: restartWanted }] : []),
      ...(cut ? [{ id: 'max-states', times: 1 }] : []),
    ],
    stuck: { count: stuck }, controlRuleCaught: control, progress, found,
  }
}
