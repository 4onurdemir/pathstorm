import { BINS, HOT, type Layout, near, SCALE, SEG, TWIST } from './layout.ts'
import { invert, type Mat, matrix, project, type Cam, type Rect } from './camera.ts'

export type Scene = {
  layout: Layout; rect: Rect; cam: Cam; front: number; alpha: number; peak: number
  grey: boolean               // run cannot be trusted or is interrupted: no storm colours
  cut: boolean                // stopped early: dashed edge, nothing beyond it is known
  dots: number                // 0..1 how strongly threads and dots show
  focus: Uint8Array | null    // dots to keep lit, others fade
  path: { points: Float32Array; head: number } | null
}
export interface Painter { draw(scenes: Scene[], w: number, h: number, dpr: number): void; dispose(): void }

export const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)

const POLAR = `
const float TAU = 6.28318530718;
float radiusOf(float d, float m) { return pow(max(d, 0.0) / m, 0.82); }
vec2 place(float a, float d, float m) { float r = radiusOf(d, m); float t = a * TAU + ${TWIST.toFixed(3)} * sqrt(r); return r * vec2(cos(t), sin(t)); }
`
const CLOUD_V = `#version 300 es
void main() { vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0); gl_Position = vec4(p, 0, 1); }`
const CLOUD_F = `#version 300 es
precision highp float;
uniform mat3 uInv; uniform vec2 uRes; uniform float uDpr, uMax, uRows, uFront, uPeak, uAlpha, uGrey, uCut, uDepth;
uniform sampler2D uDensity; uniform vec3 uScale[${SCALE.length}];
out vec4 o;
${POLAR}
void main() {
  vec2 px = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uDpr;
  vec3 q = uInv * vec3(px, 1.0);
  vec2 p = q.xy / q.z;
  float r = length(p);
  if (r > 1.25) discard;
  float d = pow(r, 1.0 / 0.82) * uMax;
  float a = fract((atan(p.y, p.x) - ${TWIST.toFixed(3)} * sqrt(r)) / TAU);
  float w = length(fwidth(p)) * 0.7;

  // Range rings: one every five steps. They are the ruler of the plate, not data.
  float ringD = 5.0 * floor(d / 5.0 + 0.5);
  float ringLine = ringD > 0.5 && ringD <= uMax + 0.5 ? 1.0 - smoothstep(0.0, w * 1.4, abs(r - radiusOf(ringD, uMax))) : 0.0;
  vec4 col = vec4(vec3(0.62, 0.72, 0.86) * ringLine * 0.16, ringLine * 0.16);

  float shown = (1.0 - smoothstep(uFront - 0.15, uFront + 0.55, d)) * (1.0 - smoothstep(uDepth + 0.35, uDepth + 0.6, d));
  if (shown > 0.0) {
    // Between two rings the shade is interpolated on the log scale; on a ring it is the exact value.
    float v0 = texture(uDensity, vec2(a, (floor(d) + 0.5) / uRows)).r;
    float v1 = texture(uDensity, vec2(a, (min(floor(d) + 1.0, uDepth) + 0.5) / uRows)).r;
    float v = mix(v0, v1, smoothstep(0.0, 1.0, fract(d))) / uPeak;
    float n = float(${SCALE.length});
    float band = v * n;
    float i = clamp(floor(band), 0.0, n - 1.0);
    vec3 c = uScale[int(i)];
    vec3 below = uScale[int(max(i - 1.0, 0.0))];
    float f = fwidth(band);
    float e = clamp((band - i) / max(f, 1e-4), 0.0, 1.0);
    c = mix(below, c, i > 0.0 ? e : 1.0);
    c *= 0.93 + 0.1 * fract(band);
    c = mix(c, vec3(dot(c, vec3(0.3, 0.5, 0.2))) * vec3(0.72, 0.78, 0.86), uGrey);
    float al = smoothstep(0.02, 0.5, band) * mix(0.62, 0.96, v) * shown;
    float rim = exp(-pow((d - uFront) * 1.4, 2.0)) * step(uFront, uDepth - 0.05) * step(0.02, v);
    c += rim * 0.35;
    col = vec4(c * al, al) + col * (1.0 - al);
  }
  if (uCut > 0.5) {
    float edge = radiusOf(uDepth + 0.6, uMax);
    float dash = step(0.45, fract(a * 90.0));
    float l = (1.0 - smoothstep(w, w * 2.2, abs(r - edge))) * dash * step(uDepth, uFront + 0.5);
    float hatch = step(0.86, fract((px.x + px.y) / 14.0)) * step(edge, r) * step(r, 1.0) * 0.16;
    col = mix(col, vec4(0.95, 0.8, 0.5, 1.0), max(l * 0.9, hatch));
  }
  o = col * uAlpha;
}`
const LINE_V = `#version 300 es
precision highp float;
in vec3 aAt; in float aLead; in float aFocus;
uniform mat3 uMat; uniform vec2 uRes; uniform float uDpr, uMax, uSize;
out float vDepth; out float vLead; out float vFocus;
${POLAR}
void main() {
  vec3 q = uMat * vec3(place(aAt.x, aAt.y, uMax), 1.0);
  vec2 ndc = (q.xy / q.z) * uDpr / uRes * 2.0 - 1.0;
  gl_Position = vec4(ndc.x, -ndc.y, 0, 1);
  gl_PointSize = uSize * (aLead > 1.5 ? 1.5 : 1.0) * uDpr;
  vDepth = aAt.y; vLead = aLead; vFocus = aFocus;
}`
const LINE_F = `#version 300 es
precision highp float;
in float vDepth; in float vLead; in float vFocus;
uniform float uFront, uAlpha, uPoint, uGrey, uHasFocus; uniform vec3 uHot;
out vec4 o;
void main() {
  if (vDepth > uFront) discard;
  float young = exp(-(uFront - vDepth) * 1.1);
  vec3 c = vec3(0.86, 0.93, 1.0); float a;
  if (uPoint > 0.5) {
    float r = length(gl_PointCoord - 0.5) * 2.0;
    if (r > 1.0) discard;
    a = (vLead > 1.5 ? 0.95 : 0.55) * (1.0 - smoothstep(0.55, 1.0, r));
    if (vLead > 1.5) c = uHot;
  } else {
    a = 0.13; if (vLead > 0.5) { a = 0.42; c = uHot; }
  }
  a = min(1.0, a + young * 0.45 * (uHasFocus > 0.5 ? 0.0 : 1.0));
  if (uHasFocus > 0.5) { a = vFocus > 0.5 ? (uPoint > 0.5 ? 1.0 : 0.6) : a * 0.16; if (vFocus > 0.5 && vLead < 1.5) c = vec3(1.0); }
  c = mix(c, vec3(0.75, 0.8, 0.88), uGrey);
  a *= uAlpha; o = vec4(c * a, a);
}`
const RIBBON_V = `#version 300 es
in vec3 aPos; uniform vec2 uRes; uniform float uDpr; out float vSide;
void main() { vec2 n = aPos.xy * uDpr / uRes * 2.0 - 1.0; gl_Position = vec4(n.x, -n.y, 0, 1); vSide = aPos.z; }`
const RIBBON_F = `#version 300 es
precision highp float; in float vSide; uniform vec3 uHot; uniform float uAlpha; out vec4 o;
void main() { float s = abs(vSide); float core = 1.0 - smoothstep(0.12, 0.2, s); float glow = pow(1.0 - s, 2.4) * 0.75;
  float a = max(core, glow) * uAlpha; o = vec4(mix(uHot, vec3(1.0, 0.95, 0.98), core) * a, a); }`

