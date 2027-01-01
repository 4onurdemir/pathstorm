/** Owns the canvas: camera, opening, the person's own turning and zooming. Paints only while something moves. */
import { countAt, heightAt, type Layout, RELIEF, smoothLine, spot } from './layout.ts'
import { axes, type Cam, ease, HOME, type Mat, matrix, mix, mixCam, NEAR, project, ray, type Rect, scale, type Vec } from './camera.ts'
import { GlPainter, type Painter, type Scene } from './gl.ts'
import { FlatPainter } from './flat.ts'

export type Side = 'before' | 'after'
export type Shown = Side | 'both'
export type Target = {
  shown: Shown
  path: { side: Side; idx: number[]; head: number; focus: boolean; /** Told from the end: lit from `head` on. */ back?: boolean } | null
  focus: { side: Side; mask: Uint8Array } | null
}
export type Act = 'grow' | 'dive' | 'steps' | 'pair' | null
export type Frame = {
  w: number; h: number
  act: Act
  free: boolean                  // the person has turned the view
  sides: { side: Side; rect: Rect; alpha: number; count: number; front: number }[]
  marks: [number, number, number][]      // screen places of the lit path's dots and 1 when in front of the eye, 0 when behind it
  line: [number, number][]       // screen points along the lit path, so that a label can keep off it
  head: number
  strip: number | null           // top of the strip kept free for the step label on a narrow plate
}
type Live = { side: Side; layout: Layout; grey: boolean; cut: boolean; rect: Rect; cam: Cam; alpha: number; front: number; spots: Vec[] }
type Path = { side: Side; key: string; points: Float32Array; seen: Float32Array; idx: number[]; head: number; back: boolean; focus: boolean; fade: number; yaw: number }

const NARROW = 760
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
const close = (a: Cam, b: Cam) => (Object.keys(a) as (keyof Cam)[]).every((k) => Math.abs(a[k] - b[k]) < 0.0008)

export class StormView {
  private painter: Painter
  private sides: Live[] = []
  private peak = 1
  private target: Target = { shown: 'before', path: null, focus: null }
  private path: Path | null = null
  private raf = 0
  private last = 0
  private opening: { start: number; resolve: () => void; path: number[] | null } | null = null
  private size = { w: 0, h: 0 }
  private watch: ResizeObserver
  // The person's own view. While `free` is set the camera belongs to them.
  private free = false
  private own: Cam = { ...HOME }
  private spin = { yaw: 0, tilt: 0 }
  private held = false
  private soft = false              // a slow, self chosen move is under way (following a step)
  frames: number[] = []            // frame gaps in ms while something moves
  costs: number[] = []             // script time per frame in ms
  readonly kind: 'webgl' | 'canvas'
  private host: HTMLElement
  private onFrame: (f: Frame) => void

  constructor(canvas: HTMLCanvasElement, host: HTMLElement, onFrame: (f: Frame) => void) {
    this.host = host; this.onFrame = onFrame
    let painter: Painter, kind: 'webgl' | 'canvas' = 'webgl'
    try {
      if (new URLSearchParams(location.search).has('nowebgl')) throw new Error('asked')
      painter = new GlPainter(canvas)
    } catch { painter = new FlatPainter(canvas); kind = 'canvas' }
    this.painter = painter; this.kind = kind
    this.watch = new ResizeObserver(() => { this.measure(); this.snapRects(); this.kick() })
    this.watch.observe(host)
    this.measure()
    // The graphics card can take everything back, for example after sleep. What was uploaded is gone then and is built again.
    canvas.addEventListener('webglcontextlost', (e) => e.preventDefault())
    canvas.addEventListener('webglcontextrestored', () => { if (kind === 'webgl') { this.painter = new GlPainter(canvas); this.kick() } })
  }
  private measure() { this.size = { w: this.host.clientWidth, h: this.host.clientHeight } }

