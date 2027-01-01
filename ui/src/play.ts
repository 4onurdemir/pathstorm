import { useEffect, useRef, useState } from 'preact/hooks'
import { pressPlay } from './moves.ts'
import { typing } from './typing.ts'

/** Going through the steps of an order: buttons, arrow keys, the space key and the clock. `back`: told from the result to its beginning. */
export function usePlay({ at, n, onStep, back = false, pace = 1300, self = false }: { at: number; n: number; onStep: (n: number) => void; back?: boolean; pace?: number; /** Begins by itself, once. */ self?: boolean }) {
  const [play, setPlay] = useState(self && n > 0)
  const go = (k: number) => onStep(Math.max(0, Math.min(n, k)))
  const toggle = () => { const next = pressPlay({ play, at, n, back }); if (next.at !== at) go(next.at); setPlay(next.play) }
  const step = (k: number) => { setPlay(false); go(k) }
  const ref = useRef({ at, step, toggle }); ref.current = { at, step, toggle }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (typing(e) || e.metaKey || e.ctrlKey || e.altKey || document.querySelector('dialog[open]')) return
      const c = ref.current, el = e.target as HTMLElement
      const range = el?.matches?.('input[type=range]')
      if (e.key === 'ArrowRight' && !range) c.step(c.at + 1)
      else if (e.key === 'ArrowLeft' && !range) c.step(c.at - 1)
      else if (e.key === ' ' && !el?.closest?.('button, a, summary')) { e.preventDefault(); c.toggle() }
    }
    addEventListener('keydown', key); return () => removeEventListener('keydown', key)
  }, [])
  useEffect(() => {
    if (!play) return
    if (back ? at <= 0 : at >= n) { setPlay(false); return }
    const id = setTimeout(() => go(at + (back ? -1 : 1)), pace); return () => clearTimeout(id)
  }, [play, at])
  return { play, stop: () => setPlay(false), step, toggle }
}
