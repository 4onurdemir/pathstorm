/** The storm plate: one canvas that stays on screen and follows whatever the page is about. */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import type { Exploration, Finding, PathStep, Result, StateView } from './types.ts'
import { useT, duration } from './i18n/index.ts'
import { chain, HOT, layout, type Layout, named, SCALE, trace } from './storm/layout.ts'
import { type Frame, type Shown, type Side, StormView } from './storm/view.ts'
import { attach } from './storm/hands.ts'
import { actorLabel, ruleText, stepLabel, typing } from './parts.tsx'
import { onlyPlanned, summary, verdictOf } from './judge.ts'
import { fieldLabel, fieldValue, knownStates, wrong } from './words.ts'
import { headline } from './views/Overview.tsx'
import { Grow, Home, Minus, Plus, Shrink } from './Icons.tsx'

export type Aim =
  | { kind: 'all'; /** Why no way is lit. */ note?: string }
  | { kind: 'path'; ruleId?: string; path: PathStep[]; nodes?: number[]; at: number; side?: Side; start?: StateView; says: string; goesWrong: boolean; back?: boolean }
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

export function Plate({ result, aim, opening, plain, draft, first: firstShown, onDone, onReplay, onStep }: {
  result: Result; aim: Aim; opening: boolean; /** The user has not agreed to the rules of this run. */ draft?: boolean; /** Beside the list: no counts until somebody asks for them. */ plain?: boolean; first?: Shown; onDone: () => void; onReplay: () => void; onStep: (n: number) => void
}) {
  const t = useT(), words = useRef(t)
  words.current = t
  const host = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), view = useRef<StormView | null>(null)
  const layouts = useLayouts(result)
  const pair = layouts.length > 1
  const [shown, setShown] = useState<Shown>(pair ? firstShown ?? 'both' : layouts[0]?.side ?? 'before')
  const [tip, setTip] = useState<Tip | null>(null), [big, setBig] = useState(false), [free, setFree] = useState(false), [taught, setTaught] = useState(wasTaught)
  const [act, setAct] = useState<Frame['act']>(null)
  const [exact, setExact] = useState(false)
  const [head, setHead] = useState(0)
  const els = useRef<Record<string, HTMLElement | null>>({}), later = useRef(0)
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
    return idx ? { idx, path, ruleId: rule.ruleId, says: named ? wrong(named) : ruleText(result, rule.ruleId) } : null
  }, [result, layouts])

  const target = useMemo(() => {
    if (aim.kind === 'path') {
      const own = layouts.find((x) => x.side === aim.side) ?? first, hit = own && (named(own.layout, aim.nodes, aim.path.filter((p) => p.step).length) ?? trace(own.layout, aim.path, aim.ruleId))
      return { path: hit ? { side: own.side, idx: hit, head: aim.at, focus: true, back: aim.back } : null, focus: null, shown: own?.side ?? 'before', lost: !hit && aim.path.length > 0 }
    }
    const lead = tip && { side: tip.side, idx: chain(tip.l, tip.i) }, path = lead && { ...lead, head: lead.idx.length - 1, focus: false }
    if (aim.kind === 'all') return { path, focus: null, shown, lost: false }
    const l = first?.layout, nodes = l?.ex.sample.nodes ?? []
    const mask = new Uint8Array(nodes.length)
    nodes.forEach((x, i) => { if (aim.kind === 'rule' ? x.bad.includes(aim.id) : x.step === aim.id) mask[i] = 1 })
    return { path, focus: { side: first?.side ?? 'before', mask }, shown: first?.side ?? 'before', lost: false }
  }, [aim, shown, tip, layouts])

  const back = useRef(false); back.current = aim.kind === 'path' && !!aim.back
  useLayoutEffect(() => {
    let lastAct: Frame['act'] = null, lastHead = -1, lastFree = false, spot = -1, spotHead = -1
    const v = new StormView(canvas.current!, host.current!, (f) => {
      if (f.act !== lastAct) { lastAct = f.act; setAct(f.act) }
      if (f.free !== lastFree) { lastFree = f.free; setFree(f.free) }
      const h = back.current ? Math.ceil(f.head - 0.02) : Math.floor(f.head + 0.02); if (h !== lastHead) { lastHead = h; setHead(h) }
      const e = els.current
      const a = f.sides[0]
      if (e.big && a) e.big.textContent = words.current.n(f.act === 'pair' ? a.count : Math.max(1, a.count))
      if (e.second && f.sides[1]) e.second.textContent = words.current.n(f.sides[1].count)
      for (const s of f.sides) {
        const c = e['cap-' + s.side]; if (!c) continue
        c.style.transform = `translate(${s.rect.x + s.rect.w / 2}px, ${s.rect.y + s.rect.h + 2}px) translateX(-50%)`
        c.style.maxWidth = `${s.rect.w === f.w ? f.w - 116 : s.rect.w - 8}px`; c.style.opacity = String(s.alpha); c.style.visibility = s.alpha < 0.05 ? 'hidden' : 'visible'
      }
      f.marks.forEach((m, i) => { const d = e['m' + i]; if (d) { d.style.transform = `translate(${m[0]}px, ${m[1]}px)`; d.style.opacity = m[2] && (back.current ? i >= f.head - 0.05 : i <= f.head + 0.05 || !f.act) ? '1' : '0'; d.style.visibility = m[2] && !(back.current && i < f.head - 0.05) ? 'visible' : 'hidden' } })
      const flag = e.flag, k = Math.min(f.marks.length - 1, h)
      if (flag && f.marks[k]) {
        const roof = (host.current?.querySelector<HTMLElement>('.saying')?.offsetHeight ?? 44) + 12
        // On a narrow plate the camera keeps a strip free for the label. Otherwise: next to the dot, in the place that hides the fewest other dots. Never over the legend.
        const [x, y] = f.marks[k], fw = flag.offsetWidth, fh = flag.offsetHeight, foot = host.current?.querySelector<HTMLElement>('.legend')?.offsetHeight ?? 0
        const spots = [[x + 24, y - 20], [x - 24 - fw, y - 20], [x - fw / 2, y - fh - 20], [x - fw / 2, y + 20], [x + 20, y + 26], [x + 20, y - fh - 26], [x - 20 - fw, y + 26], [x - 20 - fw, y - fh - 26], ...(f.act ? [] : [[8, f.h], [8, roof], [f.w, roof], [f.w, f.h]])]
          .map(([a, b]) => [Math.max(8, Math.min(f.w - fw - (f.w >= 760 ? 58 : 8), a)), Math.max(roof, Math.min(f.h - foot - fh - 8, b))])
        const hidden = ([a, b]: number[]) => f.marks.reduce((sum, [p, q], i) => sum + (p > a - 12 && p < a + fw + 12 && q > b - 12 && q < b + fh + 12 ? (i === k ? 60 : 8) : 0), 0) + f.line.filter(([p, q]) => p > a - 6 && p < a + fw + 6 && q > b - 6 && q < b + fh + 6).length
        // The label stays on its side of the dot unless another place is clearly better; else it would jump to and fro while the camera moves.
        const cost = spots.map(hidden), best = cost.indexOf(Math.min(...cost))
        if (spotHead !== k || spot < 0 || spot >= spots.length || cost[best] < cost[spot] - 12) spot = best
        spotHead = k
        const [fx, fy] = spots[spot]
        const strip = f.strip
        flag.style.transform = strip === null ? `translate(${fx}px, ${fy}px)` : `translate(${(f.w - fw) / 2}px, ${strip}px)`
        flag.style.visibility = 'visible'
      }
    })
    view.current = v
    ;(window as unknown as { __storm: StormView }).__storm = v
    return () => v.dispose()
  }, [])
  useLayoutEffect(() => { view.current?.setLayouts(layouts) }, [layouts])
  useLayoutEffect(() => { view.current?.setTarget(target) }, [target, t, exact, taught])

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

  // Hands on the storm. The latest props are read through a ref, so the listeners are attached once.
  const now$ = useRef({ aim, opening, layouts, tip, big }); now$.current = { aim, opening, layouts, tip, big }
  useEffect(() => {
    const find = (x: number, y: number, fixed: boolean): Tip | null => {
      const hit = view.current?.pick(x, y), l = hit && now$.current.layouts.find((q) => q.side === hit.side)?.layout
      return hit && l ? { x: hit.x, y: hit.y, l, i: hit.i, side: hit.side, fixed } : null
    }
    return attach(canvas.current!, () => (now$.current.opening ? null : view.current), {
      inPage: () => !now$.current.big && matchMedia('(max-width: 900px)').matches,
      arrowsTaken: () => now$.current.aim.kind === 'path',
      onUse: () => { setTaught(true); teach(); if (now$.current.tip && !now$.current.tip.fixed) setTip(null) },
      onTap: (x, y) => { clearTimeout(later.current); setTip(find(x, y, true)) },
      onHover: (at) => {
        const old = now$.current.tip; if (old?.fixed) return
        // Beside a path the step's own label speaks. A second box would cover it, so there a dot answers to a click only.
        const hit = at ? find(at.x, at.y, false) : null, quiet = now$.current.aim.kind === 'path'
        canvas.current!.style.cursor = hit ? 'pointer' : ''
        clearTimeout(later.current)
        if (quiet) return
        if (hit?.i === old?.i && hit?.l === old?.l) return
        later.current = window.setTimeout(() => { if (!now$.current.tip?.fixed) setTip(hit) }, hit ? 70 : 140)
      },
    })
  }, [])
  useEffect(() => { setTip(null) }, [aim.kind, shown, aim.kind === 'path' ? aim.path : null])
  useEffect(() => {
    if (!big) return
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !now$.current.tip && !document.querySelector('dialog[open]')) setBig(false) }
    addEventListener('keydown', esc); return () => removeEventListener('keydown', esc)
  }, [big])
  const use = (f: (v: StormView) => void) => () => { if (view.current) f(view.current); setTaught(true); teach(); setTip(null) }

  const ex = first?.layout.ex
  const peak = Math.max(1, ...layouts.map((x) => x.layout.peak))
  const lit = opening ? shortest?.path : aim.kind === 'path' ? aim.path.filter((p) => p.step) : null
  const marks = lit && (opening || !target.lost) ? lit : null
  // The camera may still be at a step that the new, shorter way does not have.
  const nowAt = marks ? Math.min(head, marks.length) : 0, now = marks && nowAt > 0 ? marks[nowAt - 1] : null
  const startState = aim.kind === 'path' ? aim.path[0]?.step === '' ? aim.path[0].state : aim.start : undefined
  const caption = (e: Exploration) => !pair ? t.plate.only : e.variant === 'after' && onlyPlanned(result) ? t.plate.planned : t.plate[e.variant]
  const alt = layouts.map((x) => `${caption(x.layout.ex)}, ${t.plate.situations(x.layout.ex.states)}, ${t.plate.broke(badCount(x.layout.ex))}`).join('. ')

  const delta = (step: PathStep, was: StateView | undefined, most = 4) => step.changed.slice(0, most).map((k) => <span class="delta" key={k}>{fieldLabel(result.map, k)}: {was?.[k] !== undefined && <><s>{fieldValue(result.map, k, was[k], t)}</s> </>}<b>{fieldValue(result.map, k, step.state[k], t)}</b></span>)
  const own = aim.kind === 'path' ? layouts.find((x) => x.side === target.shown)?.layout.ex ?? ex : undefined
  const story = opening ? headline(result, t) : ''

  return <div class={`plate${opening ? ' opening' : ''}${big ? ' big' : ''}${free ? ' turned' : ''}`} ref={host} data-act={act ?? ''}>
    <canvas ref={canvas} role="img" tabIndex={opening ? -1 : 0} aria-label={`${t.plate.canvas(alt)}. ${t.hands.keys}`} />
    {marks && act !== 'pair' && <div class="marks">
      {[null, ...marks].map((m, i) => opening
        ? <i class="dot" key={i} ref={keep('m' + i)} />
        : <button class={`dot${i === nowAt ? ' now' : ''}`} key={i} ref={keep('m' + i)} onClick={() => onStep(i)} title={m ? `${i}. ${m.label}` : t.bug.start} aria-label={m ? `${i}. ${m.label}` : t.bug.start}>{i || ''}</button>)}
      {now && !tip?.fixed && <p class="flag" ref={keep('flag')}><b>{actorLabel(result, now.actor)}</b>{now.label}{!opening && delta(now, nowAt > 1 ? marks![nowAt - 2].state : startState)}</p>}
    </div>}

    {opening && ex ? <div class="title-card" aria-live="off">
      {act !== 'pair' && <div class={`count${act === 'dive' || act === 'steps' ? ' small' : ''}`}><strong ref={keep('big')}>1</strong><span>{t.opening.reached}</span>{act !== 'grow' && act && <span class="tried">{t.opening.tried(t.n(ex.edges))}</span>}</div>}
      {(act === 'dive' || act === 'steps') && shortest && <div class="verse"><p>{shortest.says}</p><p class="rule">{t.opening.shortest(shortest.path.length)}</p></div>}
      {act === 'pair' && <p class="story">{story}</p>}
      {act === 'pair' && <div class="twins">
        <div><strong>{t.n(ex.states)}</strong><span>{t.plate.before}</span><span class="hot">{t.plate.broke(badCount(ex))}</span></div>
        <div><strong ref={keep('second')}>0</strong><span>{onlyPlanned(result) ? t.opening.againPlanned : t.opening.again}</span><span>{layouts[1] && t.plate.broke(badCount(layouts[1].layout.ex))}</span></div>
      </div>}
      <p class="replay-line">{draft && <b>{t.draft.word}: {t.draft.says} </b>}{t.opening.replay(duration(ex.elapsedMs, t))}</p>
      <button class="skip" type="button">{t.opening.skip}</button>
    </div> : <>
      {aim.kind !== 'path' && layouts.map(({ layout: l, side, grey, cut }) => <p class="caption" key={side} ref={keep('cap-' + side)}>
        <b>{draft && `${t.draft.word}. `}{caption(l.ex)}</b> {!plain && <><span>{t.plate.situations(l.ex.states)}</span>{' '}</>}
        {plain ? (grey || cut) && <span>{grey ? t.plate.brokenNote : t.plate.stopped}</span> : <span class={badCount(l.ex) && !grey ? 'hot' : ''}>{grey ? t.plate.brokenNote : cut ? t.plate.stopped : t.plate.broke(badCount(l.ex))}</span>}
      </p>)}
      <div class="plate-tools">
        {aim.kind === 'path' && own && <p class="saying"><span>{draft && `${t.draft.word}. `}{caption(own)}</span><b class={aim.goesWrong ? 'hot' : ''}>{aim.says}</b></p>}
        {pair && aim.kind === 'all' && <div class="switch" role="group" aria-label={t.plate.show}>
          {(['both', 'before', 'after'] as const).map((k) => <button key={k} type="button" aria-pressed={shown === k} onClick={() => setShown(k)}>{k === 'both' ? t.plate.both : t.changes[k]}</button>)}
        </div>}
        {aim.kind === 'all' && aim.note && <p class="saying"><b>{aim.note}</b></p>}
        {!plain && <button type="button" class="again" onClick={() => { setBig(false); onReplay() }}>{t.plate.replay}</button>}
      </div>
      <div class="hand-tools" role="group" aria-label={t.hands.group}>
        <button type="button" onClick={use((v) => v.zoom(1.5))} aria-label={t.hands.nearer} title={t.hands.nearer}><Plus /></button>
        <button type="button" onClick={use((v) => v.zoom(1 / 1.5))} aria-label={t.hands.farther} title={t.hands.farther}><Minus /></button>
        <button type="button" class="home" onClick={use((v) => v.reset())} aria-label={t.hands.reset} title={t.hands.reset}><Home /></button>
        <button type="button" onClick={() => setBig(!big)} aria-label={big ? t.hands.smaller : t.hands.bigger} title={big ? t.hands.smaller : t.hands.bigger} aria-pressed={big}>{big ? <Shrink /> : <Grow />}</button>
      </div>
      {tip && <Situation r={result} tip={tip} host={host.current!} close={() => setTip(null)} delta={delta} />}
      <div class="legend">
        {!taught && <p class="hint">{matchMedia('(pointer: coarse)').matches ? t.hands.touch : t.hands.mouse}</p>}
        {target.lost && <p>{t.plate.notInSample}</p>}
        <div class="scale"><span>{t.plate.few}</span><Ticks peak={peak} exact={exact} /><span>{t.plate.many}</span><span class="key"><i style={{ background: HOT }} />{t.plate.hot}</span>
          <button type="button" aria-expanded={exact} onClick={() => setExact(!exact)}>{t.plate.exact}</button></div>
        <p class="shape">{view.current?.kind === 'canvas' ? t.plate.shapeFlat : t.plate.shape}</p>
        {exact && <p>{t.plate.exactHelp} {t.plate.rings}</p>}
        {(exact || (!plain && (!pair || aim.kind !== 'path'))) && <p class="honest">{t.plate.honest(t.n(layouts.reduce((a, x) => a + x.layout.ex.sample.nodes.length, 0)), t.n(layouts.reduce((a, x) => a + x.layout.ex.states, 0)))}</p>}
      </div>
    </>}
  </div>
}