  setLayouts(list: { side: Side; layout: Layout; grey: boolean; cut: boolean }[]) {
    this.peak = Math.max(1, ...list.map((x) => x.layout.peak))
    this.sides = list.map((x) => {
      const old = this.sides.find((s) => s.side === x.side), n = x.layout.angle.length
      return { ...x, rect: this.rectFor(x.side), cam: old?.cam ?? { ...HOME }, alpha: old?.alpha ?? 1, front: x.layout.ex.depth + 1, spots: Array.from({ length: n }, (_, i) => spot(x.layout, i, this.peak, this.painter.relief)) }
    })
    this.kick()
  }
  setTarget(t: Target) {
    const before = this.target.path
    this.target = t
    // Their heights decide how much room the storm has, and they change when a font arrives or a text wraps.
    this.host.querySelectorAll('.legend, .saying, .caption').forEach((el) => this.watch.observe(el))
    const p = t.path
    if (p) {
      const key = `${p.side}:${p.back ? 'back:' : ''}${p.idx.join()}`
      if (this.path?.key !== key) {
        // Another path is another thing to look at, so the camera may choose again. A dot under the pointer is not.
        if (p.focus) this.free = false
        this.path = this.makePath(p.side, key, p.idx, p.focus, p.back ? p.idx.length - 1 : this.path || !p.focus ? p.head : 0, p.back)
      } else if (this.path) this.path.focus = p.focus
      if (p.focus && this.free && before?.focus && before.head !== p.head) this.followStep(p.head)
    } else if (!this.opening) { if (this.path?.focus) this.free = false; this.path = null }
    this.kick()
  }
  private makePath(side: Side, key: string, idx: number[], focus: boolean, head: number, back = false): Path | null {
    const s = this.sides.find((x) => x.side === side); if (!s) return null
    const points = smoothLine(idx.map((i) => s.spots[i])), path: Path = { side, key, idx, points, seen: new Float32Array(points.length / 3).fill(1), head, back, focus, fade: 1, yaw: HOME.yaw }
    // Look from the side on which most of the path is in plain view.
    let best = -Infinity
    for (let k = 0; k < 12; k++) {
      const yaw = HOME.yaw + ((k % 2 ? -1 : 1) * Math.ceil(k / 2) * Math.PI) / 6, cam = this.camOn(points, { x: 0, y: 0, w: 600, h: 600 }, yaw), eye = matrix(cam, { x: 0, y: 0, w: 600, h: 600 }).eye
      let score = -0.03 * k
      for (let i = 0; i < points.length; i += 24) score += (this.visible(s, [points[i], points[i + 1], points[i + 2]], eye) / points.length) * 24
      if (score > best) { best = score; path.yaw = yaw }
    }
    return path
  }

  /* ---- places on screen ---- */
  private wide() { const { w, h } = this.size; return w > h * 1.15 || h < 420 }
  private rectFor(side: Side): Rect {
    const { w, h } = this.size, small = h < 420
    const legend = (this.host.querySelector<HTMLElement>('.legend')?.offsetHeight ?? (small ? 58 : 74)) + 4, line = 8 + Math.max(small ? 20 : 26, ...[...this.host.querySelectorAll<HTMLElement>('.caption')].map((c) => c.offsetHeight)), top = Math.max(small ? 40 : 52, (this.host.querySelector<HTMLElement>('.saying')?.offsetHeight ?? 0) + 18)
    const body = { x: 0, y: top, w, h: Math.max(80, h - top - legend - (this.target.path?.focus && w < NARROW ? this.stripHeight() : line)) }
    if (this.target.shown !== 'both' || this.sides.length < 2) return body
    if (this.wide()) return { ...body, x: side === 'before' ? 0 : w / 2, w: w / 2 }
    const each = (h - top - legend) / 2 - line - 6
    return { x: 0, y: side === 'before' ? top : top + each + line + 6, w, h: each }
  }
  /** Two storms share the plate: each keeps to its half, however close one zooms. */
  private clipFor(side: Side): Rect | null {
    if (this.opening || this.target.shown !== 'both' || this.sides.length < 2) return null
    const { w, h } = this.size
    if (this.wide()) return { x: side === 'before' ? 0 : w / 2, y: 0, w: w / 2, h }
    const cut = this.rectFor('after').y - 4
    return side === 'before' ? { x: 0, y: 0, w, h: cut } : { x: 0, y: cut, w, h: h - cut }
  }
  /** Room for the step label. Sized for the longest label so the camera stays put between steps. */
  private stripHeight() {
    // A plate that shares its height with something else says itself how much it can spare.
    const own = parseFloat(getComputedStyle(this.host).getPropertyValue('--strip'))
    return own || (matchMedia('(max-width: 900px)').matches ? 80 : 196)
  }
  private strip(): number | null {
    const { w, h } = this.size
    if (w >= NARROW) return null
    if (this.opening) return h - 272
    if (!this.target.path?.focus) return null
    const r = this.rectFor(this.target.path.side)
    return r.y + r.h + 4
  }
  private snapRects() { if (!this.opening) for (const s of this.sides) s.rect = this.rectFor(s.side) }

