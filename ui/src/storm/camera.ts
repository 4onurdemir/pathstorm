/**
 * A camera that turns around a point, like an object held in the hand.
 * The storm lies on the plane z = 0 and rises towards +z. Lengths are in storm radii.
 */
export type Rect = { x: number; y: number; w: number; h: number }
export type Vec = [number, number, number]
/** x, y, z: the point looked at. dist: how far away the eye is. yaw: turn around the axis. tilt: 90 degrees is straight from above, below 0 is from underneath. */
export type Cam = { x: number; y: number; z: number; dist: number; yaw: number; tilt: number }
/** Rows of the projection: screen x, screen y and view distance (1 at the point looked at), each times the distance. */
export type Mat = { x: number[]; y: number[]; w: number[]; eye: Vec }

const FOCAL = 3.2 // eye distance at which one storm radius fills the picture
export const NEAR = 0.04
export const HOME: Cam = { x: 0, y: 0, z: 0.13, dist: 3.2, yaw: 0.35, tilt: 0.72 }

export const axes = (c: Cam): { right: Vec; up: Vec; back: Vec } => {
  const cy = Math.cos(c.yaw), sy = Math.sin(c.yaw), ct = Math.cos(c.tilt), st = Math.sin(c.tilt)
  return { right: [cy, sy, 0], up: [sy * st, -cy * st, ct], back: [-sy * ct, cy * ct, st] }
}
/** Pixels per storm radius at the point looked at. */
export const scale = (c: Cam, r: Rect) => (Math.min(r.w * 0.46, r.h * 0.66) * FOCAL) / c.dist

const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export function matrix(c: Cam, r: Rect): Mat {
  const { right, up, back } = axes(c), s = scale(c, r), t: Vec = [c.x, c.y, c.z], ox = r.x + r.w / 2, oy = r.y + r.h / 2
  const w: number[] = [...back.map((v) => -v / c.dist), 1 + dot(back, t) / c.dist]
  return {
    x: [...right.map((v, i) => v * s + ox * w[i]), -dot(right, t) * s + ox * w[3]],
    y: [...up.map((v, i) => -v * s + oy * w[i]), dot(up, t) * s + oy * w[3]],
    w, eye: [t[0] + back[0] * c.dist, t[1] + back[1] * c.dist, t[2] + back[2] * c.dist],
  }
}
/** Screen place and view distance. A distance below NEAR means behind the eye. */
export function project(m: Mat, p: Vec): [number, number, number] {
  const f = (r: number[]) => r[0] * p[0] + r[1] * p[1] + r[2] * p[2] + r[3], w = f(m.w), k = 1 / Math.max(w, NEAR)
  return [f(m.x) * k, f(m.y) * k, w]
}
/** Direction from the eye through a pixel. */
export function ray(c: Cam, r: Rect, px: number, py: number): Vec {
  const { right, up, back } = axes(c), s = scale(c, r), a = (px - r.x - r.w / 2) / s, b = -(py - r.y - r.h / 2) / s
  const d = right.map((v, i) => v * a + up[i] * b - back[i] * c.dist) as Vec, n = Math.hypot(...d)
  return d.map((v) => v / n) as Vec
}
/** The same picture for the plane z = 0 only, as a 3x3 matrix, and its inverse. Used by the plain canvas. */
export function invertPlane(m: Mat): number[] {
  const [a, b, , c] = m.x, [d, e, , f] = m.y, [g, h, , i] = m.w
  const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, det = a * A + b * B + c * C || 1e-9
  return [A, c * h - b * i, b * f - c * e, B, a * i - c * g, c * d - a * f, C, b * g - a * h, a * e - b * d].map((v) => v / det)
}
export const mix = (a: number, b: number, t: number) => a + (b - a) * t
export const ease = (t: number) => { const x = Math.min(1, Math.max(0, t)); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2 }
export const mixCam = (a: Cam, b: Cam, t: number): Cam => ({
  x: mix(a.x, b.x, t), y: mix(a.y, b.y, t), z: mix(a.z, b.z, t), dist: mix(a.dist, b.dist, t), yaw: mix(a.yaw, b.yaw, t), tilt: mix(a.tilt, b.tilt, t),
})
