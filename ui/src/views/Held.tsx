/** "Did the fix hold?" The verdict, one order played on the old and the new code, and a door for every order. Written from the runs alone. */
import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import { doorsOf, eventOf, pairUp, type Door, type DoorState } from '../../../src/holds/doors.ts'
import { covers } from '../../../src/holds/kinds.ts'
import type { Reason, Side } from '../../../src/holds/run.ts'
import type { HoldsRecord } from '../../../src/holds/store.ts'
import { holdsWords, whyText } from '../../../src/holds/words.ts'
import { heldWords, type HoldsMessages } from '../i18n/holds.ts'
import { useT } from '../i18n/index.ts'
import { usePlay } from '../play.ts'
import { Left, Right } from '../Icons.tsx'

const BAD = (d: Door) => d.state === 'broken' || d.state === 'stuck'

/** A door says its state by its shape: shut, open, drawn in dashes, or boarded up. The words stand beside it. */
export function DoorSign({ state, big }: { state: DoorState; big?: boolean }) {
  const open = state === 'broken' || state === 'stuck' || state === 'stuck-before', dashed = state === 'not-tried' || state === 'not-counted'
  return <svg class={`door-sign ds-${state}`} viewBox="0 0 40 56" width={big ? 60 : 30} height={big ? 84 : 42} aria-hidden="true">
    <path class="frame" d="M4 54V3h32v51" stroke-dasharray={dashed ? '4 3.4' : undefined} /><path class="floor" d="M0 54h40" />
    {state === 'held' && <><rect class="leaf" x="7.5" y="6.5" width="25" height="47" /><circle class="knob" cx="28" cy="31" r="1.9" /></>}
    {open && <><path class="light" d="M7.5 6.5h25V54h-25z" /><path class="leaf" d="M7.5 6.5 20 12v45L7.5 53.5z" />
      {state === 'broken' ? <path class="bolt" d="m28.4 20-6 11h4l-2 9 7.2-12.4h-4.2z" /> : <path class="bolt" d="M23.5 23h7v2.2l-2.6 4.3 2.6 4.3V36h-7v-2.2l2.6-4.3-2.6-4.3z" />}</>}
    {dashed && <text x="20" y="35" text-anchor="middle">?</text>}
    {state === 'ruled-out' && <path class="plank" d="M5 17 35 27M5 41 35 31" />}
  </svg>
}

function titles(doors: Door[], t: HoldsMessages): Map<string, string> {
  const plain = (d: Door) => d.kind === 'dies' && d.at ? t.diesAt(d.at.what) : d.kind === 'second-writer' && d.writer ? t.between(d.writer.what) : t.kind[d.kind]
  const played = doors.filter((d) => d.order).map(plain)
  // Two orders of one kind are told apart by their own words.
  return new Map(doors.map((d) => [d.id, d.points ? t.points(plain(d), d.points.map((p) => p.what).join(', ')) : d.order && played.filter((x) => x === plain(d)).length > 1 ? d.order.steps.join(', ') : plain(d)]))
}