type Buffers = { tex: WebGLTexture; lines: WebGLVertexArrayObject; lineCount: number; dots: WebGLVertexArrayObject; dotCount: number; lineFocus: WebGLBuffer; dotFocus: WebGLBuffer; focus: Uint8Array | null }
const PIECES = 6

export class GlPainter implements Painter {
  private gl: WebGL2RenderingContext
  private cache = new Map<Layout, Buffers>()
  private cloud; private line; private ribbon
  private ribbonVao; private ribbonBuf; private empty
  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: true, powerPreference: 'high-performance' })
    if (!gl) throw new Error('webgl2 unavailable')
    this.gl = gl
    this.cloud = this.program(CLOUD_V, CLOUD_F); this.line = this.program(LINE_V, LINE_F); this.ribbon = this.program(RIBBON_V, RIBBON_F)
    this.empty = gl.createVertexArray()!
    this.ribbonVao = gl.createVertexArray()!; this.ribbonBuf = gl.createBuffer()!
    gl.bindVertexArray(this.ribbonVao); gl.bindBuffer(gl.ARRAY_BUFFER, this.ribbonBuf)
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0)
  }
  private program(v: string, f: string) {
    const gl = this.gl, p = gl.createProgram()!
    for (const [type, src] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]] as const) {
      const s = gl.createShader(type)!
      gl.shaderSource(s, src); gl.compileShader(s)
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader')
      gl.attachShader(p, s)
    }
    ;['aAt', 'aLead', 'aFocus'].forEach((n, i) => gl.bindAttribLocation(p, i, n))
    if (v === RIBBON_V) gl.bindAttribLocation(p, 0, 'aPos')
    gl.linkProgram(p)
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link')
    const at = new Map<string, WebGLUniformLocation | null>()
    return { p, u: (n: string) => { if (!at.has(n)) at.set(n, gl.getUniformLocation(p, n)); return at.get(n)! } }
  }
  private vao(data: Float32Array, count: number) {
    const gl = this.gl, vao = gl.createVertexArray()!, buf = gl.createBuffer()!, focus = gl.createBuffer()!
    gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 16, 0)
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 16, 12)
    gl.bindBuffer(gl.ARRAY_BUFFER, focus); gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(count), gl.DYNAMIC_DRAW)
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 1, gl.UNSIGNED_BYTE, false, 1, 0)
    return { vao, focus }
  }
  private prepare(l: Layout): Buffers {
    const hit = this.cache.get(l); if (hit) return hit
    if (this.cache.size > 6) for (const [k, b] of this.cache) { this.free(b); this.cache.delete(k); break }
    const gl = this.gl, n = l.angle.length
    const lines: number[] = [], dots: number[] = []
    for (let i = 0; i < n; i++) {
      dots.push(l.angle[i], l.depth[i], 0, l.bad[i] ? 2 : 0)
      const p = l.parent[i]; if (p < 0) continue
      const da = near(l.angle[p], l.angle[i]), dd = l.depth[i] - l.depth[p], lead = l.leads[i] ? 1 : 0
      for (let s = 0; s < PIECES; s++) for (const t of [s / PIECES, (s + 1) / PIECES]) lines.push(l.angle[p] + da * t, l.depth[p] + dd * t, 0, lead)
    }
    const tex = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, tex)
    const log = new Float32Array(l.density.length)
    for (let i = 0; i < log.length; i++) log[i] = Math.log10(1 + l.density[i])
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, BINS, l.rows, 0, gl.RED, gl.FLOAT, log)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    const a = this.vao(new Float32Array(lines), lines.length / 4), b = this.vao(new Float32Array(dots), n)
    const made: Buffers = { tex, lines: a.vao, lineCount: lines.length / 4, lineFocus: a.focus, dots: b.vao, dotCount: n, dotFocus: b.focus, focus: null }
    this.cache.set(l, made)
    return made
  }
  private free(b: Buffers) {
    const gl = this.gl
    gl.deleteTexture(b.tex); gl.deleteVertexArray(b.lines); gl.deleteVertexArray(b.dots); gl.deleteBuffer(b.lineFocus); gl.deleteBuffer(b.dotFocus)
  }
  private refocus(l: Layout, b: Buffers, focus: Uint8Array | null) {
    if (b.focus === focus) return
    b.focus = focus
    if (!focus) return
    const gl = this.gl, line = new Uint8Array(b.lineCount)
    let k = 0
    for (let i = 0; i < b.dotCount; i++) if (l.parent[i] >= 0) { line.fill(focus[i], k, k + PIECES * 2); k += PIECES * 2 }
    gl.bindBuffer(gl.ARRAY_BUFFER, b.lineFocus); gl.bufferData(gl.ARRAY_BUFFER, line, gl.DYNAMIC_DRAW)
    gl.bindBuffer(gl.ARRAY_BUFFER, b.dotFocus); gl.bufferData(gl.ARRAY_BUFFER, focus, gl.DYNAMIC_DRAW)
  }
  draw(scenes: Scene[], w: number, h: number, dpr: number) {
    const gl = this.gl, W = Math.round(w * dpr), H = Math.round(h * dpr)
    if (gl.canvas.width !== W || gl.canvas.height !== H) { gl.canvas.width = W; gl.canvas.height = H }
    gl.viewport(0, 0, W, H); gl.disable(gl.SCISSOR_TEST); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT)
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    const hot = rgb(HOT)
    for (const s of scenes) {
      if (s.alpha < 0.01) continue
      const b = this.prepare(s.layout), l = s.layout
      this.refocus(l, b, s.focus)
      const m = matrix(s.cam, s.rect)
      const col = (x: Mat) => [x[0], x[3], x[6], x[1], x[4], x[7], x[2], x[5], x[8]]
      let { p, u } = this.cloud
      gl.useProgram(p); gl.bindVertexArray(this.empty); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, b.tex)
      gl.uniformMatrix3fv(u('uInv'), false, col(invert(m)))
      gl.uniform2f(u('uRes'), W, H); gl.uniform1f(u('uDpr'), dpr); gl.uniform1f(u('uMax'), l.maxDepth); gl.uniform1f(u('uRows'), l.rows)
      gl.uniform1f(u('uFront'), s.front); gl.uniform1f(u('uPeak'), Math.log10(1 + s.peak) * 1.0001); gl.uniform1f(u('uAlpha'), s.alpha)
      gl.uniform1f(u('uGrey'), s.grey ? 1 : 0); gl.uniform1f(u('uCut'), s.cut ? 1 : 0); gl.uniform1f(u('uDepth'), l.ex.depth)
      gl.uniform3fv(u('uScale'), SCALE.flatMap(rgb))
      gl.drawArrays(gl.TRIANGLES, 0, 3)

      ;({ p, u } = this.line)
      gl.useProgram(p)
      gl.uniformMatrix3fv(u('uMat'), false, col(m)); gl.uniform2f(u('uRes'), W, H); gl.uniform1f(u('uDpr'), dpr)
      gl.uniform1f(u('uMax'), l.maxDepth); gl.uniform1f(u('uFront'), s.front); gl.uniform1f(u('uGrey'), s.grey ? 1 : 0)
      gl.uniform1f(u('uHasFocus'), s.focus ? 1 : 0); gl.uniform3fv(u('uHot'), hot)
      gl.uniform1f(u('uAlpha'), s.alpha * s.dots); gl.uniform1f(u('uPoint'), 0)
      gl.bindVertexArray(b.lines); gl.drawArrays(gl.LINES, 0, b.lineCount)
      gl.uniform1f(u('uPoint'), 1); gl.uniform1f(u('uSize'), Math.min(9, dotSize(s)))
      gl.bindVertexArray(b.dots); gl.drawArrays(gl.POINTS, 0, b.dotCount)

      if (s.path) {
        const strip = ribbonStrip(s.path.points, s.path.head, m)
        if (strip.length) {
          ;({ p, u } = this.ribbon)
          gl.useProgram(p); gl.bindVertexArray(this.ribbonVao); gl.bindBuffer(gl.ARRAY_BUFFER, this.ribbonBuf)
          gl.bufferData(gl.ARRAY_BUFFER, strip, gl.DYNAMIC_DRAW)
          gl.uniform2f(u('uRes'), W, H); gl.uniform1f(u('uDpr'), dpr); gl.uniform1f(u('uAlpha'), s.alpha); gl.uniform3fv(u('uHot'), hot)
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, strip.length / 3)
        }
      }
    }
  }
  dispose() { this.cache.forEach((b) => this.free(b)); this.cache.clear(); this.gl.getExtension('WEBGL_lose_context')?.loseContext() }
}

