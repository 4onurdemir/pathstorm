import type { ComponentChildren } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import type { Finding, PathStep, Result, StateView } from '../types.ts'
import { useT } from '../i18n/index.ts'
import { actorLabel, Mark, Refs, ruleText, typing } from '../parts.tsx'
import { fixState, homeOf, onlyPlanned, ordered, proven } from '../judge.ts'
import { fieldLabel, fieldValue, isRaw, wrong } from '../words.ts'
import { pressPlay } from '../moves.ts'
import { Left, Right } from '../Icons.tsx'
import { Diff } from '../diff.tsx'

/** Steps without the optional start entry, plus the start state when the data has one. */
export const split = (path: PathStep[], start: StateView | null = null) => (path[0] && !path[0].step ? { start: path[0].state, steps: path.slice(1) } : { start, steps: path })

export type Telling = 'bug' | 'after'

export function Bugs({ r, id, at, telling, go, onStep }: { r: Result; id?: string; at: number; telling: Telling; go: (p: string) => string; onStep: (n: number) => void }) {
  const t = useT(), list = ordered(r), f = list.find((x) => x.id === id) ?? list[0], k = list.indexOf(f)
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (typing(e) || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || document.querySelector('dialog[open]')) return
      const to = e.key === 'n' ? list[k + 1] : e.key === 'p' ? list[k - 1] : undefined
      if (to) location.hash = go(`bugs/${to.id}`)
    }
    addEventListener('keydown', key); return () => removeEventListener('keydown', key)
  }, [r, k])
  if (!f) return <><h1>{t.bug.none}</h1><p><a href={go('unchecked')}>{t.bug.noneBody}</a></p></>
  const step = (to: Finding | undefined, label: string, icon: ComponentChildren) => to ? <a class="arrow" href={go(`bugs/${to.id}`)} aria-label={label} title={label}>{icon}</a> : <span class="arrow off" aria-hidden="true">{icon}</span>
  const raw = isRaw(f), last = split(f.path).steps.at(-1), home = homeOf(f, r)
  const steps = split(f.path).steps, was = steps.length > 1 ? steps[steps.length - 2].state : home.start
  return <>
    {list.length > 1 && <nav class="bug-switch" aria-label={t.bug.list}>
      <p>{step(list[k - 1], t.bug.previousBug, <Left />)}<b>{t.bug.which(k + 1, list.length)}</b>{step(list[k + 1], t.bug.nextBug, <Right />)}</p>
      <ol>{list.map((x, i) => <li key={x.id}><a href={go(`bugs/${x.id}`)} aria-current={x === f ? 'true' : undefined}><Mark kind={x.status} /><span><b>{t.bug.name(i + 1)}</b>{x !== f && <> {x.harm}</>}</span></a></li>)}</ol>
    </nav>}
    <article key={f.id}>
      <h1>{wrong(f)}</h1>
      <p class="standing"><Mark kind={f.status} /><span><b>{t.status[f.status]}.</b> {t.statusLong[f.status]} {(f.fix || f.status === 'confirmed') && <b>{t.fixState[fixState(f, r)]}.</b>} {home.side === 'after' && `${t.bug.withFix} `}<span class="quiet">{t.origin[f.origin]}.</span></span></p>
      {steps.length ? <Player r={r} f={f} at={at} telling={telling} go={go} onStep={onStep} /> : <p class="quiet">{t.bug.noPath}</p>}
      <div class="versus">
        <div><h2>{t.bug.happens}</h2>{!raw ? <p>{f.actual}</p> : last && <><p>{t.bug.lastly(steps.length, last.label)}</p><ul class="facts">{last.changed.map((c) => <li key={c}>{fieldLabel(r.map, c)}: {was?.[c] !== undefined && <><s>{fieldValue(r.map, c, was[c], t)}</s> </>}<b>{fieldValue(r.map, c, last.state[c], t)}</b></li>)}</ul></>}</div>
        <div><h2>{f.automatic?.includes('expected') || f.expected === ruleText(r, f.ruleId) ? t.bug.rule : t.bug.should}</h2><p>{f.expected}</p></div>
      </div>
      {!!f.refs.length && <section><h2>{t.bug.where}</h2><Refs refs={f.refs} /></section>}
      <Proof f={f} />
      <Fix f={f} r={r} />
    </article>
  </>
}