  /** A camera that holds the whole path. */
  private camOn(points: Float32Array, rect: Rect, yaw: number, tilt = 0.98): Cam {
    const lo = [9, 9, 9], hi = [-9, -9, -9]
    for (let i = 0; i < points.length; i++) { lo[i % 3] = Math.min(lo[i % 3], points[i]); hi[i % 3] = Math.max(hi[i % 3], points[i]) }
    let cam: Cam = { x: (lo[0] + hi[0]) / 2, y: (lo[1] + hi[1]) / 2, z: (lo[2] + hi[2]) / 2, dist: 1.4, yaw, tilt }
    for (let n = 0; n < 4; n++) {
      const m = matrix(cam, rect), cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2
      let over = 0.01
      for (let i = 0; i < points.length; i += 6) { const [x, y] = project(m, [points[i], points[i + 1], points[i + 2]]); over = Math.max(over, Math.abs(x - cx) / (rect.w * 0.33), Math.abs(y - cy) / (rect.h * 0.35)) }
      cam = { ...cam, dist: clamp(cam.dist * over, 0.35, 3.2) }
    }
    return cam
  }
  private spotAt(p: Path, head: number): Vec {
    const n = p.points.length / 3 - 1, i = clamp(Math.round((head * n) / Math.max(1, p.idx.length - 1)), 0, n) * 3
    return [p.points[i], p.points[i + 1], p.points[i + 2]]
  }
  /** Whole path in view, leaning towards the step being played. */
  private auto(s: Live, rect: Rect, head: number): Cam {
    const p = this.path
    if (!p?.focus || p.side !== s.side) return HOME
    const c = this.camOn(p.points, rect, p.yaw), at = this.spotAt(p, head), k = 0.3
    return { ...c, x: mix(c.x, at[0], k), y: mix(c.y, at[1], k), z: mix(c.z, at[2], k), dist: c.dist * 1.08 }
  }
  /** 1 when nothing of the storm stands between the point and the eye, less when it shines through. */
  private visible(s: Live, p: Vec, eye: Vec): number {
    if (!this.painter.relief) return 1
    const d = [eye[0] - p[0], eye[1] - p[1], eye[2] - p[2]], len = Math.hypot(d[0], d[1], d[2])
    let sign = 0
    for (let t = 0.025; t < len; t *= 1.22) {
      const x = p[0] + (d[0] / len) * t, y = p[1] + (d[1] / len) * t, z = p[2] + (d[2] / len) * t
      if (z > RELIEF || z < 0 || x * x + y * y > 1.05) break
      const now = Math.sign(z - heightAt(s.layout, x, y, this.peak))
      if (!sign) sign = now; else if (now && now !== sign) return 0
    }
    return 1
  }