export const dotSize = (s: Scene) => 2.1 * Math.sqrt(s.cam.zoom) * Math.max(0.7, Math.min(1.3, Math.min(s.rect.w, s.rect.h) / 620))

/** Screen points of the lit path up to `head` steps. */
export function litPoints(points: Float32Array, head: number, m: Mat): [number, number][] {
  const n = Math.min(points.length / 2 - 1, head * SEG), out: [number, number][] = []
  for (let i = 0; i <= Math.floor(n); i++) out.push(project(m, points[i * 2], points[i * 2 + 1]))
  const i = Math.floor(n), f = n - i
  if (f > 0.01 && i * 2 + 3 < points.length) out.push(project(m, points[i * 2] + (points[i * 2 + 2] - points[i * 2]) * f, points[i * 2 + 1] + (points[i * 2 + 3] - points[i * 2 + 1]) * f))
  return out
}
function ribbonStrip(points: Float32Array, head: number, m: Mat) {
  const p = litPoints(points, head, m)
  if (p.length < 2) return new Float32Array(0)
  const out: number[] = [], half = 13
  p.forEach(([x, y], i) => {
    const a = p[Math.max(0, i - 1)], b = p[Math.min(p.length - 1, i + 1)]
    const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1
    const nx = (-dy / len) * half, ny = (dx / len) * half
    out.push(x + nx, y + ny, 1, x - nx, y - ny, -1)
  })
  return new Float32Array(out)
}
