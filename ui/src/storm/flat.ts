/** Plain canvas painter with the same picture, used when WebGL is missing. */
import { BINS, HOT, place, SCALE, swirl } from './layout.ts'
import { invert, matrix, project } from './camera.ts'
import { dotSize, litPoints, type Painter, rgb, type Scene } from './gl.ts'

const STOPS = SCALE.map((h) => rgb(h).map((v) => v * 255))
export class FlatPainter implements Painter {
  private ctx: CanvasRenderingContext2D
  private small = document.createElement('canvas')
  constructor(private canvas: HTMLCanvasElement) {
    const c = canvas.getContext('2d'); if (!c) throw new Error('no canvas'); this.ctx = c
  }
  draw(scenes: Scene[], w: number, h: number, dpr: number) {
    const { ctx, canvas, small } = this
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr) }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h)
    for (const s of scenes) {
      if (s.alpha < 0.01) continue
      const l = s.layout, m = matrix(s.cam, s.rect), inv = invert(m), step = 3
      const sw = Math.ceil(w / step), sh = Math.ceil(h / step)
      small.width = sw; small.height = sh
      const sc = small.getContext('2d')!, img = sc.createImageData(sw, sh), top = Math.log10(1 + s.peak)
      const depth = Math.min(l.ex.depth + 0.5, s.front + 0.3)
      for (let j = 0; j < sh; j++) for (let i = 0; i < sw; i++) {
        const [x, y] = project(inv, i * step, j * step), r = Math.hypot(x, y)
        if (r > 1.05) continue
        const d = Math.pow(r, 1 / 0.82) * l.maxDepth
        if (d > depth) continue
        let a = (Math.atan2(y, x) - swirl(r)) / (Math.PI * 2); a -= Math.floor(a)
        const bin = Math.min(BINS - 1, Math.floor(a * BINS)), d0 = Math.floor(d), d1 = Math.min(d0 + 1, l.ex.depth), f = d - d0
        const v = (Math.log10(1 + l.density[d0 * BINS + bin]) * (1 - f) + Math.log10(1 + l.density[d1 * BINS + bin]) * f) / top
        const c = STOPS[Math.min(STOPS.length - 1, Math.floor(v * STOPS.length))], k = (j * sw + i) * 4
        const g = c[0] * 0.3 + c[1] * 0.5 + c[2] * 0.2
        img.data[k] = s.grey ? g * 0.72 : c[0]; img.data[k + 1] = s.grey ? g * 0.78 : c[1]; img.data[k + 2] = s.grey ? g * 0.86 : c[2]
        img.data[k + 3] = 255 * Math.min(1, v * 6) * (0.62 + 0.34 * v)
      }
      sc.putImageData(img, 0, 0)
      ctx.globalAlpha = s.alpha; ctx.drawImage(small, 0, 0, sw * step, sh * step)
      const size = dotSize(s), pts: [number, number][] = []
      for (let i = 0; i < l.angle.length; i++) { const [x, y] = place(l.angle[i], l.depth[i], l.maxDepth); pts[i] = project(m, x, y) }
      const stroke = (hot: boolean) => {
        ctx.beginPath()
        for (let i = 0; i < pts.length; i++) { const p = l.parent[i]; if (p < 0 || l.depth[i] > s.front || !!l.leads[i] !== hot || (s.focus && !s.focus[i])) continue; ctx.moveTo(...pts[p]); ctx.lineTo(...pts[i]) }
        ctx.strokeStyle = hot && !s.grey ? HOT : '#dcecff'; ctx.globalAlpha = (hot ? 0.4 : 0.14) * s.alpha * s.dots; ctx.stroke()
      }
      stroke(false); stroke(true)
      for (let i = 0; i < pts.length; i++) {
        if (l.depth[i] > s.front) continue
        const faded = s.focus && !s.focus[i]
        ctx.globalAlpha = (faded ? 0.1 : l.bad[i] ? 0.95 : 0.5) * s.alpha * s.dots; ctx.fillStyle = l.bad[i] && !s.grey ? HOT : '#dcecff'
        ctx.beginPath(); ctx.arc(pts[i][0], pts[i][1], size / 2, 0, 7); ctx.fill()
      }
      if (s.path) {
        const line = litPoints(s.path.points, s.path.head, m)
        ctx.lineCap = ctx.lineJoin = 'round'
        for (const [width, colour, a] of [[11, HOT, 0.3], [3.5, '#fff0f6', 1]] as const) {
          ctx.beginPath(); line.forEach((p, i) => (i ? ctx.lineTo(...p) : ctx.moveTo(...p)))
          ctx.globalAlpha = a * s.alpha; ctx.lineWidth = width; ctx.strokeStyle = colour; ctx.stroke()
        }
        ctx.lineWidth = 1
      }
      ctx.globalAlpha = 1
    }
  }
  dispose() {}
}
