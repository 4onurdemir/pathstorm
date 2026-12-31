/** Plain canvas painter, used when WebGL is missing. It draws the storm without its height, but turns and zooms the same way. */
import { BINS, HOT, SCALE, spot, swirl } from './layout.ts'
import { invertPlane, matrix, NEAR, project } from './camera.ts'
import { dotSize, litPoints, type Painter, rgb, ribbonWidth, type Scene } from './gl.ts'

const STOPS = SCALE.map((h) => rgb(h).map((v) => v * 255))
export class FlatPainter implements Painter {
  readonly relief = 0
  private ctx: CanvasRenderingContext2D
  private small = document.createElement('canvas')
  private canvas: HTMLCanvasElement
  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    const c = canvas.getContext('2d'); if (!c) throw new Error('no canvas'); this.ctx = c
  }
  draw(scenes: Scene[], w: number, h: number, dpr: number) {
    const { ctx, canvas, small } = this
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr) }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h)
    for (const s of scenes) {
      if (s.alpha < 0.01) continue
      const l = s.layout, m = matrix(s.cam, s.rect), inv = invertPlane(m), step = w * h > 5e5 ? 5 : 3
      ctx.save()
      if (s.clip) { ctx.beginPath(); ctx.rect(s.clip.x, s.clip.y, s.clip.w, s.clip.h); ctx.clip() }
      const log = l.log
      const box = s.clip ?? { x: 0, y: 0, w, h }, sw = Math.ceil(box.w / step), sh = Math.ceil(box.h / step)
      small.width = sw; small.height = sh
      const sc = small.getContext('2d')!, img = sc.createImageData(sw, sh), top = Math.log10(1 + s.peak), depth = Math.min(l.ex.depth + 0.5, s.front + 0.3)
      for (let j = 0; j < sh; j++) for (let i = 0; i < sw; i++) {
        const X = box.x + i * step, Y = box.y + j * step, q = inv[6] * X + inv[7] * Y + inv[8], x = (inv[0] * X + inv[1] * Y + inv[2]) / q, y = (inv[3] * X + inv[4] * Y + inv[5]) / q
        const r = Math.hypot(x, y)
        if (r > 1.05 || m.w[0] * x + m.w[1] * y + m.w[3] < NEAR) continue
        const d = Math.pow(r, 1 / 0.82) * l.maxDepth
        if (d > depth) continue
        let a = (Math.atan2(y, x) - swirl(r)) / (Math.PI * 2); a -= Math.floor(a)
        const bin = Math.min(BINS - 1, Math.floor(a * BINS)), d0 = Math.floor(d), d1 = Math.min(d0 + 1, l.ex.depth), f = d - d0
        const v = (log[d0 * BINS + bin] * (1 - f) + log[d1 * BINS + bin] * f) / top
        const c = STOPS[Math.max(0, Math.min(STOPS.length - 1, Math.floor(v * STOPS.length)))], k = (j * sw + i) * 4, g = c[0] * 0.3 + c[1] * 0.5 + c[2] * 0.2
        img.data[k] = s.grey ? g * 0.72 : c[0]; img.data[k + 1] = s.grey ? g * 0.78 : c[1]; img.data[k + 2] = s.grey ? g * 0.86 : c[2]
        img.data[k + 3] = 255 * Math.min(1, v * 6) * (0.62 + 0.34 * v)
      }
      sc.putImageData(img, 0, 0)
      ctx.globalAlpha = s.alpha; ctx.drawImage(small, box.x, box.y, sw * step, sh * step)
      const size = dotSize(s), pts: [number, number, number][] = []
      for (let i = 0; i < l.angle.length; i++) pts[i] = project(m, spot(l, i, s.peak, 0))
      const out = (i: number) => pts[i][2] < NEAR * 2 || l.depth[i] > s.front
      for (const hot of [false, true]) {
        ctx.beginPath()
        for (let i = 0; i < pts.length; i++) { const p = l.parent[i]; if (p < 0 || out(i) || out(p) || !!l.leads[i] !== hot || (s.focus && !s.focus[i])) continue; ctx.moveTo(pts[p][0], pts[p][1]); ctx.lineTo(pts[i][0], pts[i][1]) }
        ctx.strokeStyle = hot && !s.grey ? HOT : '#dcecff'; ctx.globalAlpha = (hot ? 0.4 : 0.14) * s.alpha * s.dots; ctx.stroke()
      }
      for (let i = 0; i < pts.length; i++) {
        if (out(i)) continue
        ctx.globalAlpha = (s.focus && !s.focus[i] ? 0.1 : l.bad[i] ? 0.95 : 0.5) * s.alpha * s.dots; ctx.fillStyle = l.bad[i] && !s.grey ? HOT : '#dcecff'
        ctx.beginPath(); ctx.arc(pts[i][0], pts[i][1], size / 2, 0, 7); ctx.fill()
      }
      if (s.path) {
        const line = litPoints(s.path.points, s.path.seen, s.path.head, m, s.path.back).filter((p) => p[2] > NEAR * 2), half = ribbonWidth(line)
        ctx.lineCap = ctx.lineJoin = 'round'
        for (const [width, colour, a] of [[half * 1.3, HOT, 0.4], [half * 0.5, '#fff0f6', 1]] as const) {
          ctx.beginPath(); line.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])))
          ctx.globalAlpha = a * s.alpha * s.path.fade; ctx.lineWidth = width; ctx.strokeStyle = colour; ctx.stroke()
        }
        ctx.lineWidth = 1
      }
      ctx.restore(); ctx.globalAlpha = 1
    }
  }
  dispose() {}
}
