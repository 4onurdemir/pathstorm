/** The storm plate: one canvas that stays on screen and follows whatever the page is about. */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import type { Exploration, Finding, PathStep, Result, StateView } from './types.ts'
import { useT, duration, value } from './i18n/index.ts'
import { chain, HOT, layout, type Layout, SCALE, trace } from './storm/layout.ts'
import { type Frame, type Shown, type Side, StormView } from './storm/view.ts'
import { actorLabel, ruleText, stepLabel, typing } from './parts.tsx'
import { onlyPlanned, summary, verdictOf } from './judge.ts'

export type Aim =
  | { kind: 'all' }
  | { kind: 'path'; finding?: Finding; ruleId?: string; path: PathStep[]; at: number; side?: Side; start?: StateView }
  | { kind: 'rule'; id: string }
  | { kind: 'step'; id: string }

const CUT_ROOM = 0.78 // a stopped search is drawn smaller, leaving visible room for what was never reached

export function useLayouts(result: Result) {
  return useMemo(() => {
    const { before, after } = summary(result)
    const list = [before, after].filter((x): x is Exploration => !!x)
    const cut = (e: Exploration) => ['PARTIAL', 'SAMPLED'].includes(e.verdict)
    const max = Math.max(1, ...list.map((e) => (cut(e) ? Math.ceil(e.depth / CUT_ROOM) : e.depth)))
    return list.map((ex) => ({ side: ex.variant as Side, layout: layout(ex, max), grey: verdictOf(ex, result).verdict === 'BROKEN_MAP', cut: cut(ex) }))
  }, [result])
}

