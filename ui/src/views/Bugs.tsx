import { useEffect, useRef, useState } from 'preact/hooks'
import type { Finding, PathStep, Result, StateView } from '../types.ts'
import { useT, value } from '../i18n/index.ts'
import { actorLabel, Mark, Refs, ruleText, typing } from '../parts.tsx'
import { fixState, homeOf, ordered, proven } from '../judge.ts'
import { Diff } from '../diff.tsx'

/** Steps without the optional start entry, plus the start state when the data has one. */
export const split = (path: PathStep[], start: StateView | null = null) => (path[0] && !path[0].step ? { start: path[0].state, steps: path.slice(1) } : { start, steps: path })

export function Bugs({ r, id, at, go, onStep }: { r: Result; id?: string; at: number; go: (p: string) => string; onStep: (n: number) => void }) {
  const t = useT(), list = ordered(r), f = list.find((x) => x.id === id) ?? list[0]
  if (!f) return <><h1>{t.bug.none}</h1><p><a href={go('unchecked')}>{t.bug.noneBody}</a></p></>
  return <>
    <article key={f.id}>
      <h1>{f.harm}</h1>
      <p class="standing"><Mark kind={f.status} /><span><b>{t.status[f.status]}.</b> {t.statusLong[f.status]} {(f.fix || f.status === 'confirmed') && <b>{t.fixState[fixState(f, r)]}.</b>} {homeOf(f, r).side === 'after' && `${t.bug.withFix} `}<span class="quiet">{t.origin[f.origin]}.</span></span></p>
    {list.length > 1 && <nav class="picker" aria-label={t.bug.list}><span>{t.bug.others}</span>{list.filter((x) => x !== f).map((x) => <a key={x.id} href={go(`bugs/${x.id}`)}>
      <Mark kind={x.status} /><span>{x.harm} <small>{t.status[x.status]}</small></span></a>)}</nav>}
      <div class="versus"><div><h2>{t.bug.happens}</h2><p>{f.actual}</p></div><div><h2>{t.bug.should}</h2><p>{f.expected}</p></div></div>
      {split(f.path).steps.length ? <Player r={r} path={f.path} start={homeOf(f, r).start} at={at} onStep={onStep} rule={ruleText(r, f.ruleId)} /> : <p class="quiet">{t.bug.noPath}</p>}
      {!!f.refs.length && <section><h2>{t.bug.where}</h2><Refs refs={f.refs} /></section>}
      <Proof f={f} />
      <Fix f={f} r={r} />
    </article>
  </>
}

export function Player({ r, path, start: from, at, onStep, rule }: { r: Result; path: PathStep[]; start?: StateView; at: number; onStep: (n: number) => void; rule: string }) {
  const t = useT(), { start, steps } = split(path, from), n = steps.length
  const [play, setPlay] = useState(false), [all, setAll] = useState(false)
  const go = (k: number) => onStep(Math.max(0, Math.min(n, k)))
  const ref = useRef({ at, go, n }); ref.current = { at, go, n }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (typing(e) || e.metaKey || e.ctrlKey || e.altKey || document.querySelector('dialog[open]')) return
      const c = ref.current, el = e.target as HTMLElement
      const range = el?.matches?.('input[type=range]')
      if (e.key === 'ArrowRight' && !range) { setPlay(false); c.go(c.at + 1) }
      else if (e.key === 'ArrowLeft' && !range) { setPlay(false); c.go(c.at - 1) }
      else if (e.key === ' ' && !el?.closest?.('button, a, summary')) { e.preventDefault(); setPlay((p) => !p) }
    }
    addEventListener('keydown', key); return () => removeEventListener('keydown', key)
  }, [])
  useEffect(() => {
    if (!play) return
    if (at >= n) { setPlay(false); return }
    const id = setTimeout(() => go(at + 1), 1100); return () => clearTimeout(id)
  }, [play, at])
  const actors = r.map.actors.filter((a) => steps.some((s) => s.actor === a.id))
  const cur = at > 0 ? steps[at - 1] : null, prev = at > 1 ? steps[at - 2].state : start
  const keys = Object.keys(cur?.state ?? start ?? {}), hit = keys.filter((k) => cur?.changed.includes(k)), rest = keys.filter((k) => !cur?.changed.includes(k))
  const show = (v?: string | number | boolean) => (v === undefined ? t.bug.unknownBefore : value(v, t))
  const line = (k: string, on: boolean) => <tr key={k} class={on ? 'on' : ''}><th scope="row">{k}</th><td>{show(prev?.[k])}</td><td>{show((cur?.state ?? start)?.[k])}</td></tr>
  return <section class="player" aria-label={t.bug.steps}>
    <h2>{t.bug.steps}</h2>
    <div class="lanes" style={{ '--n': actors.length }}>
      <div class="lane-heads" aria-hidden="true">{actors.map((a) => <span key={a.id}>{a.label}</span>)}</div>
      <ol>{steps.map((s, i) => {
        const lane = Math.max(0, actors.findIndex((a) => a.id === s.actor)), k = i + 1
        return <li key={i} class={`${k === at ? 'now ' : ''}${k > at ? 'later ' : ''}${k === n ? 'last' : ''}`} style={{ '--lane': lane }}>
          <button type="button" onClick={() => { setPlay(false); go(k) }} aria-current={k === at ? 'step' : undefined}>
            <span class="num">{k}</span><span class="what"><span class="who">{actorLabel(r, s.actor)}</span>{s.label}</span>
          </button>
        </li>
      })}</ol>
    </div>
    <div class="controls">
      <button type="button" onClick={() => { setPlay(false); go(at - 1) }} disabled={at <= 0}>{t.bug.prev}</button>
      <button type="button" class="main" onClick={() => { if (!play && at >= n) go(0); setPlay(!play) }}>{play ? t.bug.pause : t.bug.play}</button>
      <button type="button" onClick={() => { setPlay(false); go(at + 1) }} disabled={at >= n}>{t.bug.next}</button>
      <input type="range" min={0} max={n} value={at} aria-label={t.bug.scrub} aria-valuetext={cur ? `${t.bug.of(at, n)}: ${cur.label}` : t.bug.start} onInput={(e) => { setPlay(false); go(+e.currentTarget.value) }} />
      <span class="where">{at ? t.bug.of(at, n) : t.bug.start}</span>
    </div>
    {at === n && <p class="breaks"><Mark kind="broken" /><span><b>{t.bug.ruleBreaks}.</b> {rule}</span></p>}
    {cur && <div class="state" aria-live="polite">
      <table><caption>{t.bug.state}</caption><thead><tr><td /><th scope="col">{t.bug.was}</th><th scope="col">{t.bug.now}</th></tr></thead>
        <tbody>{hit.map((k) => line(k, true))}{!hit.length && <tr><td colSpan={3}>{t.bug.nothing}</td></tr>}{all && rest.map((k) => line(k, false))}</tbody></table>
      {!!rest.length && <button type="button" class="link" aria-expanded={all} onClick={() => setAll(!all)}>{all ? t.bug.restHide : t.bug.rest(rest.length)}</button>}
    </div>}
    <p class="quiet keys">{t.bug.keys}</p>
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