type Tip = { x: number; y: number; l: Layout; i: number; side: Side; fixed: boolean }
const wasTaught = () => { try { return !!localStorage.getItem('turned') } catch { return false } }
const teach = () => { try { localStorage.setItem('turned', '1') } catch { /* private window */ } }

/** One real situation in plain words. A click keeps it open and tells how one gets there. */
function Situation({ r, tip, host, close, delta }: { r: Result; tip: Tip; host: HTMLElement; close: () => void; delta: (s: PathStep, was?: StateView, most?: number) => unknown }) {
  const t = useT(), node = tip.l.ex.sample.nodes[tip.i]
  const steps = useMemo(() => chain(tip.l, tip.i).map((i) => tip.l.ex.sample.nodes[i].step).filter((x): x is string => !!x), [tip.l, tip.i])
  const known = useMemo(() => knownStates(r, tip.side), [r, tip.side]).get(steps.join('>'))
  return <div class={`tip${tip.fixed ? ' fixed' : ''}`} style={tip.fixed ? undefined : place(tip, host)} role={tip.fixed ? 'dialog' : undefined} aria-label={tip.fixed ? t.situation.title : undefined}>
    {tip.fixed && <button type="button" class="link" onClick={close}>{t.situation.close}</button>}
    <p><b>{t.plate.tip(node.depth)}</b></p>
    {node.bad.map((b) => { const rule = r.map.rules.find((x) => x.id === b); return <p class="hot" key={b}>{rule?.harm ?? ruleText(r, b)}</p> })}
    {!node.bad.length && node.depth > 0 && <p class="quiet">{t.situation.fine}</p>}
    {!tip.fixed && node.step && <p>{t.plate.tipLast}: {stepLabel(r, node.step)}</p>}
    {tip.fixed && steps.length > 0 && <><p class="quiet">{t.situation.how}</p><ol class="chain">{steps.map((s, i) => <li key={i}>{stepLabel(r, s)}</li>)}</ol></>}
    {tip.fixed && known && delta(known.now, known.was, 6)}
    {!tip.fixed && <p class="quiet">{t.situation.more}</p>}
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