export function Held({ h, arg, at, href, quietly }: { h: HoldsRecord; arg?: string; at?: number; href: (path: string) => string; quietly: (path: string) => void }) {
  const code = useT().code, t = heldWords[code] ?? heldWords.en!, w = holdsWords[code === 'tr' ? 'tr' : 'en'], { result: r, settings: s } = h
  const doors = useMemo(() => doorsOf(h), [h]), named = useMemo(() => titles(doors, t), [doors, t]), bad = doors.filter(BAD)
  const first = doors.find((d) => d.id === r.shortest?.order.id) ?? doors.find((d) => d.reported) ?? doors[0], door = doors.find((d) => d.id === arg) ?? first
  const stage = useRef<HTMLElement>(null), sheet = useRef<HTMLElement>(null)
  // This page alone knows a dark dress; the pages of maps stay as they are.
  useLayoutEffect(() => {
    const el = document.documentElement, meta = document.querySelector<HTMLMetaElement>('meta[name=color-scheme]')
    el.classList.add('held-page'); if (meta) meta.content = 'light dark'
    return () => { el.classList.remove('held-page'); if (meta) meta.content = 'light' }
  }, [])
  // On a phone the order lies above the doors. Beside them it is in sight already, and the verdict must stay there too.
  const toStage = () => setTimeout(() => {
    if (innerWidth <= 900) stage.current?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    else sheet.current?.scrollTo(0, 0)
  }, 30)

  const about = (x: Reason): string => {
    const what = String(x.parts[0] ?? ''), of = doors.find((d) => d.id === what || d.id === `gap-${what}` || (d.order && covers(d.order) === what)), name = of ? named.get(of.id)! : what, m = t.reasons
    switch (x.key) {
      case 'important': return m.important(name)
      case 'unclear': return m.unclear(`${name} (${x.why ? t.side[x.why.kind].toLocaleLowerCase(code) : ''})`)
      case 'few': return m.few(Number(x.parts[0]), Number(x.parts[1]))
      case 'writers': return m.writers(String(x.parts[0]))
      case 'oldNotRed': case 'newNotGreen': return `${m[x.key]} ${x.why && x.why.kind !== 'holds' ? `(${x.why.why ? whyText(w, x.why.why) : t.side[x.why.kind].toLocaleLowerCase(code)})` : ''}`.trim()
      default: return m[x.key]
    }
  }
  const since = (k: Door['since']) => bad.filter((d) => d.since === k).length, sign: DoorState = r.verdict === 'held' ? 'held' : r.verdict === 'unknown' ? 'not-tried' : bad.some((d) => d.state === 'broken') ? 'broken' : 'stuck'
  const tried = doors.filter((d) => d.order && d.state !== 'not-counted'), left = doors.filter((d) => d.state === 'not-counted' || d.state === 'not-tried'), out = doors.filter((d) => d.state === 'ruled-out')
  const list = (some: Door[]) => <ul class="doors">{some.map((d) => <li key={d.id}><a class={`door st-${d.state}`} href={href(`door/${encodeURIComponent(d.id)}`)} aria-current={door?.id === d.id ? 'true' : undefined} onClick={toStage}>
    <DoorSign state={d.state} /><span><small class="says"><b>{t.state[d.state]}</b>{d.since && t.since[d.since] && <>, {t.since[d.since]}</>}</small><span class="what">{named.get(d.id)}</span>{d.reported && <small>{t.reported}</small>}</span></a></li>)}</ul>
  return <div class={`run held v-${r.verdict}`}>
    <main class="sheet" ref={sheet} tabIndex={-1}>
      <header class="held-head">
        <DoorSign state={sign} big />
        <div><p class="ask-it">{t.question}</p><h1><strong>{t.verdict[r.verdict]}</strong>{r.verdict === 'held' && <> <span>{t.among}</span></>}</h1></div>
        <p class="never"><span>{t.never}:</span> {s.mustNotHappen}</p>
        {r.verdict === 'held' && <p>{t.heldWhy(r.neighbours.filter((n) => ['holds', 'stuck-before'].includes(n.new.kind)).length)}</p>}
        {r.verdict === 'not-held' && <p>{r.breaking.old.kind === 'broken' && r.breaking.new.kind === 'holds' && `${t.closed} `}{t.badWhy(since('before'), since('fix'), since('unknown'))}</p>}
        {doors.some((d) => d.state === 'stuck-before') && <p class="warn">{t.stuckBefore}</p>}
        {r.reasons.length > 0 && (r.verdict === 'unknown' ? <section><h2>{t.missing}</h2><ul>{r.reasons.map((x, i) => <li key={i}>{about(x)}</li>)}</ul></section>
          : <details><summary>{t.also} ({r.reasons.length})</summary><ul>{r.reasons.map((x, i) => <li key={i}>{about(x)}</li>)}</ul></details>)}
      </header>
      {door && <section class="stage" ref={stage} tabIndex={-1} aria-label={named.get(door.id)}><Stage key={door.id} {...{ h, door, t, w, at }} title={named.get(door.id)!} onStep={(n) => quietly(`door/${encodeURIComponent(door.id)}/${n}`)} /></section>}
      <p class="quiet claim">{t.claim}</p>
    </main>
    <aside class="plate guard-plate" aria-label={t.doors}>
      <h2>{t.doors}</h2><p>{t.doorsLead}</p>
      <h3>{t.tried} <b>{tried.length}</b></h3>{list(tried)}
      <h3>{t.untried} <b>{left.length}</b></h3>{left.length ? list(left) : <p>{t.allTried}</p>}
      {out.length > 0 && <><h3>{t.out} <b>{out.length}</b></h3><p>{t.outNote}</p>{list(out)}</>}
    </aside>
  </div>
}

