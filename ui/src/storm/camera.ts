export type Rect = { x: number; y: number; w: number; h: number }
export type Cam = { x: number; y: number; zoom: number; pitch: number; roll: number }
export type Mat = number[] // row major 3x3, world -> css pixels

export const base = (r: Rect, pitch: number) => Math.min(r.w * 0.47, (r.h * 0.47) / Math.max(0.5, Math.cos(pitch)))

export function matrix(c: Cam, r: Rect): Mat {
  const s = base(r, c.pitch) * c.zoom, co = Math.cos(c.roll), si = Math.sin(c.roll)
  const cp = Math.cos(c.pitch), k = Math.sin(c.pitch) * 0.32
  const ox = r.x + r.w / 2, oy = r.y + r.h / 2
  // X = s(co dx - si dy), Y = s cp (si dx + co dy), W = 1 - k(si dx + co dy)
  const X = [s * co, -s * si, 0], Y = [s * cp * si, s * cp * co, 0], W = [-k * si, -k * co, 1]
  const rows = [[X[0] + ox * W[0], X[1] + ox * W[1], ox], [Y[0] + oy * W[0], Y[1] + oy * W[1], oy], W]
  return rows.flatMap(([a, b, t]) => [a, b, t - a * c.x - b * c.y])
}
export function project(m: Mat, x: number, y: number): [number, number] {
  const w = m[6] * x + m[7] * y + m[8]
  return [(m[0] * x + m[1] * y + m[2]) / w, (m[3] * x + m[4] * y + m[5]) / w]
}
export function invert(m: Mat): Mat {
  const [a, b, c, d, e, f, g, h, i] = m
  const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g
  const det = a * A + b * B + c * C
  return [A, c * h - b * i, b * f - c * e, B, a * i - c * g, c * d - a * f, C, b * g - a * h, a * e - b * d].map((v) => v / det)
}
export const mix = (a: number, b: number, t: number) => a + (b - a) * t
export const ease = (t: number) => { const x = Math.min(1, Math.max(0, t)); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2 }
export const mixCam = (a: Cam, b: Cam, t: number): Cam => ({
  x: mix(a.x, b.x, t), y: mix(a.y, b.y, t), zoom: Math.exp(mix(Math.log(a.zoom), Math.log(b.zoom), t)),
  pitch: mix(a.pitch, b.pitch, t), roll: mix(a.roll, b.roll, t),
})