export function Plate({ result, aim, opening, onDone, onReplay, onStep }: {
  result: Result; aim: Aim; opening: boolean; onDone: () => void; onReplay: () => void; onStep: (n: number) => void
}) {
  const t = useT(), words = useRef(t)
  words.current = t
  const host = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), view = useRef<StormView | null>(null)
  const layouts = useLayouts(result)
  const pair = layouts.length > 1
  const [shown, setShown] = useState<Shown>(pair ? 'both' : layouts[0]?.side ?? 'before')
  const [tip, setTip] = useState<{ x: number; y: number; l: Layout; i: number } | null>(null)
  const [act, setAct] = useState<Frame['act']>(null)
  const [exact, setExact] = useState(false)
  const [head, setHead] = useState(0)
  const els = useRef<Record<string, HTMLElement | null>>({})
  const keep = (k: string) => (el: HTMLElement | null) => { els.current[k] = el }
  const first = layouts[0]

  const shortest = useMemo(() => {
    if (!first) return null
    const { confirmed } = summary(result)
    const shortestOf = (list: Finding[]) => list.filter((f) => f.path.length).sort((a, b) => a.path.length - b.path.length)[0]
    const named = shortestOf(confirmed) ?? shortestOf(result.findings.filter((f) => f.status === 'possible'))
    const rule = named ?? first.layout.ex.rules.filter((r) => r.path?.length).sort((a, b) => a.path!.length - b.path!.length).map((r) => ({ ruleId: r.id, path: r.path! }))[0]
    if (!rule) return null
    const path = rule.path.filter((p) => p.step), idx = trace(first.layout, rule.path, rule.ruleId)
    return idx ? { idx, path, ruleId: rule.ruleId } : null
  }, [result, layouts])

  const target = useMemo(() => {
    if (aim.kind === 'path') {
      const own = layouts.find((x) => x.side === aim.side) ?? first, hit = own && trace(own.layout, aim.path, aim.ruleId)
      return { path: hit ? { side: own.side, idx: hit, head: aim.at, focus: true } : null, focus: null, shown: own?.side ?? 'before', lost: !hit && aim.path.length > 0 }
    }
    if (tip) { const side = layouts.find((x) => x.layout === tip.l)?.side ?? 'before', idx = chain(tip.l, tip.i); return { path: { side, idx, head: idx.length - 1, focus: false }, focus: null, shown, lost: false } }
    if (aim.kind === 'all') return { path: null, focus: null, shown, lost: false }
    const l = first?.layout, nodes = l?.ex.sample.nodes ?? []
    const mask = new Uint8Array(nodes.length)
    nodes.forEach((x, i) => { if (aim.kind === 'rule' ? x.bad.includes(aim.id) : x.step === aim.id) mask[i] = 1 })
    return { path: null, focus: { side: first?.side ?? 'before', mask }, shown: first?.side ?? 'before', lost: false }
  }, [aim, shown, tip, layouts])

  useLayoutEffect(() => {
    let lastAct: Frame['act'] = null, lastHead = -1
    const v = new StormView(canvas.current!, host.current!, (f) => {
      if (f.act !== lastAct) { lastAct = f.act; setAct(f.act) }
      const h = Math.floor(f.head + 0.02); if (h !== lastHead) { lastHead = h; setHead(h) }
      const e = els.current
      const a = f.sides[0]
      if (e.big && a) e.big.textContent = words.current.n(f.act === 'pair' ? a.count : Math.max(1, a.count))
      if (e.second && f.sides[1]) e.second.textContent = words.current.n(f.sides[1].count)
      for (const s of f.sides) {
        const c = e['cap-' + s.side]; if (!c) continue
        c.style.transform = `translate(${s.rect.x + s.rect.w / 2}px, ${s.rect.y + s.rect.h + 2}px) translateX(-50%)`
        c.style.maxWidth = `${s.rect.w}px`; c.style.opacity = String(s.alpha); c.style.visibility = s.alpha < 0.05 ? 'hidden' : 'visible'
      }
      f.marks.forEach((m, i) => { const d = e['m' + i]; if (d) { d.style.transform = `translate(${m[0]}px, ${m[1]}px)`; d.style.opacity = i <= f.head + 0.05 || !f.act ? '1' : '0' } })
      const flag = e.flag, k = Math.min(f.marks.length - 1, h)
      if (flag && f.marks[k]) {
        // On a narrow plate the camera keeps a strip free for the label. Otherwise: next to the dot, in the place that hides the fewest other dots. Never over the legend.
        const [x, y] = f.marks[k], fw = flag.offsetWidth, fh = flag.offsetHeight, foot = host.current?.querySelector<HTMLElement>('.legend')?.offsetHeight ?? 0
        const spots = [[x + 24, y - 20], [x - 24 - fw, y - 20], [x - fw / 2, y - fh - 20], [x - fw / 2, y + 20], [8, f.h], [8, 52], [f.w, 52]]
          .map(([a, b]) => [Math.max(8, Math.min(f.w - fw - 8, a)), Math.max(8, Math.min(f.h - foot - fh - 8, b))])
        const hidden = ([a, b]: number[]) => f.marks.reduce((sum, [p, q], i) => sum + (p > a - 12 && p < a + fw + 12 && q > b - 12 && q < b + fh + 12 ? (i === k ? 9 : 1) : 0), 0)
        const [fx, fy] = spots.reduce((best, s) => (hidden(s) < hidden(best) ? s : best))
        const strip = f.strip
        flag.style.transform = strip === null ? `translate(${fx}px, ${fy}px)` : `translate(${(f.w - fw) / 2}px, ${strip}px)`
      }
    })
    view.current = v
    ;(window as unknown as { __storm: StormView }).__storm = v
    return () => v.dispose()
  }, [])
  useLayoutEffect(() => { view.current?.setLayouts(layouts) }, [layouts])
  useLayoutEffect(() => { view.current?.setTarget(target) }, [target, t, exact])

  useEffect(() => {
    if (!opening) return
    setTip(null)
    let live = true
    void view.current?.play(shortest?.idx ?? null).then(() => live && onDone())
    const skip = (e: Event) => { if (e instanceof KeyboardEvent && (e.metaKey || e.ctrlKey || e.altKey || e.key === 'Shift')) return; e.preventDefault(); e.stopImmediatePropagation(); view.current?.stop() }
    addEventListener('keydown', skip, true); addEventListener('click', skip, true)
    return () => { live = false; removeEventListener('keydown', skip, true); removeEventListener('click', skip, true); view.current?.stop() }
  }, [opening])

  useEffect(() => {
    if (!tip) return
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !typing(e)) setTip(null) }
    addEventListener('keydown', esc); return () => removeEventListener('keydown', esc)
  }, [tip])

  const hover = (e: PointerEvent) => {
    if (opening || aim.kind === 'path') return
    const box = canvas.current!.getBoundingClientRect(), hit = view.current?.pick(e.clientX - box.left, e.clientY - box.top)
    if (!hit) { if (tip) setTip(null); return }
    const l = layouts.find((x) => x.side === hit.side)!.layout
    if (tip?.i !== hit.i || tip.l !== l) setTip({ x: hit.x, y: hit.y, l, i: hit.i })
  }

  const ex = first?.layout.ex
  const peak = Math.max(1, ...layouts.map((x) => x.layout.peak))
  const lit = opening ? shortest?.path : aim.kind === 'path' ? aim.path.filter((p) => p.step) : null
  const marks = lit && (opening || !target.lost) ? lit : null
  const now = marks && head > 0 ? marks[Math.min(head, marks.length) - 1] : null
  const startState = aim.kind === 'path' ? aim.path[0]?.step === '' ? aim.path[0].state : aim.start : undefined
  const nodeTip = tip && tip.l.ex.sample.nodes[tip.i]
  const caption = (e: Exploration) => !pair ? t.plate.only : e.variant === 'after' && onlyPlanned(result) ? t.plate.planned : t.plate[e.variant]
  const alt = layouts.map((x) => `${caption(x.layout.ex)}, ${t.plate.situations(x.layout.ex.states)}, ${t.plate.broke(badCount(x.layout.ex))}`).join('. ')

  return <div class={`plate${opening ? ' opening' : ''}`} ref={host} data-act={act ?? ''}>
    <canvas ref={canvas} role="img" aria-label={t.plate.canvas(alt)} onPointerMove={hover} onPointerLeave={() => setTip(null)} />
    {marks && act !== 'pair' && <div class="marks">
      {[null, ...marks].map((m, i) => opening
        ? <i class="dot" key={i} ref={keep('m' + i)} />
        : <button class={`dot${i === head ? ' now' : ''}`} key={i} ref={keep('m' + i)} onClick={() => onStep(i)} aria-label={m ? `${i}. ${m.label}` : t.bug.start}>{i || ''}</button>)}
      {now && <p class="flag" ref={keep('flag')}><b>{actorLabel(result, now.actor)}</b>{now.label}{!opening && now.changed.slice(0, 4).map((k) => { const was = (head > 1 ? marks![head - 2].state : startState)?.[k]
        return <span class="delta" key={k}>{k}: {was !== undefined && <><s>{value(was, t)}</s> </>}<b>{value(now.state[k], t)}</b></span> })}</p>}
    </div>}

    {opening && ex ? <div class="title-card" aria-live="off">
      {act !== 'pair' && <div class={`count${act === 'dive' || act === 'steps' ? ' small' : ''}`}><strong ref={keep('big')}>1</strong><span>{t.opening.reached}</span>{act !== 'grow' && act && <span class="tried">{t.opening.tried(t.n(ex.edges))}</span>}</div>}
      {(act === 'dive' || act === 'steps') && shortest && <div class="verse"><p>{t.opening.shortest(shortest.path.length)}</p><p class="rule">{ruleText(result, shortest.ruleId)}</p></div>}
      {act === 'pair' && <div class="twins">
        <div><strong>{t.n(ex.states)}</strong><span>{t.plate.before}</span><span class="hot">{t.plate.broke(badCount(ex))}</span></div>
        <div><strong ref={keep('second')}>0</strong><span>{onlyPlanned(result) ? t.opening.againPlanned : t.opening.again}</span></div>
      </div>}
      <p class="replay-line">{t.opening.replay(duration(ex.elapsedMs, t))}</p>
      <button class="skip" type="button">{t.opening.skip}</button>
    </div> : <>
      {aim.kind !== 'path' && layouts.map(({ layout: l, side, grey, cut }) => <p class="caption" key={side} ref={keep('cap-' + side)}>
        <b>{caption(l.ex)}</b> <span>{t.plate.situations(l.ex.states)}</span>{' '}
        <span class={badCount(l.ex) && !grey ? 'hot' : ''}>{grey ? t.plate.brokenNote : cut ? t.plate.stopped : t.plate.broke(badCount(l.ex))}</span>
      </p>)}
      <div class="plate-tools">
        {aim.kind === 'path' && ex && <span class="now-showing">{caption(layouts.find((x) => x.side === target.shown)?.layout.ex ?? ex)}</span>}
        {pair && aim.kind === 'all' && <div class="switch" role="group" aria-label={t.plate.show}>
          {(['both', 'before', 'after'] as const).map((k) => <button key={k} type="button" aria-pressed={shown === k} onClick={() => setShown(k)}>{k === 'both' ? t.plate.both : t.changes[k]}</button>)}
        </div>}
        <button type="button" class="again" onClick={onReplay}>{t.plate.replay}</button>
      </div>
      {tip && nodeTip && <div class="tip" style={place(tip, host.current!)}>
        <p>{t.plate.tip(nodeTip.depth)}</p>
        {nodeTip.step && <p>{t.plate.tipLast}: <b>{stepLabel(result, nodeTip.step)}</b></p>}
        {nodeTip.bad.map((b) => <p class="hot" key={b}>{t.plate.tipBreaks}: {ruleText(result, b)}</p>)}
      </div>}
      <div class="legend">
        {target.lost && <p>{t.plate.notInSample}</p>}
        <div class="scale"><span>{t.plate.few}</span><Ticks peak={peak} exact={exact} /><span>{t.plate.many}</span><span class="key"><i style={{ background: HOT }} />{t.plate.hot}</span>
          <button type="button" aria-expanded={exact} onClick={() => setExact(!exact)}>{t.plate.exact}</button></div>
        {exact && <p>{t.plate.exactHelp} {t.plate.rings}</p>}
        <p>{t.plate.honest(t.n(layouts.reduce((a, x) => a + x.layout.ex.sample.nodes.length, 0)), t.n(layouts.reduce((a, x) => a + x.layout.ex.states, 0)))}</p>
      </div>
    </>}
  </div>
}
export const badCount = (e: Exploration) => e.layers.reduce((a, l) => a + l.bad, 0)

function Ticks({ peak, exact }: { peak: number; exact: boolean }) {
  const t = useT(), top = Math.log10(1 + peak), n = SCALE.length
  const at = (i: number) => { const v = Math.pow(10, (top * i) / n) - 1; return t.n(Number(v.toPrecision(1))) }
  return <span class="ticks">{SCALE.map((c, i) => <span key={c}><i style={{ background: c }} />{exact && (i % 2 === 1 || i === n - 1) ? <em>{at(i)}</em> : null}</span>)}</span>
}
const place = (tip: { x: number; y: number }, host: HTMLElement) => ({
  ...(tip.x > host.clientWidth / 2 ? { right: `${host.clientWidth - tip.x + 16}px` } : { left: `${tip.x + 16}px` }),
  ...(tip.y > host.clientHeight / 2 ? { bottom: `${host.clientHeight - tip.y + 12}px` } : { top: `${tip.y + 12}px` }),
})
