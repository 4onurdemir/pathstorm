import { BINS, HOT, type Layout, near, RELIEF, SCALE, SEG, TWIST } from './layout.ts'
import { axes, type Cam, type Mat, matrix, NEAR, project, type Rect } from './camera.ts'

export type Scene = {
  layout: Layout; rect: Rect; cam: Cam; front: number; alpha: number; peak: number
  clip: Rect | null           // part of the canvas this storm may use when two are shown
  grey: boolean               // run cannot be trusted or is interrupted: no storm colours
  cut: boolean                // stopped early: dashed edge, nothing beyond it is known
  dots: number                // 0..1 how strongly threads and dots show
  focus: Uint8Array | null    // dots to keep lit, others fade
  /** The lit path. `seen` is 1 where the line is in plain view and lower where it shines through the storm. */
  path: { points: Float32Array; seen: Float32Array; head: number; back?: boolean; fade: number } | null
}
export interface Painter { readonly relief: number; draw(scenes: Scene[], w: number, h: number, dpr: number): void; dispose(): void }

export const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)

const N = SCALE.length
const COMMON = `
const float TAU = 6.28318530718;
uniform mat4 uMat; uniform float uMax, uRows, uFront, uPeak, uDepth;
uniform highp sampler2D uDensity;
float radiusOf(float d) { return pow(max(d, 0.0) / uMax, 0.82); }
vec2 place(float a, float d) { float r = radiusOf(d); float t = a * TAU + ${TWIST.toFixed(3)} * sqrt(r); return r * vec2(cos(t), sin(t)); }
// Exact on a ring, interpolated on the log scale between two rings.
float fullness(float a, float d) {
  float d0 = min(floor(d), uDepth), d1 = min(d0 + 1.0, uDepth);
  float v0 = textureLod(uDensity, vec2(a, (d0 + 0.5) / uRows), 0.0).r, v1 = textureLod(uDensity, vec2(a, (d1 + 0.5) / uRows), 0.0).r;
  return mix(v0, v1, clamp(d - d0, 0.0, 1.0)) / uPeak;
}
float shown(float d) { return (1.0 - smoothstep(uFront - 0.3, uFront + 0.7, d)) * (1.0 - smoothstep(uDepth + 0.3, uDepth + 0.6, d)); }
vec3 spot(float a, float d) { return vec3(place(a, d), ${RELIEF.toFixed(3)} * fullness(a, d)); }
`
const CLOUD_V = `#version 300 es
precision highp float;
layout(location=0) in vec2 aGrid; uniform float uSpan;
out vec2 vAt; out vec3 vWorld; out vec3 vNormal; out float vW;
${COMMON}
void main() {
  float a = aGrid.x, d = aGrid.y * uSpan;
  vec3 p = spot(a, d);
  float da = 1.5 / 512.0, dd = 0.35;
  vec3 e = spot(a + da, max(d, 0.2)) - spot(a - da, max(d, 0.2)), f = spot(a, d + dd) - spot(a, max(d - dd, 0.0));
  vNormal = cross(e, f); vAt = vec2(a, d); vWorld = p;
  gl_Position = uMat * vec4(p, 1.0); vW = gl_Position.w;
}`
const CLOUD_F = `#version 300 es
precision highp float;
in vec2 vAt; in vec3 vWorld; in vec3 vNormal; in float vW;
uniform float uAlpha, uGrey, uDim; uniform vec3 uScale[${N}]; uniform vec3 uLight; uniform bool uUpright;
out vec4 o;
${COMMON}
void main() {
  float show = shown(vAt.y);
  if (show < 0.01) discard;
  float v = fullness(vAt.x, vAt.y), band = v * ${N}.0;
  float i = clamp(floor(band), 0.0, ${N - 1}.0);
  vec3 c = uScale[int(i)], below = uScale[int(max(i - 1.0, 0.0))];
  c = mix(below, c, i > 0.0 ? clamp((band - i) / max(fwidth(band), 1e-4), 0.0, 1.0) : 1.0);
  c *= 1.0 - 0.16 * step(0.5, i) * (1.0 - smoothstep(0.0, 1.6, (band - i) / max(fwidth(band), 1e-4)));
  c = mix(c, vec3(dot(c, vec3(0.3, 0.5, 0.2))) * vec3(0.72, 0.78, 0.86), uGrey);
  // Light from over the viewer's shoulder, on both sides of the sheet. It shapes the storm and never swaps one colour band for another.
  float lit = abs(dot(normalize(vNormal), uLight));
  c *= 0.66 + 0.42 * lit;
  c = mix(c, vec3(0.13, 0.22, 0.39), clamp((vW - 1.0) * 0.55, 0.0, 0.45));
  // The underside is duller, so that one always knows which side one is looking at.
  if (gl_FrontFacing != uUpright) c = mix(c * 0.72, vec3(0.13, 0.2, 0.36), 0.38);
  c *= 1.0 - 0.38 * uDim;
  float rim = exp(-pow((vAt.y - uFront) * 1.4, 2.0)) * step(uFront, uDepth - 0.05) * step(0.02, v);
  c += rim * 0.4;
  float al = smoothstep(0.0, 0.6, band) * mix(0.7, 0.97, clamp(v * 1.6, 0.0, 1.0)) * show * uAlpha;
  o = vec4(c * al, al);
}`
const LINE_V = `#version 300 es
precision highp float;
layout(location=0) in vec3 aAt; layout(location=1) in float aLead; layout(location=2) in float aFocus;
uniform float uSize, uDpr, uNearA, uNearB, uHasFocus;
out float vDepth; out float vLead; out float vFocus; out float vW;
${COMMON}
void main() {
  vec4 q = uMat * vec4(spot(aAt.x, aAt.y), 1.0);
  // The depth is taken a touch closer to the eye: the line lies on the storm instead of flickering through it.
  float k = max(q.w * 0.985 - 0.002, ${NEAR});
  gl_Position = vec4(q.xy, (uNearA * k + uNearB) / k * q.w, q.w);
  gl_PointSize = clamp(uSize * (aLead > 1.5 ? 1.45 : 1.0) * (uHasFocus > 0.5 && aFocus > 0.5 ? 1.8 : 1.0) / pow(max(q.w, 0.1), 0.7), 1.0, 13.0) * uDpr;
  vDepth = aAt.y; vLead = aLead; vFocus = aFocus; vW = q.w;
}`
const LINE_F = `#version 300 es
precision highp float;
in float vDepth; in float vLead; in float vFocus; in float vW;
uniform float uFront, uAlpha, uPoint, uGrey, uHasFocus; uniform vec3 uHot;
out vec4 o;
void main() {
  if (vDepth > uFront) discard;
  float young = exp(-(uFront - vDepth) * 1.1);
  vec3 c = vec3(0.9, 0.96, 1.0); float a;
  if (uPoint > 0.5) {
    float r = length(gl_PointCoord - 0.5) * 2.0;
    if (r > 1.0) discard;
    a = (vLead > 1.5 ? 0.98 : 0.7) * (1.0 - smoothstep(0.6, 1.0, r));
    if (vLead > 1.5) c = uHot;
  } else {
    a = 0.17; if (vLead > 0.5) { a = 0.5; c = uHot; }
  }
  a = min(1.0, a + young * 0.45 * (uHasFocus > 0.5 ? 0.0 : 1.0));
  if (uHasFocus > 0.5) { a = vFocus > 0.5 ? (uPoint > 0.5 ? 1.0 : 0.75) : a * 0.16; if (vFocus > 0.5 && vLead < 1.5) c = vec3(1.0); }
  c = mix(c, vec3(0.75, 0.8, 0.88), uGrey);
  a *= uAlpha * clamp(1.5 - 0.5 * vW, 0.35, 1.0); o = vec4(c * a, a);
}`
const RULER_V = `#version 300 es
precision highp float;
uniform mat4 uMat; uniform float uRadius;
void main() { float t = float(gl_VertexID) / 256.0 * 6.28318530718; gl_Position = uMat * vec4(uRadius * cos(t), uRadius * sin(t), 0.0, 1.0); }`
const RULER_F = `#version 300 es
precision highp float; uniform vec4 uColour; out vec4 o; void main() { o = vec4(uColour.rgb * uColour.a, uColour.a); }`
// The path is first drawn as "how close is this pixel to the line", keeping the largest value where pieces meet. That gives one ribbon without joints.
const NEARLINE_V = `#version 300 es
precision highp float;
layout(location=0) in vec4 aEnds; layout(location=1) in vec4 aShape;
uniform vec2 uRes; uniform float uDpr;
out vec2 vP; flat out vec4 vEnds; flat out vec4 vShape;
void main() {
  vec2 a = aEnds.xy * uDpr, b = aEnds.zw * uDpr, d = b - a; float len = length(d); d = len > 1e-3 ? d / len : vec2(1, 0);
  float r = max(aShape.x, aShape.y) * uDpr + 1.0;
  vec2 corner = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2.0 - 1.0;
  vec2 p = mix(a, b, corner.x * 0.5 + 0.5) + d * corner.x * r + vec2(-d.y, d.x) * corner.y * r;
  vP = p; vEnds = vec4(a, b); vShape = vec4(aShape.xy * uDpr, aShape.zw);
  gl_Position = vec4(p.x / uRes.x * 2.0 - 1.0, 1.0 - p.y / uRes.y * 2.0, 0, 1);
}`
const NEARLINE_F = `#version 300 es
precision highp float;
in vec2 vP; flat in vec4 vEnds; flat in vec4 vShape; out vec4 o;
void main() {
  vec2 ab = vEnds.zw - vEnds.xy; float t = clamp(dot(vP - vEnds.xy, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0);
  float near = clamp(1.0 - distance(vP, vEnds.xy + ab * t) / mix(vShape.x, vShape.y, t), 0.0, 1.0);
  o = vec4(near, near * mix(vShape.z, vShape.w, t), 0.0, 1.0);
}`
const GLOW_V = `#version 300 es
out vec2 vUv; void main() { vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0); vUv = p * 0.5 + 0.5; gl_Position = vec4(p, 0, 1); }`
const GLOW_F = `#version 300 es
precision highp float; in vec2 vUv; uniform sampler2D uNearLine; uniform vec3 uHot; uniform float uAlpha; out vec4 o;
void main() {
  vec2 q = texture(uNearLine, vUv).rg; if (q.r <= 0.003) discard;
  float seen = clamp(q.g / q.r, 0.0, 1.0), core = smoothstep(0.66, 0.76, q.r), glow = pow(q.r, 2.1) * 0.85;
  float a = max(core * mix(0.62, 1.0, seen), glow * mix(0.55, 1.0, seen)) * uAlpha;
  o = vec4(mix(uHot, mix(vec3(1.0, 0.72, 0.85), vec3(1.0, 0.96, 0.98), seen), core) * a, a);
}`

