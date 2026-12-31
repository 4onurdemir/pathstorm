/**
 * Turns one exploration into a storm. The centre is the starting state, distance from it is the number of steps taken.
 * Dots and threads are sampled real states and their real parents. The cloud spreads the exact count of every ring
 * over the sampled dots of that ring, so the whole ring always adds up to the exact count.
 */
import type { Exploration, PathStep } from '../types.ts'

export const BINS = 1024
export const TWIST = 2.7
/** Radar scale, few to many. Magenta is deliberately not in it: that colour only ever means "breaks a rule". */
export const SCALE = ['#2b4a78', '#2c6294', '#2f7ea8', '#3c99a9', '#5eb29b', '#8fc78c', '#c4d885', '#f0e18c', '#fff4c9']
export const HOT = '#ff4d94'

export type Layout = {
  ex: Exploration
  maxDepth: number            // depth drawn at the rim; shared by before and after so sizes compare
  rows: number
  angle: Float32Array; depth: Float32Array; parent: Int32Array
  bad: Uint8Array             // breaks a rule
  leads: Uint8Array           // on the way to a state that breaks a rule for the first time
  density: Float32Array       // rows * BINS, states per degree
  log: Float32Array           // the same on the log scale that colour and height share
  peak: number
  cum: number[]               // states up to and including each depth
}

export const radius = (d: number, max: number) => Math.pow(Math.max(0, d) / max, 0.82)
export const swirl = (r: number) => TWIST * Math.sqrt(r)
export function place(a: number, d: number, max: number): [number, number] {
  const r = radius(d, max), t = a * Math.PI * 2 + swirl(r)
  return [r * Math.cos(t), r * Math.sin(t)]
}

export function layout(ex: Exploration, maxDepth: number): Layout {
  const nodes = ex.sample.nodes
  const n = nodes.length
  const index = new Map(nodes.map((x, i) => [x.id, i]))
  const parent = new Int32Array(n).fill(-1)
  const kids: number[][] = Array.from({ length: n }, () => [])
  nodes.forEach((x, i) => {
    const p = x.parent == null ? undefined : index.get(x.parent)
    if (p !== undefined && p !== i) { parent[i] = p; kids[p].push(i) }
  })
  const byDepth = nodes.map((_, i) => i).sort((a, b) => nodes[a].depth - nodes[b].depth)
  const size = new Float32Array(n).fill(1)
  for (let k = n - 1; k >= 0; k--) { const i = byDepth[k]; if (parent[i] >= 0) size[parent[i]] += size[i] }

  const from = new Float32Array(n), span = new Float32Array(n), angle = new Float32Array(n)
  const roots = byDepth.filter((i) => parent[i] < 0)
  const share = (list: number[], start: number, width: number) => {
    const weights = list.map((i) => Math.pow(size[i], 0.86))
    const total = weights.reduce((a, b) => a + b, 0) || 1
    let at = start
    list.forEach((i, k) => { from[i] = at; span[i] = (width * weights[k]) / total; angle[i] = at + span[i] / 2; at += span[i] })
  }
  share(roots, 0, 1)
  for (const i of byDepth) if (kids[i].length) share(kids[i], from[i], span[i])

  const bad = new Uint8Array(n), leads = new Uint8Array(n), depth = new Float32Array(n)
  nodes.forEach((x, i) => { bad[i] = x.bad.length ? 1 : 0; depth[i] = x.depth })
  for (let i = 0; i < n; i++) if (bad[i] && (parent[i] < 0 || !bad[parent[i]])) for (let j = i; j >= 0 && !leads[j]; j = parent[j]) leads[j] = 1

  const rows = maxDepth + 1
  const density = new Float32Array(rows * BINS)
  const at: number[][] = Array.from({ length: rows }, () => [])
  nodes.forEach((x, i) => at[x.depth]?.push(i))
  let peak = 1
  const cum: number[] = []
  let sum = 0
  for (const l of ex.layers) {
    sum += l.states; cum[l.depth] = sum
    if (l.depth >= rows) continue
    const row = density.subarray(l.depth * BINS, (l.depth + 1) * BINS)
    const here = at[l.depth]
    const perBin = l.states / 360
    if (!here.length) row.fill(perBin)
    else {
      const sigma = Math.min(BINS / 8, Math.max(4, (BINS / here.length) * 1.5))
      const reach = Math.ceil(sigma * 3)
      const kernel: number[] = []
      for (let k = -reach; k <= reach; k++) kernel.push(Math.exp(-(k * k) / (2 * sigma * sigma)))
      const norm = kernel.reduce((a, b) => a + b, 0)
      const each = ((l.states / here.length) * (BINS / 360)) / norm
      for (const i of here) {
        const c = Math.floor(angle[i] * BINS)
        for (let k = -reach; k <= reach; k++) row[(((c + k) % BINS) + BINS) % BINS] += each * kernel[k + reach]
      }
    }
    for (const v of row) if (v > peak) peak = v
  }
  return { ex, maxDepth, rows, angle, depth, parent, bad, leads, density, log: density.map((v) => Math.log10(1 + v)), peak, cum }
}