function Player({ r, f, at, telling, go: href, onStep }: { r: Result; f: Finding; at: number; telling: Telling; go: (p: string) => string; onStep: (n: number) => void }) {
  const t = useT(), home = homeOf(f, r), after = telling === 'after', again = f.afterFix
  const { start, steps } = after ? split(again?.path ?? [], home.start) : split(f.path, home.start), n = steps.length
  const [play, setPlay] = useState(false), [all, setAll] = useState(false)
  const go = (k: number) => onStep(Math.max(0, Math.min(n, k)))
  const toggle = () => { const next = pressPlay({ play, at, n }); if (next.at !== at) go(next.at); setPlay(next.play) }
  const ref = useRef({ at, go, toggle }); ref.current = { at, go, toggle }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (typing(e) || e.metaKey || e.ctrlKey || e.altKey || document.querySelector('dialog[open]')) return
      const c = ref.current, el = e.target as HTMLElement
      const range = el?.matches?.('input[type=range]')
      if (e.key === 'ArrowRight' && !range) { setPlay(false); c.go(c.at + 1) }
      else if (e.key === 'ArrowLeft' && !range) { setPlay(false); c.go(c.at - 1) }
      else if (e.key === ' ' && !el?.closest?.('button, a, summary')) { e.preventDefault(); c.toggle() }
    }
    addEventListener('keydown', key); return () => removeEventListener('keydown', key)
  }, [])
  useEffect(() => { setPlay(false) }, [telling])
  useEffect(() => {
    if (!play) return
    if (at >= n) { setPlay(false); return }
    const id = setTimeout(() => go(at + 1), 1300); return () => clearTimeout(id)
  }, [play, at])
  const extra = after && again ? [...(again.refused ? [again.refused.actor] : []), ...again.instead.map((x) => x.actor)] : []
  const actors = r.map.actors.filter((a) => steps.some((s) => s.actor === a.id) || extra.includes(a.id)), lane = (id: string) => ({ '--lane': Math.max(0, actors.findIndex((a) => a.id === id)) })
  const cur = at > 0 ? steps[at - 1] : null, prev = at > 1 ? steps[at - 2].state : start
  const keys = Object.keys(cur?.state ?? start ?? {}), hit = keys.filter((k) => cur?.changed.includes(k)), rest = keys.filter((k) => !cur?.changed.includes(k))
  const line = (k: string, on: boolean) => <tr key={k} class={on ? 'on' : ''}><th scope="row">{fieldLabel(r.map, k)}</th><td>{fieldValue(r.map, k, prev?.[k], t)}</td><td>{fieldValue(r.map, k, (cur?.state ?? start)?.[k], t)}</td></tr>
  const apart = after ? again?.differs : undefined, moved = after && !!again?.breaks?.length
  const second = r.explorations.find((e) => e.variant === 'after'), held = second?.rules.find((x) => x.id === f.ruleId)?.outcome === 'held', planned = onlyPlanned(r)
  const title = after ? (planned ? t.bug.titlePlanned : t.bug.titleAfter) : t.bug.titleBug
  return <section class={`player${after ? ' is-after' : ''}`} aria-label={title}>
    <header><h2>{title}</h2><p>{t.bug.name(ordered(r).indexOf(f) + 1)}</p></header>
    {second && home.side === 'before' && <div class="switch" role="group" aria-label={t.bug.tellings}>
      <a href={href(`bugs/${f.id}`)} aria-current={!after ? 'true' : undefined}>{t.bug.viewBug}</a><a href={href(`bugs/${f.id}/${again?.path.length ?? 0}/after`)} aria-current={after ? 'true' : undefined}>{planned ? t.bug.viewPlanned : t.bug.viewAfter}</a>
    </div>}
    {after && !again ? <p class="lead">{second && held ? t.bug.heldEverywhere(t.n(second.states)) : t.bug.notHeld} <span class="quiet">{t.bug.notReplayed}</span></p> : <>
    <div class="lanes" style={{ '--n': actors.length }}>
      <div class="lane-heads" aria-hidden="true">{actors.map((a) => <span key={a.id}>{a.label}</span>)}</div>
      <ol>{steps.map((s, i) => {
        const k = i + 1
        return <li key={i} class={`${k === at ? 'now ' : ''}${k > at ? 'later ' : ''}${k === n && !after ? 'last' : ''}`} style={lane(s.actor)}>
          <button type="button" onClick={() => { setPlay(false); go(k) }} aria-current={k === at ? 'step' : undefined}>
            <span class="num">{k}</span><span class="what"><span class="who">{actorLabel(r, s.actor)}</span>{s.label}{apart?.index === i && <small>{t.bug.differs}</small>}</span>
          </button>
        </li>
      })}
        {after && again?.refused && <li class="refused" style={lane(again.refused.actor)}><div><span class="num"><Mark kind="BROKEN_MAP" /></span><span class="what"><span class="who">{actorLabel(r, again.refused.actor)}</span><s>{again.refused.label}</s><small>{t.bug.refused}</small></span></div></li>}
        {after && again?.instead.map((x) => <li class="instead" key={x.step} style={lane(x.actor)}><div><span class="num" /><span class="what"><span class="who">{actorLabel(r, x.actor)}</span>{x.label}<small>{t.bug.instead}</small></span></div></li>)}
      </ol>
    </div>
    <div class="controls">
      <button type="button" onClick={() => { setPlay(false); go(at - 1) }} disabled={at <= 0}>{t.bug.prev}</button>
      <button type="button" class="main" onClick={toggle}>{play ? t.bug.pause : t.bug.play}</button>
      <button type="button" onClick={() => { setPlay(false); go(at + 1) }} disabled={at >= n}>{t.bug.next}</button>
      <input type="range" min={0} max={n} value={at} aria-label={t.bug.scrub} aria-valuetext={cur ? `${t.bug.of(at, n)}: ${cur.label}` : t.bug.start} onInput={(e) => { setPlay(false); go(+e.currentTarget.value) }} />
      <span class="where">{at ? t.bug.of(at, n) : t.bug.start}</span>
    </div>
    {at === n && !after && <p class="breaks"><Mark kind="broken" /><span><b>{t.bug.ruleBreaks}.</b> {ruleText(r, f.ruleId)}</span></p>}
    {at === n && moved && <p class="breaks"><Mark kind="broken" /><span><b>{t.bug.moved}</b> {again!.breaks.map((id) => ruleText(r, id)).join(' ')}</span></p>}
    {at === n && after && !moved && <p class="stops"><Mark kind="held" /><span><b>{again?.replaced ? t.bug.gone : again?.refused ? t.bug.stopsHere : t.bug.endsWell}</b> {held ? t.bug.heldEverywhere(t.n(second!.states)) : t.bug.notHeld}</span></p>}
    {apart && at > apart.index && <div class="state differs">
      <table><caption>{t.bug.differsAt(apart.index + 1)}</caption><thead><tr><td /><th scope="col">{t.bug.without}</th><th scope="col">{t.bug.withIt}</th></tr></thead>
        <tbody>{apart.fields.map((k) => <tr class="on" key={k}><th scope="row">{fieldLabel(r.map, k)}</th><td>{fieldValue(r.map, k, split(f.path).steps[apart.index]?.state[k], t)}</td><td>{fieldValue(r.map, k, steps[apart.index]?.state[k], t)}</td></tr>)}</tbody></table>
      {!!again?.because?.length && <p>{t.bug.because}: {again.because.join('; ')}</p>}
    </div>}
    {cur && <div class="state" aria-live="polite">
      <table><caption>{t.bug.state}</caption><thead><tr><td /><th scope="col">{t.bug.was}</th><th scope="col">{t.bug.now}</th></tr></thead>
        <tbody>{hit.map((k) => line(k, true))}{!hit.length && <tr><td colSpan={3}>{t.bug.nothing}</td></tr>}{all && rest.map((k) => line(k, false))}</tbody></table>
      {!!rest.length && <button type="button" class="link" aria-expanded={all} onClick={() => setAll(!all)}>{all ? t.bug.restHide : t.bug.rest(rest.length)}</button>}
    </div>}
    <p class="quiet keys">{t.bug.keys}</p></>}
  </section>
}