type Buffers = { tex: WebGLTexture; lines: WebGLVertexArrayObject; lineCount: number; dots: WebGLVertexArrayObject; dotCount: number; lineBufs: WebGLBuffer[]; dotBufs: WebGLBuffer[]; focus: Uint8Array | null }
const PIECES = 8, AROUND = 512, OUT = 150

export class GlPainter implements Painter {
  readonly relief = 1
  private gl: WebGL2RenderingContext
  private cache = new Map<Layout, Buffers>()
  private cloud; private line; private ruler; private nearline; private glow
  private grid: WebGLVertexArrayObject; private empty: WebGLVertexArrayObject; private strip: WebGLVertexArrayObject; private stripBuf: WebGLBuffer
  private fbo: WebGLFramebuffer; private lineTex: WebGLTexture; private fboSize = [0, 0]
  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: true, depth: true, powerPreference: 'high-performance' })
    if (!gl) throw new Error('webgl2 unavailable')
    this.gl = gl
    this.cloud = this.program(CLOUD_V, CLOUD_F); this.line = this.program(LINE_V, LINE_F); this.ruler = this.program(RULER_V, RULER_F)
    this.nearline = this.program(NEARLINE_V, NEARLINE_F); this.glow = this.program(GLOW_V, GLOW_F)
    this.empty = gl.createVertexArray()!
    this.grid = gl.createVertexArray()!; gl.bindVertexArray(this.grid)
    const at = new Float32Array((AROUND + 1) * (OUT + 1) * 2), idx = new Uint32Array(AROUND * OUT * 6)
    let k = 0
    for (let j = 0; j <= OUT; j++) for (let i = 0; i <= AROUND; i++) { at[k++] = i / AROUND; at[k++] = j / OUT }
    k = 0
    for (let j = 0; j < OUT; j++) for (let i = 0; i < AROUND; i++) { const a = j * (AROUND + 1) + i, b = a + AROUND + 1; idx.set([a, b, a + 1, a + 1, b, b + 1], k); k += 6 }
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, at, gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW)
    this.strip = gl.createVertexArray()!; this.stripBuf = gl.createBuffer()!
    gl.bindVertexArray(this.strip); gl.bindBuffer(gl.ARRAY_BUFFER, this.stripBuf)
    for (const i of [0, 1]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 32, i * 16); gl.vertexAttribDivisor(i, 1) }
    gl.bindVertexArray(null)
    this.fbo = gl.createFramebuffer()!; this.lineTex = gl.createTexture()!
  }
  private program(v: string, f: string) {
    const gl = this.gl, p = gl.createProgram()!
    for (const [type, src] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]] as const) {
      const s = gl.createShader(type)!
      gl.shaderSource(s, src); gl.compileShader(s)
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader')
      gl.attachShader(p, s)
    }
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
    return { vao, bufs: [buf, focus] }
  }
  private prepare(l: Layout): Buffers {
    const hit = this.cache.get(l); if (hit) return hit
    if (this.cache.size > 4) for (const [k, b] of this.cache) { this.free(b); this.cache.delete(k); break }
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
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, BINS, l.rows, 0, gl.RED, gl.FLOAT, l.log)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    const a = this.vao(new Float32Array(lines), lines.length / 4), b = this.vao(new Float32Array(dots), n)
    const made: Buffers = { tex, lines: a.vao, lineCount: lines.length / 4, lineBufs: a.bufs, dots: b.vao, dotCount: n, dotBufs: b.bufs, focus: null }
    this.cache.set(l, made)
    return made
  }
  private free(b: Buffers) {
    const gl = this.gl
    gl.deleteTexture(b.tex); gl.deleteVertexArray(b.lines); gl.deleteVertexArray(b.dots); for (const x of [...b.lineBufs, ...b.dotBufs]) gl.deleteBuffer(x)
  }
  private refocus(l: Layout, b: Buffers, focus: Uint8Array | null) {
    if (b.focus === focus) return
    b.focus = focus
    if (!focus) return
    const gl = this.gl, line = new Uint8Array(b.lineCount)
    let k = 0
    for (let i = 0; i < b.dotCount; i++) if (l.parent[i] >= 0) { line.fill(focus[i], k, k + PIECES * 2); k += PIECES * 2 }
    gl.bindBuffer(gl.ARRAY_BUFFER, b.lineBufs[1]); gl.bufferData(gl.ARRAY_BUFFER, line, gl.DYNAMIC_DRAW)
    gl.bindBuffer(gl.ARRAY_BUFFER, b.dotBufs[1]); gl.bufferData(gl.ARRAY_BUFFER, focus, gl.DYNAMIC_DRAW)
  }
  draw(scenes: Scene[], w: number, h: number, dpr: number) {
    const gl = this.gl, W = Math.round(w * dpr), H = Math.round(h * dpr), hot = rgb(HOT)
    if (gl.canvas.width !== W || gl.canvas.height !== H) { gl.canvas.width = W; gl.canvas.height = H }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H); gl.disable(gl.SCISSOR_TEST); gl.depthMask(true); gl.colorMask(true, true, true, true)
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    for (const s of scenes) {
      if (s.alpha < 0.01) continue
      const b = this.prepare(s.layout), l = s.layout, m = matrix(s.cam, s.rect)
      this.refocus(l, b, s.focus)
      const far = 1 + 3.6 / s.cam.dist, A = (far + NEAR) / (far - NEAR), B = (-2 * far * NEAR) / (far - NEAR)
      const mat = [0, 1, 2, 3].flatMap((i) => [(2 * m.x[i]) / w - m.w[i], m.w[i] - (2 * m.y[i]) / h, A * m.w[i] + (i === 3 ? B : 0), m.w[i]])
      gl.disable(gl.SCISSOR_TEST); gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT)
      if (s.clip) { gl.enable(gl.SCISSOR_TEST); gl.scissor(Math.round(s.clip.x * dpr), Math.round((h - s.clip.y - s.clip.h) * dpr), Math.round(s.clip.w * dpr), Math.round(s.clip.h * dpr)) }
      gl.enable(gl.BLEND); gl.blendEquation(gl.FUNC_ADD); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthFunc(gl.LEQUAL)
      const common = (u: (n: string) => WebGLUniformLocation) => {
        gl.uniformMatrix4fv(u('uMat'), false, mat); gl.uniform1f(u('uMax'), l.maxDepth); gl.uniform1f(u('uRows'), l.rows); gl.uniform1f(u('uFront'), s.front)
        gl.uniform1f(u('uPeak'), Math.log10(1 + s.peak) * 1.0001); gl.uniform1f(u('uDepth'), l.ex.depth); gl.uniform1i(u('uDensity'), 0); gl.uniform1f(u('uAlpha'), s.alpha); gl.uniform1f(u('uGrey'), s.grey ? 1 : 0)
      }
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, b.tex)

      // The ruler lies on the ground: one ring every five steps, and the dashed edge where a stopped search ended.
      const ruler = () => {
        const { p, u } = this.ruler
        gl.useProgram(p); gl.bindVertexArray(this.empty); gl.uniformMatrix4fv(u('uMat'), false, mat); gl.disable(gl.DEPTH_TEST)
        const at = (d: number) => Math.pow(d / l.maxDepth, 0.82)
        for (let d = 5; d <= l.maxDepth + 0.5; d += 5) { gl.uniform1f(u('uRadius'), at(d)); gl.uniform4f(u('uColour'), 0.66, 0.76, 0.9, 0.24 * s.alpha); gl.drawArrays(gl.LINE_LOOP, 0, 256) }
        if (s.cut && s.front > l.ex.depth) for (const k of [0, 0.006, 0.012]) { gl.uniform1f(u('uRadius'), at(l.ex.depth + 0.6) + k); gl.uniform4f(u('uColour'), 0.96, 0.8, 0.48, 0.95 * s.alpha); gl.drawArrays(gl.LINES, 0, 256) }
      }
      if (s.cam.tilt >= 0) ruler()

      // Storm: depth first, then colour only where it is the nearest sheet. So nothing has to be sorted.
      {
        const { p, u } = this.cloud, { right, up, back } = axes(s.cam)
        gl.useProgram(p); gl.bindVertexArray(this.grid); common(u); gl.enable(gl.DEPTH_TEST)
        gl.uniform1f(u('uSpan'), Math.max(0.01, Math.min(l.ex.depth + 0.6, s.front + 0.7))); gl.uniform3fv(u('uScale'), SCALE.flatMap(rgb)); gl.uniform1f(u('uDim'), s.path ? s.path.fade : s.focus ? 0.8 : 0)
        const light = right.map((v, i) => -0.55 * v + 0.62 * up[i] + 0.56 * back[i]); gl.uniform1i(u('uUpright'), 0); gl.uniform3f(u('uLight'), light[0], light[1], light[2])
        gl.colorMask(false, false, false, false); gl.drawElements(gl.TRIANGLES, AROUND * OUT * 6, gl.UNSIGNED_INT, 0)
        gl.colorMask(true, true, true, true); gl.depthMask(false); gl.drawElements(gl.TRIANGLES, AROUND * OUT * 6, gl.UNSIGNED_INT, 0)
      }
      if (b.dotCount) {
        const { p, u } = this.line
        gl.useProgram(p); common(u); gl.uniform1f(u('uNearA'), A); gl.uniform1f(u('uNearB'), B); gl.uniform1f(u('uDpr'), dpr)
        gl.uniform1f(u('uHasFocus'), s.focus ? 1 : 0); gl.uniform3fv(u('uHot'), hot); gl.uniform1f(u('uAlpha'), s.alpha * s.dots)
        gl.uniform1f(u('uPoint'), 0); gl.bindVertexArray(b.lines); gl.drawArrays(gl.LINES, 0, b.lineCount)
        gl.uniform1f(u('uPoint'), 1); gl.uniform1f(u('uSize'), dotSize(s)); gl.bindVertexArray(b.dots); gl.drawArrays(gl.POINTS, 0, b.dotCount)
      }
      if (s.cam.tilt < 0) ruler()
      if (s.path) this.ribbon(s, m, W, H, dpr, hot)
    }
    gl.disable(gl.SCISSOR_TEST)
  }
  private ribbon(s: Scene, m: Mat, W: number, H: number, dpr: number, hot: number[]) {
    const gl = this.gl, line = litPoints(s.path!.points, s.path!.seen, s.path!.head, m, s.path!.back), width = ribbonWidth(line)
    const data: number[] = []
    for (let i = 0; i + 1 < line.length; i++) {
      const a = line[i], b = line[i + 1]; if (a[2] < NEAR * 2 || b[2] < NEAR * 2) continue
      const near = (q: number[]) => width * Math.min(2, Math.max(0.6, Math.pow(1 / q[2], 0.6)))
      data.push(a[0], a[1], b[0], b[1], near(a), near(b), a[3], b[3])
    }
    if (!data.length) return
    if (this.fboSize[0] !== W || this.fboSize[1] !== H) {
      gl.bindTexture(gl.TEXTURE_2D, this.lineTex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
      for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR)
      for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE)
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.lineTex, 0)
      this.fboSize = [W, H]
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo); gl.disable(gl.DEPTH_TEST); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT)
    gl.blendEquation(gl.MAX); gl.blendFunc(gl.ONE, gl.ONE)
    gl.useProgram(this.nearline.p); gl.bindVertexArray(this.strip); gl.bindBuffer(gl.ARRAY_BUFFER, this.stripBuf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.DYNAMIC_DRAW)
    gl.uniform2f(this.nearline.u('uRes'), W, H); gl.uniform1f(this.nearline.u('uDpr'), dpr)
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, data.length / 8)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.blendEquation(gl.FUNC_ADD); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.useProgram(this.glow.p); gl.bindVertexArray(this.empty); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.lineTex)
    gl.uniform1i(this.glow.u('uNearLine'), 0); gl.uniform3fv(this.glow.u('uHot'), hot); gl.uniform1f(this.glow.u('uAlpha'), s.alpha * s.path!.fade)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }
  dispose() { this.cache.forEach((b) => this.free(b)); this.cache.clear(); this.gl.getExtension('WEBGL_lose_context')?.loseContext() }
}