  /* ---- the person's hands ---- */
  private take() {
    this.soft = false
    if (this.free) return
    const lead = this.sides.find((s) => this.target.shown === 'both' || s.side === this.target.shown) ?? this.sides[0]
    if (lead) this.own = { ...lead.cam }
    this.free = true
  }
  grab() { if (this.opening) return; this.take(); this.held = true; this.spin = { yaw: 0, tilt: 0 } }
  /** `speed` in pixels per second at the moment of letting go. */
  release(vx = 0, vy = 0) {
    this.held = false
    if (!reduced() && Math.hypot(vx, vy) > 60) this.spin = { yaw: clamp(vx * 0.0055, -5, 5), tilt: clamp(vy * 0.0055, -5, 5) }
    this.kick()
  }
  turn(dx: number, dy: number) {
    if (this.opening) return
    this.take()
    this.own = { ...this.own, yaw: this.own.yaw + dx * 0.0072, tilt: clamp(this.own.tilt + dy * 0.0072, -Math.PI / 2, Math.PI / 2) }
    this.kick()
  }
  move(dx: number, dy: number, x = this.size.w / 2, y = this.size.h / 2) {
    if (this.opening || !this.sides.length) return
    this.take()
    const { right, up } = axes(this.own), k = 1 / scale(this.own, this.under(x, y).rect)
    this.own = this.inside({ ...this.own, x: this.own.x - (right[0] * dx - up[0] * dy) * k, y: this.own.y - (right[1] * dx - up[1] * dy) * k, z: this.own.z - (right[2] * dx - up[2] * dy) * k })
    this.kick()
  }
  /** factor > 1 comes nearer. What lies under the pointer stays under it. */
  zoom(factor: number, x = this.size.w / 2, y = this.size.h / 2) {
    if (this.opening || !this.sides.length) return
    this.take()
    const s = this.under(x, y), dist = clamp(this.own.dist / factor, 0.14, 7), k = dist / this.own.dist, p = this.hit(s, this.own, x, y)
    this.own = this.inside({ ...this.own, dist, x: p[0] + (this.own.x - p[0]) * k, y: p[1] + (this.own.y - p[1]) * k, z: p[2] + (this.own.z - p[2]) * k })
    this.kick()
  }
  reset() { this.free = false; this.held = false; this.spin = { yaw: 0, tilt: 0 }; this.soft = true; this.kick() }
  private inside = (c: Cam): Cam => ({ ...c, x: clamp(c.x, -1.3, 1.3), y: clamp(c.y, -1.3, 1.3), z: clamp(c.z, -0.6, 1) })
  private under(x: number, y: number): Live {
    const on = this.sides.filter((s) => s.alpha > 0.5)
    return on.find((s) => { const r = this.clipFor(s.side); return r && x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h }) ?? on[0] ?? this.sides[0]
  }
  /** Where the line of sight through a pixel meets the storm, or the ground, or failing both the depth looked at. */
  private hit(s: Live, cam: Cam, px: number, py: number): Vec {
    const m = matrix(cam, s.rect), d = ray(cam, s.rect, px, py), at = (t: number): Vec => [m.eye[0] + d[0] * t, m.eye[1] + d[1] * t, m.eye[2] + d[2] * t]
    const over = (p: Vec) => p[2] - (this.painter.relief ? heightAt(s.layout, p[0], p[1], this.peak) : 0)
    let a = 0.02, sign = Math.sign(over(at(a)))
    for (let t = 0.05; t < cam.dist + 2.4; t += 0.03) {
      const p = at(t)
      if (Math.sign(over(p)) !== sign && Math.hypot(p[0], p[1]) < 1.05) {
        let b = t
        for (let n = 0; n < 10; n++) { const c = (a + b) / 2; if (Math.sign(over(at(c))) === sign) a = c; else b = c }
        return at(b)
      }
      a = t
    }
    const { back } = axes(cam), along = -(d[0] * back[0] + d[1] * back[1] + d[2] * back[2])
    return at(cam.dist / Math.max(0.2, along))
  }
  /** After the person took over, a step only moves the view when it would be out of sight. */
  private followStep(head: number) {
    const s = this.sides.find((x) => x.side === this.path?.side); if (!s || !this.path) return
    const at = this.spotAt(this.path, head), [x, y, w] = project(matrix(this.own, s.rect), at), r = s.rect, mx = r.w * 0.06, my = r.h * 0.06
    if (w > NEAR * 3 && x > r.x + mx && x < r.x + r.w - mx && y > r.y + my && y < r.y + r.h - my) return
    this.own = { ...this.own, x: at[0], y: at[1], z: at[2] }
    this.spin = { yaw: 0, tilt: 0 }; this.soft = true
  }

