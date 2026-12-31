/** Turns pointer, wheel, touch and keys into camera moves. Knows nothing about the page around it. */
import type { StormView } from './view.ts'

export type Rules = {
  /** The storm sits inside a page that scrolls: one finger up or down and a plain wheel belong to the page. */
  inPage: () => boolean
  /** Arrow keys belong to something else right now, for example the step player. */
  arrowsTaken: () => boolean
  onUse: () => void                                  // the view was turned, moved or zoomed
  onTap: (x: number, y: number, touch: boolean) => void
  onHover: (at: { x: number; y: number } | null) => void
}
const typing = (e: Event) => !!(e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable]')

export function attach(el: HTMLCanvasElement, view: () => StormView | null, rules: Rules): () => void {
  const down = new Map<number, { x: number; y: number }>()
  let start = { x: 0, y: 0, at: 0 }, moved = false, speed = { x: 0, y: 0, at: 0 }, mode: 'turn' | 'move' = 'turn'
  const place = (e: { clientX: number; clientY: number }) => { const r = el.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top } }
  const pair = () => { const [a, b] = [...down.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.max(8, Math.hypot(a.x - b.x, a.y - b.y)), a: Math.atan2(b.y - a.y, b.x - a.x) } }

  const pointerdown = (e: PointerEvent) => {
    const p = place(e)
    down.set(e.pointerId, p); el.setPointerCapture(e.pointerId)
    if (down.size === 1) { start = { ...p, at: e.timeStamp }; moved = false; speed = { x: 0, y: 0, at: e.timeStamp }; mode = e.button === 2 || e.button === 1 || e.shiftKey ? 'move' : 'turn' } else moved = true
    if (e.button === 1) e.preventDefault()
    view()?.grab(); if (e.pointerType === 'mouse') el.focus({ preventScroll: true })
  }
  const pointermove = (e: PointerEvent) => {
    const p = place(e), old = down.get(e.pointerId), v = view()
    if (!old || !v) { if (e.pointerType === 'mouse') rules.onHover(p); return }
    if (!moved) { if (Math.hypot(p.x - start.x, p.y - start.y) < 4) return; moved = true; rules.onHover(null) }
    if (down.size === 2) {
      const a = pair(); down.set(e.pointerId, p); const b = pair()
      v.zoom(b.d / a.d, b.x, b.y); v.move(b.x - a.x, b.y - a.y, b.x, b.y)
      const twist = b.a - a.a; if (Math.abs(twist) < 0.5) v.turn(twist / 0.0072, 0)
      rules.onUse(); return
    }
    down.set(e.pointerId, p)
    const dx = p.x - old.x, dy = p.y - old.y, dt = Math.max(1, e.timeStamp - speed.at), k = Math.min(1, dt / 60)
    speed = { x: speed.x * (1 - k) + ((dx * 1000) / dt) * k, y: speed.y * (1 - k) + ((dy * 1000) / dt) * k, at: e.timeStamp }
    if (mode === 'move') v.move(dx, dy, p.x, p.y); else v.turn(dx, dy)
    rules.onUse()
  }
  const end = (e: PointerEvent) => {
    if (!down.delete(e.pointerId)) return
    if (down.size) return
    const rested = e.timeStamp - speed.at > 90 || e.type === 'pointercancel' || mode === 'move' || !moved
    view()?.release(rested ? 0 : speed.x, rested ? 0 : speed.y)
    if (!moved && e.type === 'pointerup' && e.timeStamp - start.at < 600 && e.button === 0) rules.onTap(start.x, start.y, e.pointerType !== 'mouse')
  }
  const wheel = (e: WheelEvent) => {
    if (rules.inPage() && !e.ctrlKey && document.activeElement !== el) return
    e.preventDefault()
    const p = place(e), dy = Math.max(-240, Math.min(240, e.deltaY * (e.deltaMode ? 18 : 1)))
    view()?.zoom(Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0022)), p.x, p.y); rules.onHover(null); rules.onUse()
  }
  const touchmove = (e: TouchEvent) => { if (e.touches.length > 1 && e.cancelable) e.preventDefault() }
  const key = (e: KeyboardEvent) => {
    const v = view()
    if (!v || typing(e) || e.metaKey || e.ctrlKey || e.altKey || document.querySelector('dialog[open]')) return
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key, arrows = document.activeElement === el && !rules.arrowsTaken()
    const dir: Record<string, [number, number]> = { a: [-1, 0], d: [1, 0], w: [0, 1], s: [0, -1], ...(arrows ? { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] } : {}) }
    if (dir[k]) { const [x, y] = dir[k]; if (e.shiftKey) v.move(-x * 48, y * 48); else v.turn(x * 24, y * 20) }
    else if (k === '+' || k === '=') v.zoom(1.25)
    else if (k === '-') v.zoom(0.8)
    else if (k === '0' || k === 'r') v.reset()
    else return
    e.preventDefault(); rules.onHover(null); rules.onUse()
  }
  const back = () => view()?.reset()
  const leave = () => rules.onHover(null)
  const menu = (e: Event) => e.preventDefault()
  el.addEventListener('pointerdown', pointerdown); el.addEventListener('pointermove', pointermove); el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end)
  el.addEventListener('pointerleave', leave); el.addEventListener('wheel', wheel, { passive: false }); el.addEventListener('touchmove', touchmove, { passive: false })
  el.addEventListener('dblclick', back); el.addEventListener('contextmenu', menu); addEventListener('keydown', key)
  return () => {
    el.removeEventListener('pointerdown', pointerdown); el.removeEventListener('pointermove', pointermove); el.removeEventListener('pointerup', end); el.removeEventListener('pointercancel', end)
    el.removeEventListener('pointerleave', leave); el.removeEventListener('wheel', wheel); el.removeEventListener('touchmove', touchmove)
    el.removeEventListener('dblclick', back); el.removeEventListener('contextmenu', menu); removeEventListener('keydown', key)
  }
}