export const dotSize = (s: Scene) => 2.4 * Math.sqrt(3.2 / s.cam.dist) * Math.max(0.55, Math.min(1.3, Math.min(s.rect.w, s.rect.h) / 620))

/** Screen x, y, view distance and visibility along the lit path up to `head` steps, or from there to its end. */
export function litPoints(points: Float32Array, seen: Float32Array, head: number, m: Mat, back = false): [number, number, number, number][] {
  const n = Math.min(points.length / 3 - 1, head * SEG), out: [number, number, number, number][] = []
  const at = (i: number): [number, number, number] => [points[i * 3], points[i * 3 + 1], points[i * 3 + 2]]
  if (back) { for (let i = Math.max(0, Math.round(n)); i < points.length / 3; i++) out.push([...project(m, at(i)), seen[i] ?? 1]); return out }
  const whole = Math.floor(n), f = n - whole
  for (let i = 0; i <= whole; i++) out.push([...project(m, at(i)), seen[i] ?? 1])
  if (f > 0.01 && whole + 1 < points.length / 3) { const a = at(whole), b = at(whole + 1); out.push([...project(m, [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]), seen[whole] ?? 1]) }
  return out
}
/** Half the width of the glow. Thinner when the whole path is small on screen, so it never becomes a blob. */
export function ribbonWidth(line: number[][]): number {
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9
  for (const [x, y, w] of line) if (w > NEAR * 2) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y) }
  return Math.max(4.5, Math.min(13, Math.hypot(x1 - x0, y1 - y0) * 0.05))
}