  /* ---- the opening ---- */
  /** The storm grows out of its starting point while the camera circles it, comes down to the shortest broken path, and ends beside the fixed one. */
  play(pathIdx: number[] | null): Promise<void> {
    this.frames = []; this.costs = []
    this.free = false; this.spin = { yaw: 0, tilt: 0 }
    const first = this.sides[0]
    this.path = pathIdx && first ? this.makePath(first.side, 'opening', pathIdx, true, 0) : null
    return new Promise((resolve) => {
      this.opening?.resolve()
      this.opening = { start: 0, resolve, path: pathIdx }
      this.kick()
    })
  }
  stop() {
    const o = this.opening; if (!o) return
    this.opening = null; this.soft = true
    for (const s of this.sides) s.front = s.layout.ex.depth + 1
    this.path = null
    o.resolve(); this.setTarget(this.target)
  }
  private act: Act = null
  private direct(t: number): boolean {
    const o = this.opening!, a = this.sides[0], b = this.sides[1], { w, h } = this.size
    const full: Rect = w > h * 1.15 ? { x: w * 0.34, y: h * 0.02, w: w * 0.68, h: h * 0.98 } : { x: 0, y: h * 0.06, w, h: h * 0.62 }
    const steps = o.path && this.path ? o.path.length - 1 : 0
    const grow = 4.2, dive = steps ? 1.1 : 0, walk = steps ? clamp(steps * 0.42, 1.8, 3.2) : 0, pull = b ? 0.9 : 0, again = b ? 2 : 0, hold = b ? 1.5 : 0.8
    const D = a.layout.ex.depth, g = clamp(t / grow, 0, 1)
    // Starts low above the ground beside the first situation and circles outwards as the storm rises.
    const eye: Cam = { x: 0, y: 0, z: 0.03, dist: 0.5, yaw: HOME.yaw - 2.7, tilt: 0.3 }, far: Cam = { ...HOME, dist: 2.75, tilt: 0.6 }
    const out = 1 - Math.pow(1 - g, 1.9)
    a.alpha = 1; a.rect = full
    a.front = Math.max(0, (g < 1 ? 1 - Math.pow(1 - g, 1.35) : 1) * (D + 1))
    a.cam = { ...mixCam(eye, far, out), yaw: mix(eye.yaw, far.yaw, 1 - Math.pow(1 - g, 1.5)) }
    this.act = 'grow'
    if (b) b.alpha = 0
    // Narrow screens: headline above, label and count below, the path in between.
    const mid: Rect = w < NARROW ? { x: 0, y: 190, w, h: Math.max(140, h - 190 - 284) } : full
    const between = (p: Rect, q: Rect, k: number): Rect => ({ x: mix(p.x, q.x, k), y: mix(p.y, q.y, k), w: mix(p.w, q.w, k), h: mix(p.h, q.h, k) })
    let u = t - grow
    if (u > 0 && steps && this.path) {
      const p = this.path, k = ease(u / dive)
      p.head = clamp(((u - dive) / walk) * (steps + 0.6), 0, steps)
      a.rect = between(full, mid, k)
      a.cam = mixCam(far, this.onSteps(p, mid, clamp((u - dive) / walk, 0, 1)), k)
      this.act = u < dive ? 'dive' : 'steps'
      u -= dive + walk
    }
    if (u > 0 && b) {
      this.act = 'pair'
      const wide = w > h * 1.15, k = ease(u / pull), v = clamp((u - pull * 0.5) / again, 0, 1), circle = (1 - ease(clamp(u / (pull + again), 0, 1))) * -0.9
      const ra: Rect = wide ? { x: 0, y: h * 0.16, w: w / 2, h: h * 0.56 } : { x: 0, y: h * 0.13, w, h: h * 0.24 }
      const end: Cam = { ...HOME, yaw: HOME.yaw + circle }
      a.rect = between(steps ? mid : full, ra, k)
      a.cam = mixCam(steps && this.path ? this.onSteps(this.path, mid, 1) : far, end, k)
      if (this.path) this.path.fade = 1 - clamp((u - pull) / again, 0, 1)
      b.rect = wide ? { x: w / 2, y: h * 0.16, w: w / 2, h: h * 0.56 } : { x: 0, y: h * 0.55, w, h: h * 0.24 }
      b.cam = end; b.alpha = k
      b.front = (1 - Math.pow(1 - v, 1.35)) * (b.layout.ex.depth + 1)
      u -= pull + again
    }
    return u >= hold
  }
  /** While the steps are told, the camera drifts around the path and leans towards the newest step. */
  private onSteps(p: Path, rect: Rect, k: number): Cam {
    const c = this.camOn(p.points, rect, p.yaw - 0.35 + 0.55 * k, 0.9), at = this.spotAt(p, p.head), l = 0.25 * ease(k * 3)
    return { ...c, x: mix(c.x, at[0], l), y: mix(c.y, at[1], l), z: mix(c.z, at[2], l), dist: c.dist * 1.08 }
  }