/** Exact running count at a fractional depth. Whole numbers of rings are exact, in between the ring is being filled. */
export function countAt(l: Layout, front: number): number {
  const last = l.cum.length - 1
  if (front >= last) return l.ex.states
  if (front < 0) return 0
  const d = Math.floor(front)
  const a = l.cum[d] ?? 0, b = l.cum[d + 1] ?? a
  return Math.round(a + (b - a) * (front - d))
}

/** Finds the drawn dots that belong to a path. Null when the path is not part of the sample. */
export function trace(l: Layout, path: PathStep[], ruleId?: string): number[] | null {
  const nodes = l.ex.sample.nodes
  const steps = path[0] && !path[0].step ? path.slice(1) : path
  if (!steps.length) return null
  const kids = new Map<number, number[]>()
  l.parent.forEach((p, i) => { if (p >= 0) kids.set(p, [...(kids.get(p) ?? []), i]) })
  const go = (i: number, k: number): number[] | null => {
    if (k === steps.length) return !ruleId || ruleId === 'stuck' || nodes[i].bad.includes(ruleId) ? [i] : null
    for (const c of kids.get(i) ?? []) if (nodes[c].step === steps[k].step) { const rest = go(c, k + 1); if (rest) return [i, ...rest] }
    return null
  }
  for (let i = 0; i < nodes.length && nodes[i].depth === 0; i++) { const hit = go(i, 0); if (hit) return hit }
  return null
}

export function chain(l: Layout, i: number): number[] {
  const out: number[] = []
  for (let j = i; j >= 0; j = l.parent[j]) out.unshift(j)
  return out
}

const near = (a: number, b: number) => b - a - Math.round(b - a)
export { near }

/** Height of the storm where it is fullest, in storm radii. Height and colour use the same scale: ten times more situations, one equal step up. */
export const RELIEF = 0.46
/** How full the storm is at an angle (0..1 around the ring) and a depth, from 0 to 1. Exact on a ring, in between it is interpolated. */
export function fullness(l: Layout, a: number, d: number, peak: number): number {
  const last = l.ex.depth
  if (d < 0 || d > last + 0.6) return 0
  const u = (a - Math.floor(a)) * BINS - 0.5, b0 = (Math.floor(u) + BINS) % BINS, b1 = (b0 + 1) % BINS, fu = u - Math.floor(u)
  const d0 = Math.min(last, Math.floor(d)), d1 = Math.min(last, d0 + 1), fd = d - d0
  const at = (row: number, bin: number) => l.log[row * BINS + bin]
  const v0 = at(d0, b0) * (1 - fu) + at(d0, b1) * fu, v1 = at(d1, b0) * (1 - fu) + at(d1, b1) * fu
  const f = Math.min(1, fd)
  return ((v0 * (1 - f) + v1 * f) / Math.log10(1 + peak)) * (1 - Math.min(1, Math.max(0, (d - last - 0.3) / 0.3)))
}
export function heightAt(l: Layout, x: number, y: number, peak: number): number {
  const r = Math.hypot(x, y); if (r > 1.05) return 0
  return RELIEF * fullness(l, (Math.atan2(y, x) - swirl(r)) / (Math.PI * 2), Math.pow(r, 1 / 0.82) * l.maxDepth, peak)
}
/** A sampled situation in space. `relief` is 0 on the plain canvas, which draws the storm flat. */
export function spot(l: Layout, i: number, peak: number, relief: number): [number, number, number] {
  const [x, y] = place(l.angle[i], l.depth[i], l.maxDepth)
  return [x, y, relief ? RELIEF * fullness(l, l.angle[i], l.depth[i], peak) : 0]
}

/** Points per step on the bug path. */
export const SEG = 16
/** One smooth line through the dots of a path (centripetal Catmull-Rom, which cannot loop or form a cusp). */
export function smoothLine(p: [number, number, number][]): Float32Array {
  const out: number[] = [...(p[0] ?? [])]
  for (let k = 0; k + 1 < p.length; k++) {
    const b = p[k], c = p[k + 1]
    const ends = (q: number[], r: number[]) => q.map((v, i) => 2 * v - r[i])
    const a = p[k - 1] ?? ends(b, c), d = p[k + 2] ?? ends(c, b)
    const gap = (q: number[], r: number[]) => Math.max(1e-4, Math.sqrt(Math.hypot(q[0] - r[0], q[1] - r[1], q[2] - r[2])))
    const t0 = 0, t1 = t0 + gap(a, b), t2 = t1 + gap(b, c), t3 = t2 + gap(c, d)
    for (let s = 1; s <= SEG; s++) {
      const t = t1 + ((t2 - t1) * s) / SEG
      for (let i = 0; i < 3; i++) {
        const m = (x: number, y: number, u: number, v: number) => (x * (v - t) + y * (t - u)) / (v - u)
        const A1 = m(a[i], b[i], t0, t1), A2 = m(b[i], c[i], t1, t2), A3 = m(c[i], d[i], t2, t3)
        out.push(m(m(A1, A2, t0, t2), m(A2, A3, t1, t3), t1, t2))
      }
    }
  }
  return new Float32Array(out)
}
