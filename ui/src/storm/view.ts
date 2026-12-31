/** Owns the canvas: moves the camera, plays the opening, and paints only while something is moving. */
import { countAt, type Layout, place, polyline } from './layout.ts'
import { base, type Cam, ease, matrix, mix, mixCam, project, type Rect } from './camera.ts'
import { GlPainter, type Painter, type Scene } from './gl.ts'
import { FlatPainter } from './flat.ts'

export type Side = 'before' | 'after'
export type Shown = Side | 'both'
export type Target = {
  shown: Shown
  path: { side: Side; idx: number[]; head: number; focus: boolean } | null
  focus: { side: Side; mask: Uint8Array } | null
}
export type Frame = {
  w: number; h: number
  act: 'grow' | 'dive' | 'steps' | 'pair' | null
  sides: { side: Side; rect: Rect; alpha: number; count: number; front: number }[]
  marks: [number, number][]      // screen places of the lit path's dots
  head: number
  strip: number | null           // top of the strip kept free for the step label on a narrow plate
}
type Live = { side: Side; layout: Layout; grey: boolean; cut: boolean; rect: Rect; cam: Cam; alpha: number; front: number; dots: number }

const HOME: Cam = { x: 0, y: 0, zoom: 1, pitch: 0.5, roll: 0 }
const NARROW = 760
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches

export class StormView {
  private painter: Painter
  private sides: Live[] = []
  private peak = 1
  private target: Target = { shown: 'before', path: null, focus: null }
  private path: { side: Side; key: string; points: Float32Array; idx: number[]; head: number } | null = null
  private raf = 0
  private last = 0
  private opening: { start: number; resolve: () => void; path: number[] | null } | null = null
  private size = { w: 0, h: 0 }
  private watch: ResizeObserver
  frames: number[] = []            // frame gaps in ms while the opening plays
  costs: number[] = []             // script time per frame in ms
  readonly kind: 'webgl' | 'canvas'

  constructor(canvas: HTMLCanvasElement, private host: HTMLElement, private onFrame: (f: Frame) => void) {
    let painter: Painter, kind: 'webgl' | 'canvas' = 'webgl'
    try {
      if (new URLSearchParams(location.search).has('nowebgl')) throw new Error('asked')
      painter = new GlPainter(canvas)
    } catch { painter = new FlatPainter(canvas); kind = 'canvas' }
    this.painter = painter; this.kind = kind
    this.watch = new ResizeObserver(() => { this.measure(); this.snapRects(); this.kick() })
    this.watch.observe(host)
    this.measure()
    canvas.addEventListener('webglcontextlost', (e) => e.preventDefault())
  }
  private measure() { this.size = { w: this.host.clientWidth, h: this.host.clientHeight } }