const source = (x: string, t: HoldsMessages) => (x === '.' ? t.files : x)
function Stage({ h, door, title, t, w, at, onStep }: { h: HoldsRecord; door: Door; title: string; t: HoldsMessages; w: (typeof holdsWords)['en']; at?: number; onStep: (n: number) => void }) {
  const { settings: s } = h, two = !!door.old && door.old.lines.length > 0
  const rows = useMemo(() => pairUp(two ? door.old!.lines : [], door.new?.lines ?? []), [door]), n = rows.length, here = Math.min(at ?? n, n)
  const { play, step, toggle } = usePlay({ at: here, n, onStep, pace: 1100 })
  const command = door.order ? `${h.again} --only ${door.order.id}` : ''
  const cell = (line: string | null) => {
    if (!line) return <span class="none"><span class="vh">{t.nothing}</span></span>
    const e = eventOf(line), m = t.event, id = e.rest.split(' ')[0], place = s.writers.find((x) => x.id === id)?.what ?? s.writes.find((x) => x.id === e.rest)?.what ?? e.rest
    const who = <b class="who">{e.name.toUpperCase()}</b>
    switch (e.verb) {
      case 'begin': return <span>{who} {m.begin(place)}</span>
      case 'at': return <span>{who} {m.at(place)}</span>
      case 'end': return <span>{who} {m.end(e.rest)}</span>
      case 'left': return <span>{m.left(e.rest)}</span>
      case 'rule': return <span class={`fate ${e.name}`}><b>{m[e.name === 'broken' ? 'broken' : 'holds']}</b><small>{e.rest}</small></span>
      case 'work': return <span class={`fate ${e.name}`}><b>{m[e.name as 'finished']}</b><small>{e.rest}</small></span>
      default: return <span>{who} {(m as unknown as Record<string, string>)[e.verb] ?? e.verb}</span>
    }
  }
  const head = (name: string, from: string, x?: Side) => <div class="col-head"><b>{name}</b><small>{source(from, t)}</small>{x && <span class={`fate-word f-${x.kind}`}>{t.side[x.kind]}</span>}</div>
  return <>
    <header><p class="says">{t.state[door.state]}{door.since && t.since[door.since] ? `, ${t.since[door.since]}` : ''}{door.reported ? `. ${t.reported}` : ''}</p><h2>{title}</h2></header>
    {door.order && <div class="in-words"><h3 class="vh">{t.inWords}</h3><ol>{door.order.steps.map((x, i) => <li key={i}>{x}</li>)}</ol></div>}
    {!door.order && <><p>{door.reason ?? (door.points ? '' : t.noReason)}</p>{door.state === 'ruled-out' && <p class="warn">{t.outNote}{door.doubt && ` ${t.doubt(door.doubt)}`}</p>}</>}
    {door.state === 'not-counted' && <p class="warn">{door.new?.why ? whyText(w, door.new.why) : t.partly['not-counted']}</p>}
    {n > 0 && <div class={`twin${two ? '' : ' single'}`}>
      <div class="twin-heads"><span />{two && head(t.old, s.old, door.old)}{head(t.new, s.new, door.new)}</div>
      <ol>{rows.map(([a, b], i) => <li key={i} class={i + 1 > here ? 'later' : i + 1 === here ? 'now' : ''}><button type="button" onClick={() => step(i + 1)} aria-current={i + 1 === here ? 'step' : undefined}><span class="num">{i + 1}</span>{two && cell(a)}{cell(b)}</button></li>)}</ol>
      <div class="controls"><button type="button" class="main" onClick={toggle}>{play ? t.pause : t.play}</button><button type="button" class="icon" onClick={() => step(here - 1)} disabled={here <= 0} aria-label={t.back}><Left /></button><button type="button" class="icon" onClick={() => step(here + 1)} disabled={here >= n} aria-label={t.next}><Right /></button>
        <input type="range" min={0} max={n} value={here} aria-label={t.pieces} aria-valuetext={t.step(here, n)} onInput={(e) => step(+(e.target as HTMLInputElement).value)} /><span class="where">{t.step(here, n)}</span></div>
    </div>}
    {door.new && <p class="quiet">{[door.new.counts ? t.differ : t.repeats(door.new.runs), door.new.calm && (['broken', 'stuck'].includes(door.new.kind) ? t.calmOk : t.calmBad), !two && door.new.kind === 'holds' && t.onlyNew].filter(Boolean).join(' ')}</p>}
    {[door.new, door.old].filter((x) => x?.output).slice(0, 1).map((x) => <details key="o"><summary>{t.output}</summary><pre class="raw">{x!.output}</pre></details>)}
    {command && <Again {...{ command, t }} />}
  </>
}
function Again({ command, t }: { command: string; t: HoldsMessages }) {
  const [done, setDone] = useState(false), code = useRef<HTMLElement>(null)
  const copy = () => navigator.clipboard?.writeText(command).then(() => { setDone(true); setTimeout(() => setDone(false), 1800) }, () => { getSelection()?.selectAllChildren(code.current!) })
  return <div class="again-line"><p>{t.again}</p><code ref={code}>{command}</code><button type="button" onClick={copy}>{done ? t.copied : t.copy}</button><span class="vh" role="status">{done ? t.copied : ''}</span></div>
}
