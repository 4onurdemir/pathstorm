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
  return { ex, maxDepth, rows, angle, depth, parent, bad, leads, density, peak, cum }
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
/** Points along the drawn threads between consecutive dots, SEG per step. */
export const SEG = 14
export function polyline(l: Layout, idx: number[]): Float32Array {
  const pts: number[] = []
  for (let k = 0; k < idx.length; k++) {
    if (!k) { pts.push(...place(l.angle[idx[0]], l.depth[idx[0]], l.maxDepth)); continue }
    const p = idx[k - 1], c = idx[k], da = near(l.angle[p], l.angle[c])
    for (let s = 1; s <= SEG; s++) pts.push(...place(l.angle[p] + (da * s) / SEG, l.depth[p] + ((l.depth[c] - l.depth[p]) * s) / SEG, l.maxDepth))
  }
  return new Float32Array(pts)
}
export { near }