  /* ---- time ---- */
  private kick() { if (!this.raf) { this.last = 0; this.raf = requestAnimationFrame(this.tick) } }
  private tick = (now: number) => {
    this.raf = 0
    const dt = this.last ? Math.min(60, now - this.last) : 16
    if (this.last) { this.frames.push(now - this.last); if (this.frames.length > 3000) this.frames.shift() }
    this.last = now
    const t0 = performance.now()
    let moving = false
    if (this.opening && this.sides.length) {
      if (!this.opening.start) this.opening.start = now
      if (this.direct((now - this.opening.start) / 1000)) this.stop(); else moving = true
    } else { this.act = null; moving = this.settle(dt) }
    this.paint()
    this.costs.push(performance.now() - t0); if (this.costs.length > 3000) this.costs.shift()
    if (moving && !this.raf) this.raf = requestAnimationFrame(this.tick)
  }
  private settle(dt: number): boolean {
    const still = reduced(), rate = (ms: number) => (still ? 1 : 1 - Math.exp(-dt / ms)), k = rate(130)
    let off = 0
    const to = (from: number, goal: number, eps = 0.002) => { const v = from + (goal - from) * k; if (Math.abs(goal - v) < eps) return goal; off++; return v }
    const p = this.target.path
    if (this.path && p) this.path.head = to(this.path.head, p.head)
    if (this.spin.yaw || this.spin.tilt) {
      const s = dt / 1000, fade = Math.exp(-dt / 300)
      this.own = { ...this.own, yaw: this.own.yaw + this.spin.yaw * s, tilt: clamp(this.own.tilt + this.spin.tilt * s, -Math.PI / 2, Math.PI / 2) }
      this.spin = { yaw: this.spin.yaw * fade, tilt: this.spin.tilt * fade }
      if (Math.hypot(this.spin.yaw, this.spin.tilt) < 0.02) this.spin = { yaw: 0, tilt: 0 }
      off++
    }
    const pace = rate(this.free && !this.soft ? (this.held ? 28 : 75) : 260)
    for (const s of this.sides) {
      const on = this.target.shown === 'both' || this.target.shown === s.side || this.sides.length === 1
      s.alpha = to(s.alpha, on ? 1 : 0)
      const r = this.rectFor(s.side)
      s.rect = { x: to(s.rect.x, r.x, 0.3), y: to(s.rect.y, r.y, 0.3), w: to(s.rect.w, r.w, 0.3), h: to(s.rect.h, r.h, 0.3) }
      let goal = this.free ? this.own : this.auto(s, r, p?.head ?? 0)
      if (!this.free) goal = { ...goal, yaw: goal.yaw + Math.round((s.cam.yaw - goal.yaw) / (Math.PI * 2)) * Math.PI * 2 } // the short way round
      const next = mixCam(s.cam, goal, pace)
      if (close(next, goal)) s.cam = { ...goal }; else { s.cam = next; off++ }
      s.front = s.layout.ex.depth + 1
    }
    return off > 0 || this.held
  }
  private paint() {
    const { w, h } = this.size; if (!w || !h) return
    const f = this.target.focus, owner = this.sides.find((s) => s.side === this.path?.side)
    let marks: Frame['marks'] = []
    const line: Frame['line'] = []
    if (this.path && owner && owner.alpha > 0.3) {
      const m: Mat = matrix(owner.cam, owner.rect), q = this.path.points
      for (let i = 0; i < this.path.seen.length; i += 2) {
        const v = this.visible(owner, [q[i * 3], q[i * 3 + 1], q[i * 3 + 2]], m.eye)
        this.path.seen[i] = v; if (i + 1 < this.path.seen.length) this.path.seen[i + 1] = v
      }
      for (let i = 0; i < q.length; i += 12) { const [x, y, d] = project(m, [q[i], q[i + 1], q[i + 2]]); if (d > NEAR * 2) line.push([x, y]) }
      marks = this.path.idx.map((i) => { const [x, y, d] = project(m, owner.spots[i]); return [x, y, d > NEAR * 2 ? 1 : 0] })
    }
    const scenes: Scene[] = this.sides.map((s) => ({
      layout: s.layout, rect: s.rect, cam: s.cam, clip: this.clipFor(s.side), front: s.front, alpha: s.alpha, peak: this.peak, grey: s.grey, cut: s.cut, dots: 1,
      focus: !this.opening && f?.side === s.side ? f.mask : null,
      path: this.path?.side === s.side && (this.path.back ? this.path.head < this.path.idx.length - 1 : this.path.head > 0) ? this.path : null,
    }))
    this.painter.draw(scenes, w, h, Math.min(2, devicePixelRatio || 1))
    this.onFrame({ w, h, act: this.act, free: this.free, marks, line, strip: this.strip(), head: this.path?.head ?? 0, sides: this.sides.map((s) => ({ side: s.side, rect: s.rect, alpha: s.alpha, front: s.front, count: countAt(s.layout, s.front - 1) })) })
  }
  /** The dot under the pointer. Dots behind the storm are not offered: one cannot see them. */
  pick(x: number, y: number): { side: Side; i: number; x: number; y: number } | null {
    if (this.opening || !this.sides.length) return null
    const s = this.under(x, y), m = matrix(s.cam, s.rect), found: { i: number; x: number; y: number; d: number }[] = []
    for (let i = 0; i < s.spots.length; i++) {
      const [px, py, w] = project(m, s.spots[i]); if (w < NEAR * 2) continue
      const d = (px - x) ** 2 + (py - y) ** 2
      if (d < 196) found.push({ i, x: px, y: py, d })
    }
    const hit = found.sort((a, b) => a.d - b.d).slice(0, 12).find((q) => this.visible(s, s.spots[q.i], m.eye))
    return hit ? { side: s.side, i: hit.i, x: hit.x, y: hit.y } : null
  }
  /** For tests: what the camera is doing. */
  get camera() { return { free: this.free, cams: this.sides.map((s) => ({ ...s.cam })) } }
  dispose() { cancelAnimationFrame(this.raf); this.watch.disconnect(); this.opening?.resolve(); this.painter.dispose() }
}