  setLayouts(list: { side: Side; layout: Layout; grey: boolean; cut: boolean }[]) {
    this.sides = list.map((x) => {
      const old = this.sides.find((s) => s.side === x.side)
      return { ...x, rect: this.rectFor(x.side), cam: old?.cam ?? { ...HOME }, alpha: old?.alpha ?? 1, front: x.layout.ex.depth + 1, dots: 1 }
    })
    this.peak = Math.max(1, ...list.map((x) => x.layout.peak))
    this.kick()
  }
  setTarget(t: Target) {
    this.target = t
    const p = t.path
    if (p) {
      const key = `${p.side}:${p.idx.join()}`, l = this.sides.find((s) => s.side === p.side)?.layout
      if (l && this.path?.key !== key) this.path = { side: p.side, key, idx: p.idx, points: polyline(l, p.idx), head: this.path || !p.focus ? p.head : 0 }
    } else if (!this.opening) this.path = null
    this.kick()
  }
  private rectFor(side: Side): Rect {
    const { w, h } = this.size, small = h < 420
    const legend = (this.host.querySelector<HTMLElement>('.legend')?.offsetHeight ?? (small ? 58 : 74)) + 4, line = small ? (this.target.shown === 'both' ? 46 : 24) : 34, top = small ? 40 : 52
    const body = { x: 0, y: top, w, h: h - top - legend - (this.target.path?.focus && w < NARROW ? this.stripHeight() : line) }
    if (this.target.shown !== 'both') return body
    if (w > h * 1.15 || small) return { ...body, x: side === 'before' ? 0 : w / 2, w: w / 2 }
    const each = (h - top - legend) / 2 - line - 6
    return { x: 0, y: side === 'before' ? top : top + each + line + 6, w, h: each }
  }
  /** Label height plus air. Sized for the longest label so the camera stays put between steps. */
  private stripHeight() { return this.size.h < 420 ? 74 : 178 }
  private strip(): number | null {
    const { w, h } = this.size
    if (w >= NARROW) return null
    if (this.opening) return h - 272
    if (!this.target.path?.focus) return null
    const r = this.rectFor(this.target.path.side)
    return r.y + r.h + 4
  }
  private snapRects() { if (!this.opening) for (const s of this.sides) s.rect = this.rectFor(s.side) }
  private camOn(points: Float32Array, rect: Rect): Cam {
    let x0 = 1, x1 = -1, y0 = 1, y1 = -1
    for (let i = 0; i < points.length; i += 2) { x0 = Math.min(x0, points[i]); x1 = Math.max(x1, points[i]); y0 = Math.min(y0, points[i + 1]); y1 = Math.max(y1, points[i + 1]) }
    const b = base(rect, 0.2)
    const zoom = Math.min(8, (rect.w * 0.32) / (Math.max(0.02, (x1 - x0) / 2) * b), (rect.h * 0.34) / (Math.max(0.02, (y1 - y0) / 2) * b))
    return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, zoom, pitch: 0.2, roll: 0 }
  }

  /** The opening: the storm grows, the camera drops to the shortest broken path, then the fixed map is explored beside it. */
  play(pathIdx: number[] | null): Promise<void> {
    this.frames = []; this.costs = []
    const first = this.sides[0]
    this.path = pathIdx && first ? { side: first.side, key: 'opening', idx: pathIdx, points: polyline(first.layout, pathIdx), head: 0 } : null
    return new Promise((resolve) => {
      this.opening?.resolve()
      this.opening = { start: 0, resolve, path: pathIdx }
      this.kick()
    })
  }
  stop() {
    const o = this.opening; if (!o) return
    this.opening = null
    for (const s of this.sides) s.front = s.layout.ex.depth + 1
    if (!this.target.path) this.path = null
    o.resolve(); this.kick()
  }
  private act: Frame['act'] = null
  private direct(t: number): boolean {
    const o = this.opening!, a = this.sides[0], b = this.sides[1]
    const { w, h } = this.size, full: Rect = w > h * 1.15 ? { x: w * 0.37, y: -h * 0.02, w: w * 0.72, h: h * 1.02 } : { x: 0, y: h * 0.06, w, h: h * 0.66 }
    const steps = o.path ? o.path.length - 1 : 0
    const grow = 3.8, dive = steps ? 0.9 : 0, walk = steps ? Math.min(3.2, Math.max(1.8, steps * 0.42)) : 0, pull = b ? 0.8 : 0, again = b ? 2 : 0, hold = b ? 0.5 : 0.7
    const D = a.layout.ex.depth
    const g = Math.min(1, t / grow)
    const far: Cam = { ...HOME, zoom: 1.02 }
    a.alpha = 1; a.dots = 1; a.rect = full
    a.front = Math.max(0, (g < 1 ? 1 - Math.pow(1 - g, 1.35) : 1) * (D + 1))
    a.cam = mixCam({ x: 0, y: 0, zoom: 4.6, pitch: 0.95, roll: -0.9 }, far, 1 - Math.pow(1 - g, 2.2))
    this.act = 'grow'
    if (b) b.alpha = 0
    // Narrow screens: headline above, label and count below, the path in between.
    const mid: Rect = w < NARROW ? { x: 0, y: 190, w, h: Math.max(140, h - 190 - 284) } : full
    const between = (p: Rect, q: Rect, k: number): Rect => ({ x: mix(p.x, q.x, k), y: mix(p.y, q.y, k), w: mix(p.w, q.w, k), h: mix(p.h, q.h, k) })
    let u = t - grow
    if (u > 0 && steps && this.path) {
      const close = this.camOn(this.path.points, mid)
      a.rect = between(full, mid, ease(u / dive))
      a.cam = mixCam(far, close, ease(u / dive)); this.act = u < dive ? 'dive' : 'steps'
      this.path.head = Math.max(0, Math.min(steps, ((u - dive) / walk) * (steps + 0.6)))
      u -= dive + walk
    }
    if (u > 0 && b) {
      this.act = 'pair'
      const wide = w > h * 1.15, k = ease(u / pull)
      const ra: Rect = wide ? { x: 0, y: h * 0.03, w: w / 2, h: h * 0.68 } : { x: 0, y: h * 0.02, w, h: h * 0.3 }
      a.rect = between(steps ? mid : full, ra, k)
      a.cam = steps && this.path ? mixCam(this.camOn(this.path.points, mid), far, k) : far
      b.rect = wide ? { x: w / 2, y: h * 0.03, w: w / 2, h: h * 0.68 } : { x: 0, y: h * 0.49, w, h: h * 0.3 }
      b.cam = far; b.alpha = k
      const v = Math.max(0, Math.min(1, (u - pull * 0.6) / again))
      b.front = (1 - Math.pow(1 - v, 1.35)) * (b.layout.ex.depth + 1)
      u -= pull + again
    }
    return u >= hold
  }

  private kick() { if (!this.raf) { this.last = 0; this.raf = requestAnimationFrame(this.tick) } }
  private tick = (now: number) => {
    this.raf = 0
    const dt = this.last ? Math.min(60, now - this.last) : 16
    if (this.opening && this.last) this.frames.push(now - this.last)
    this.last = now
    const t0 = performance.now()
    let moving = false
    if (this.opening && this.sides.length) {
      if (!this.opening.start) this.opening.start = now
      if (this.direct((now - this.opening.start) / 1000)) this.stop(); else moving = true
    } else { this.act = null; moving = this.settle(dt) }
    this.paint()
    this.costs.push(performance.now() - t0); if (this.costs.length > 2000) this.costs.shift()
    if (moving && !this.raf) this.raf = requestAnimationFrame(this.tick)
  }
  private settle(dt: number): boolean {
    const k = reduced() ? 1 : 1 - Math.exp(-dt / 130)
    let off = 0
    const to = (from: number, goal: number, scale = 1) => { const v = from + (goal - from) * k; if (Math.abs(goal - v) * scale < 0.002) return goal; off++; return v }
    const p = this.target.path
    if (this.path && p) this.path.head = to(this.path.head, p.head)
    for (const s of this.sides) {
      const on = this.target.shown === 'both' || this.target.shown === s.side || this.sides.length === 1
      s.alpha = to(s.alpha, on ? 1 : 0)
      const r = this.rectFor(s.side)
      s.rect = { x: to(s.rect.x, r.x, 0.01), y: to(s.rect.y, r.y, 0.01), w: to(s.rect.w, r.w, 0.01), h: to(s.rect.h, r.h, 0.01) }
      const c = p?.focus && this.path && p.side === s.side ? this.camOn(this.path.points, r) : HOME
      s.cam = { x: to(s.cam.x, c.x), y: to(s.cam.y, c.y), zoom: to(s.cam.zoom, c.zoom), pitch: to(s.cam.pitch, c.pitch), roll: to(s.cam.roll, c.roll) }
      s.front = s.layout.ex.depth + 1
    }
    return off > 0
  }
  private paint() {
    const { w, h } = this.size; if (!w || !h) return
    const f = this.target.focus
    const scenes: Scene[] = this.sides.map((s) => ({
      layout: s.layout, rect: s.rect, cam: s.cam, front: s.front, alpha: s.alpha, peak: this.peak, grey: s.grey, cut: s.cut, dots: s.dots,
      focus: !this.opening && f?.side === s.side ? f.mask : null,
      path: this.path?.side === s.side && this.path.head > 0 ? { points: this.path.points, head: this.path.head } : null,
    }))
    this.painter.draw(scenes, w, h, Math.min(2, devicePixelRatio || 1))
    let marks: [number, number][] = []
    const owner = this.sides.find((s) => s.side === this.path?.side)
    if (this.path && owner && owner.alpha > 0.5) {
      const m = matrix(owner.cam, owner.rect), l = owner.layout
      marks = this.path.idx.map((i) => project(m, ...place(l.angle[i], l.depth[i], l.maxDepth)))
    }
    this.onFrame({ w, h, act: this.act, marks, strip: this.strip(), head: this.path?.head ?? 0, sides: this.sides.map((s) => ({ side: s.side, rect: s.rect, alpha: s.alpha, front: s.front, count: countAt(s.layout, s.front - 1) })) })
  }
  /** The drawn dot under the pointer, if any. */
  pick(x: number, y: number): { side: Side; i: number; x: number; y: number } | null {
    if (this.opening) return null
    let best: { side: Side; i: number; x: number; y: number } | null = null, near = 12 * 12
    for (const s of this.sides) {
      if (s.alpha < 0.5) continue
      const m = matrix(s.cam, s.rect), l = s.layout
      for (let i = 0; i < l.angle.length; i++) {
        const [px, py] = project(m, ...place(l.angle[i], l.depth[i], l.maxDepth)), d = (px - x) ** 2 + (py - y) ** 2
        if (d < near) { near = d; best = { side: s.side, i, x: px, y: py } }
      }
    }
    return best
  }
  dispose() { cancelAnimationFrame(this.raf); this.watch.disconnect(); this.opening?.resolve(); this.painter.dispose() }
}