function Proof({ f }: { f: Finding }) {
  const t = useT(), p = f.proof
  if (!p) return <section><h2>{t.bug.proof}</h2><p>{t.bug.noProof}</p></section>
  const m = t.bug.meaning
  const says = !proven(f) ? m.weak : p.serialOld === 'red' ? m.plain : p.overlappedFixed === 'green' ? m.good : m.unfixed
  return <section><h2>{t.bug.proof}</h2><p>{says}</p>
    <ol class="proof">{(['overlappedOld', 'serialOld', 'overlappedFixed'] as const).map((k) => <li key={k} class={p[k]}>
      <Mark kind={p[k] === 'red' ? 'broken' : p[k] === 'green' ? 'held' : 'untested'} /><span>{t.bug.runs[k]}</span><b>{t.bug.colour[p[k]]}</b></li>)}</ol>
    {p.output && <details><summary>{t.bug.output}</summary><pre class="raw">{p.output}</pre></details>}
  </section>
}
export function Fix({ f, r, bare }: { f: Finding; r: Result; bare?: boolean }) {
  const t = useT()
  if (!f.fix) return bare ? null : <section><h2>{t.bug.change}</h2><p>{t.bug.noFix}</p></section>
  return <section>{!bare && <h2>{t.bug.change}</h2>}<p>{f.fix.summary} <span class="quiet">{f.fix.testedOnMapFirst ? t.bug.triedFirst : t.bug.notTried}</span></p>
    <Diff text={f.fix.diff} t={t} />
    {!!f.fix.newlyAllowed.length && <div class="allows"><h3>{t.bug.allows}</h3><ul>{f.fix.newlyAllowed.map((x) => <li key={x}>{x}</li>)}</ul></div>}
    {!!r.fixDiff?.newlyRefused.length && <div class="allows"><h3>{t.bug.refuses}</h3><ul>{r.fixDiff.newlyRefused.map((x) => <li key={x}>{r.map.steps.find((s) => s.id === x)?.label ?? x}</li>)}</ul></div>}
  </section>
}
