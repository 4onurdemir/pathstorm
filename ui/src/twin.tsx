/** Steps in two columns, side by side, with the buttons that go through them. Used by every page that tells an order of events. */
import type { ComponentChildren } from 'preact'
import { useEffect, useRef } from 'preact/hooks'
import { Left, Right } from './Icons.tsx'
import { usePlay } from './play.ts'

export type PlayWords = { play: string; pause: string; back: string; next: string; pieces: string; step: (n: number, of: number) => string }
/** One step. Without `right` there is one column. `mark`: a class for the row. */
export type TwinRow = { left?: ComponentChildren; right?: ComponentChildren; mark?: string }

/** `at`: the step on show; the last one when nobody has chosen. */
export function Twin({ heads, rows, single, at, onStep, t }: { heads: ComponentChildren; rows: TwinRow[]; single?: boolean; at?: number; onStep: (n: number) => void; t: PlayWords }) {
  const n = rows.length, here = Math.min(at ?? n, n), list = useRef<HTMLOListElement>(null), first = useRef(true)
  const { play, step, toggle } = usePlay({ at: here, n, onStep, pace: 1100 })
  // A long order is higher than the window: the step on show stays in sight, but the page does not jump when it opens.
  useEffect(() => { if (first.current) { first.current = false; return } list.current?.querySelector('.now')?.scrollIntoView({ block: 'nearest' }) }, [here])
  return <div class={`twin${single ? ' single' : ''}`}>
    <div class="twin-heads"><span />{heads}</div>
    <ol ref={list}>{rows.map((r, i) => <li key={i} class={`${i + 1 > here ? 'later' : i + 1 === here ? 'now' : ''}${r.mark ? ` ${r.mark}` : ''}`}><button type="button" onClick={() => step(i + 1)} aria-current={i + 1 === here ? 'step' : undefined}><span class="num">{i + 1}</span>{r.left}{r.right}</button></li>)}</ol>
    <div class="controls"><button type="button" class="main" onClick={toggle}>{play ? t.pause : t.play}</button><button type="button" class="icon" onClick={() => step(here - 1)} disabled={here <= 0} aria-label={t.back}><Left /></button><button type="button" class="icon" onClick={() => step(here + 1)} disabled={here >= n} aria-label={t.next}><Right /></button>
      <input type="range" min={0} max={n} value={here} aria-label={t.pieces} aria-valuetext={t.step(here, n)} onInput={(e) => step(+(e.target as HTMLInputElement).value)} /><span class="where">{t.step(here, n)}</span></div>
  </div>
}
