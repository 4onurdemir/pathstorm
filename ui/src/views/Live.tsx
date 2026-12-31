import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import type { Exploration, MapDoc, PhaseName, RunEvent } from '../types.ts'
import { useT } from '../i18n/index.ts'
import { follow } from '../api.ts'
import { layout } from '../storm/layout.ts'
import { StormView } from '../storm/view.ts'
import { attach } from '../storm/hands.ts'
import { Mark, Written } from '../parts.tsx'

type State = { layers: number[]; bad: number[]; exact: boolean; states: number; edges: number; depth: number; phase: PhaseName | null; done: PhaseName[]; found: { ruleId: string; length: number }[]; finished: boolean }
const zero: State = { layers: [1], bad: [], exact: false, states: 0, edges: 0, depth: 0, phase: null, done: [], found: [], finished: false }

/** Each progress message says how many situations exist so far and how deep the search is. New ones are booked to that depth. */
function take(s: State, e: RunEvent): State {
  if (e.t === 'progress') {
    if (e.layers) {
      // Finished rings are exact. Whatever is left over belongs to the ring that is still growing.
      const layers = e.layers.map((l) => l.states), left = e.states - layers.reduce((a, b) => a + b, 0)
      if (left > 0) layers.push(left)
      return { ...s, layers, bad: e.layers.map((l) => l.bad), exact: true, states: e.states, edges: e.edges, depth: Math.max(0, layers.length - 1) }
    }
    // A second search (after a fix) starts counting again.
    const fresh = e.states < s.states, layers = fresh ? [1] : [...s.layers]
    for (let d = layers.length; d <= e.depth; d++) layers[d] = 0
    layers[e.depth] += Math.max(0, e.states - (fresh ? 0 : s.states))
    return { ...s, layers, bad: [], exact: false, states: e.states, edges: e.edges, depth: e.depth }
  }
  if (e.t === 'phase') return { ...s, phase: e.name, done: s.phase && !s.done.includes(s.phase) ? [...s.done, s.phase] : s.done }
  if (e.t === 'found') return s.found.some((f) => f.ruleId === e.ruleId) ? s : { ...s, found: [...s.found, e] }
  if (e.t === 'finished') return { ...s, finished: true, done: s.phase ? [...s.done, s.phase] : s.done, phase: null }
  return s
}

export function Live({ id, map, interrupted, onFinished }: { id: string; map: MapDoc | null; interrupted: boolean; onFinished: () => void }) {
  const t = useT(), [s, set] = useState(zero), [up, setUp] = useState(true)
  const host = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), view = useRef<StormView | null>(null)
  useEffect(() => { set(zero); return follow(id, { event: (e) => set((x) => take(x, e)), link: setUp, end: () => { if (!interrupted) onFinished() } }) }, [id, interrupted])
  useEffect(() => { const v = new StormView(canvas.current!, host.current!, () => {}); view.current = v; const off = attach(canvas.current!, () => view.current, { inPage: () => matchMedia('(max-width: 900px)').matches, arrowsTaken: () => false, onUse: () => {}, onTap: () => {}, onHover: () => {} }); return () => { off(); v.dispose() } }, [])
  const l = useMemo(() => {
    const ex = { variant: 'before', depth: s.depth, states: s.states, layers: s.layers.map((states, depth) => ({ depth, states, bad: s.bad[depth] ?? 0 })), sample: { nodes: [], total: 0 } } as unknown as Exploration
    return layout(ex, Math.max(12, Math.ceil(s.depth / 0.8)))
  }, [s.layers])
  useEffect(() => { view.current?.setLayouts([{ side: 'before', layout: l, grey: false, cut: true }]) }, [l])
  const order: PhaseName[] = ['explore', 'safeguards', 'assumptions', 'bind', 'prove', 'fix', 'recheck', 'report']
  const rule = (rid: string) => { const r = map?.rules.find((x) => x.id === rid); return r?.harm ?? r?.text ?? (rid === 'stuck' ? t.bug.fromStuck : rid) }
  return <div class="run split-live">
    <main class="sheet"><Written language={map?.language} />
      <h1>{interrupted ? t.live.interrupted : t.live.title}</h1>
      <p class="lead">{interrupted ? t.live.interruptedBody : t.live.partial}</p>
      {!up && !interrupted && <p class="warn" role="status">{t.live.lost}</p>}
      <div class="live-count"><strong>{t.n(s.states)}</strong><span>{t.live.states}</span></div>
      <dl class="sizes"><div><dt>{t.live.edges}</dt><dd>{t.n(s.edges)}</dd></div><div><dt>{t.live.depth}</dt><dd>{t.n(s.depth)}</dd></div>{s.exact && <div><dt>{t.live.bad}</dt><dd>{t.n(s.bad.reduce((a, b) => a + b, 0))}</dd></div>}</dl>
      {!!s.found.length && <ul class="harms flat">{s.found.map((f) => <li key={f.ruleId}><Mark kind="possible" /><span>{t.live.found(rule(f.ruleId), f.length)}</span></li>)}</ul>}
      <ol class="phases">{order.filter((p) => s.done.includes(p) || s.phase === p).map((p) => <li key={p} aria-current={s.phase === p && !interrupted ? 'step' : undefined}>{t.live.phases[p]}</li>)}
        {!s.phase && !s.done.length && <li>{t.live.waiting}</li>}</ol>
      {map && <section class="gaps"><h2>{t.overview.unchecked}</h2><ul>{map.notCovered.map((x) => <li key={x}>{x}</li>)}{!map.notCovered.length && <li>{t.unchecked.nothingListed}</li>}</ul></section>}
    </main>
    <div class="plate" ref={host}><canvas ref={canvas} role="img" tabIndex={0} aria-label={`${t.plate.canvas(t.plate.situations(s.states))}. ${t.hands.keys}`} /><div class="legend"><p>{s.exact ? t.live.exactNote : t.live.note}</p></div></div>
  </div>
}
