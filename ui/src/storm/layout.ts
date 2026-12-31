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

/** Dots named by the data itself: the start, then one after each step. Null when one of them is not drawn. */
export function named(l: Layout, ids: number[] | undefined, steps: number): number[] | null {
  if (ids?.length !== steps + 1) return null
  const at = new Map(l.ex.sample.nodes.map((x, i) => [x.id, i])), out = ids.map((id) => at.get(id) ?? -1)
  return out.includes(-1) ? null : out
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
export const SEG = 24
/**
 * One flowing line through the dots of a path; every dot stays exactly where it is.
 * At each dot the line runs along the middle between the way in and the way out, seen as directions only. So even where
 * the path turns back on itself, or a short step meets a long one, it swings round instead of making a corner.
 */
export function smoothLine(p: [number, number, number][]): Float32Array {
  const n = p.length, out: number[] = [...(p[0] ?? [])]
  const len = p.slice(1).map((q, k) => Math.max(1e-4, Math.hypot(q[0] - p[k][0], q[1] - p[k][1], q[2] - p[k][2])))
  const dir = len.map((l, k) => p[k].map((v, i) => (p[k + 1][i] - v) / l))
  const unit = (v: number[]) => { const l = Math.hypot(...v); return l > 1e-3 ? v.map((x) => x / l) : null }
  const mean = p.map((_, k) => (k === 0 || k === n - 1 ? null : unit(dir[k - 1].map((v, i) => v + dir[k][i])) ?? unit([-dir[k][1], dir[k][0], 0]) ?? [1, 0, 0]))
  // The ends continue the bend of their neighbour.
  const ends = (d: number[], m: number[] | null) => { if (!m) return d; const c = d[0] * m[0] + d[1] * m[1] + d[2] * m[2]; return unit(d.map((v, i) => 2 * c * v - m[i])) ?? d }
  if (n > 1) { mean[0] = ends(dir[0], mean[1]); mean[n - 1] = ends(dir[n - 2], mean[n - 2]) }
  for (let k = 0; k + 1 < n; k++) {
    // A short step next to a long one gets a wider swing, or the turn would look like a corner from afar.
    const pull = (other: number | undefined) => Math.min(2.4 * len[k], 1.15 * Math.sqrt(len[k] * Math.max(len[k], other ?? len[k])))
    const a = p[k], b = p[k + 1], ma = mean[k]!, mb = mean[k + 1]!, pa = pull(len[k - 1]), pb = pull(len[k + 1])
    for (let s = 1; s <= SEG; s++) {
      const t = s / SEG, t2 = t * t, t3 = t2 * t, h = [2 * t3 - 3 * t2 + 1, t3 - 2 * t2 + t, 3 * t2 - 2 * t3, t3 - t2]
      for (let i = 0; i < 3; i++) out.push(s === SEG ? b[i] : h[0] * a[i] + h[1] * ma[i] * pa + h[2] * b[i] + h[3] * mb[i] * pb)
    }
  }
  return new Float32Array(out)
}
