/** "Did the fix hold?" The verdict, one order played on the old and the new code, and a door for every order. Written from the runs alone. */
import { useLayoutEffect, useMemo, useRef } from 'preact/hooks'
import { doorsOf, type Door, type DoorState } from '../../../src/holds/doors.ts'
import { covers } from '../../../src/holds/kinds.ts'
import type { Reason } from '../../../src/holds/run.ts'
import type { HoldsRecord } from '../../../src/holds/store.ts'
import { holdsWords, whyText } from '../../../src/holds/words.ts'
import { heldWords, type HoldsMessages } from '../i18n/holds.ts'
import { useT } from '../i18n/index.ts'
import { DoorSign, Stage } from '../order.tsx'

const BAD = (d: Door) => d.state === 'broken' || d.state === 'stuck'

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
      {door && <section class="stage" ref={stage} tabIndex={-1} aria-label={named.get(door.id)}><Stage key={door.id} {...{ door, t, at }} settings={s} again={h.again} says={t.state[door.state]} why={door.new?.why ? whyText(w, door.new.why) : ''} title={named.get(door.id)!} onStep={(n) => quietly(`door/${encodeURIComponent(door.id)}/${n}`)} /></section>}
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
