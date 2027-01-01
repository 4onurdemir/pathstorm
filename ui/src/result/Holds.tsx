/** "Did the fix hold?" What somebody may lose stands first, then the order on show; every door is on the plate, and the encounters are a table of doors. */
import { useMemo, useRef } from 'preact/hooks'
import { holdsWords, whyText } from '../../../src/holds/words.ts'
import { heldWords } from '../i18n/holds.ts'
import { DoorSign, type Look, Stage } from '../order.tsx'
import type { Page } from './data.ts'
import { DoorLink, Folded, Frame, Head, href, useRoute, useStage } from './frame.tsx'
import { type Cell, type Door, groups, type Holds, holdsOf, isBad, type Table } from './holds.ts'
import { WORDS } from './words.ts'

const LOOKS: Look[] = ['held', 'broken', 'lost', 'stuck', 'stuck-before', 'asks', 'not-counted', 'not-tried', 'ruled-out']

export function HoldsPage({ page }: { page: Page }) {
  const h = useMemo(() => holdsOf(page.data), [page]), t = heldWords[page.lang]!, w = WORDS[page.lang], x = w.holds, why = holdsWords[page.lang]
  const { route, step } = useRoute(), door = h.doors.find((d) => d.id === route.id) ?? h.first, { stage, sheet } = useStage(door?.id)
  const { top, hidden, others } = useMemo(() => groups(h), [h])
  const says = (d: { state: Look }) => x.state[d.state] ?? t.state[d.state as keyof typeof t.state]

  const plain = (d: Door) => d.kind === 'dies' && d.at ? t.diesAt(d.at.what) : d.kind === 'second-writer' && d.writer ? t.between(d.writer.what) : t.kind[d.kind] ?? d.what
  // Two doors with one name are told apart by their own words.
  const names = useMemo(() => {
    const all = h.doors.map((d) => plain(d))
    return new Map(h.doors.map((d, i) => [d, d.points ? t.points(all[i]!, d.points.map((p) => p.what).join(', ')) : d.order && !d.at && all.filter((n) => n === all[i]).length > 1 ? d.order.steps.join(', ') : all[i]!]))
  }, [h])
  const name = (d: Door) => names.get(d) ?? plain(d)
  const whyNot = (d: Door) => {
    const key = d.new?.why as string[] | undefined
    if (!key) return d.new && d.state === 'not-counted' ? t.side[d.new.kind] ?? '' : ''
    try { return whyText(why, key as never) } catch { return t.partly['not-counted'] }
  }

  const bad = h.doors.filter(isBad), since = (k: Door['since']) => bad.filter((d) => d.since === k && d.state !== 'lost').length, lost = bad.filter((d) => d.state === 'lost').length
  const look: Look = h.verdict === 'held' ? 'held' : h.verdict === 'unknown' ? 'not-tried' : bad.some((d) => d.state === 'broken') ? 'broken' : lost ? 'lost' : 'stuck'
  const played = h.doors.filter((d) => d.order && !d.reported && d.state !== 'not-counted').length
  const siblings = door && h.table?.cells.find((c) => c.doors.includes(door))?.doors.filter((d) => d.order)
  const link = (d: Door) => <DoorLink key={d.id} id={d.id} look={d.state} says={says(d)} more={d.since && t.since[d.since]} on={d === door}
    what={name(d)} small={<>{d.at && d.kind !== 'dies' && <>{x.after}: {d.at.what}</>}{d.reported && <span class="line">{t.reported}</span>}</>} />

  return <Frame page={page} mood={h.verdict === 'held' ? 'good' : h.verdict === 'unknown' ? 'wait' : 'bad'} sheet={sheet} chosen={door ? `${says(door)}. ${name(door)}` : ''}
    plate={<aside class="plate guard-plate" aria-label={t.doors}>
      <h2>{t.doors}</h2><p>{t.doorsLead}</p>
      {top.length > 0 && <><h3>{top.some(isBad) ? x.topBad : x.reported}</h3><ul class="doors">{top.map(link)}</ul>{hidden > 0 && <p class="after">{x.hidden(hidden)}</p>}</>}
      {h.table && <Meet t={h.table} x={x} door={door} says={says} />}
      {others.length > 0 && <><h3>{h.table ? x.others : t.tried} <b>{others.length}</b></h3><ul class="doors">{others.map(link)}</ul></>}
      {h.doors.some((d) => d.state === 'ruled-out') && <p class="after">{t.outNote}</p>}
    </aside>}>
    <Head look={look} question={t.question} word={t.verdict[h.verdict]} among={h.verdict === 'held' ? t.among : undefined}>
      <Losses h={h} x={x} />
      {h.never && <p class="never"><span>{t.never}:</span> {h.never}</p>}
      {h.verdict === 'held' && <p>{x.heldWhy(played)}</p>}
      {h.verdict === 'not-held' && <p>{[h.closed && t.closed, t.badWhy(since('before'), since('fix'), since('unknown')), lost > 0 && x.lostWhy(lost)].filter(Boolean).join(' ')}</p>}
      {h.doors.some((d) => d.state === 'stuck-before') && <p class="warn">{t.stuckBefore}</p>}
      {page.reasons.length > 0 && (h.verdict === 'unknown' ? <section><h2>{w.missing}</h2><ul>{page.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul></section> : <Folded title={w.also} items={page.reasons} />)}
    </Head>
    {door && <section class="stage" ref={stage} tabIndex={-1} aria-label={name(door)}>
      <Stage key={door.id} {...{ door, t }} settings={h.settings} again={h.again} says={says(door)} why={whyNot(door)} title={name(door)} at={route.id === door.id ? route.at : undefined} onStep={(n) => step(door.id, n)}>
        {door.at && door.kind !== 'dies' && <p class="right-after"><span>{x.after}:</span> {door.at.what}</p>}
        {door.what.includes('@') && <p class="raw-name">{door.what}</p>}
        {door.mayLose && <p class="warn">{x.lossAsk} {x.lossWhy}: {door.mayLose}</p>}
        {siblings && siblings.length > 1 && <nav class="switch" aria-label={x.siblings}>{siblings.map((d) => <a key={d.id} href={href(d.id)} aria-current={d === door ? 'true' : undefined}>{d.id}</a>)}</nav>}
      </Stage></section>}
    <section class="below"><Folded title={w.assumed} items={page.assumed} /></section>
    <p class="quiet claim">{page.limits || t.claim}</p>
  </Frame>
}

/** Right below the verdict, whatever it is: nobody but the reader can say if these are right. */
function Losses({ h, x }: { h: Holds; x: (typeof WORDS)['en']['holds'] }) {
  if (!h.losses.length && !h.lossTexts.length) return null
  return <section class="ask losses"><h2>{x.lossAsk}</h2><p>{x.lossYou}</p>
    <ul>{h.losses.map((l, i) => <li key={i}><b>{l.who}</b>, {x.lossLine}: {l.at.map((a, k) => <span key={a.door}>{k > 0 && '; '}<a href={href(a.door)}>{a.what}</a></span>)}.<small>{x.lossWhy}: {l.why}</small></li>)}
      {h.lossTexts.map((l, i) => <li key={`t${i}`}>{l}</li>)}</ul></section>
}

/** Who comes right after which write: a door for each. One stop for the tab key, and the arrow keys go from door to door. */
function Meet({ t, x, door, says }: { t: Table; x: (typeof WORDS)['en']['holds']; door?: Door; says: (d: { state: Look }) => string }) {
  const grid = useRef<HTMLDivElement>(null), on = (c: Cell) => !!door && c.doors.includes(door), current = t.cells.find(on), words = t.columns.length <= 3
  const at = (who: string, col: string) => t.cells.find((c) => c.who === who && c.at === col), entry = current ?? t.cells[0]
  const name = (p: { id: string; what: string }) => (p.id === 'dies' ? x.dies : p.what)
  const key = (e: KeyboardEvent) => {
    const d = ({ ArrowRight: [0, 1], ArrowLeft: [0, -1], ArrowDown: [1, 0], ArrowUp: [-1, 0] } as Record<string, [number, number]>)[e.key], all = [...(grid.current?.querySelectorAll<HTMLElement>('[data-row]') ?? [])], now = (e.target as HTMLElement).closest<HTMLElement>('[data-row]')
    if (!now || e.metaKey || e.ctrlKey || e.altKey) return
    let [r, c] = [+now.dataset.row!, +now.dataset.col!]
    if (d) { r += d[0]; c += d[1] } else if (e.key === 'Home') c = 0; else if (e.key === 'End') c = t.columns.length - 1; else return
    // The steps of the order listen to the same keys.
    e.preventDefault(); e.stopPropagation()
    const next = all.find((a) => +a.dataset.row! === r && +a.dataset.col! === c)
    if (next) { for (const a of all) a.tabIndex = a === next ? 0 : -1; next.focus() }
  }
  const count = LOOKS.map((l) => [l, t.cells.filter((c) => c.state === l).length] as const).filter(([, n]) => n > 0)
  return <section class={`meet${words ? ' has-words' : ''}`} style={`--n:${t.columns.length}`}>
    <h3 id="meet">{x.meet}</h3><p>{x.meetLead(t.tried, t.of)}</p>
    <ul class="meet-key">{count.map(([l, n]) => <li key={l}><DoorSign state={l} small />{n} {x.short[l]}</li>)}</ul>
    <h4>{x.writes}</h4>
    <ol class="meet-writes">{t.columns.map((c) => <li key={c.id} class={current?.at === c.id ? 'on' : undefined} title={`${c.what} (${c.id})`}>{c.what}</li>)}</ol>
    <div role="grid" aria-labelledby="meet" aria-describedby="meet-how" ref={grid} onKeyDown={key}>
      <div role="row" class="meet-row meet-heads"><span role="columnheader" class="who-head"><span class="vh">{x.meet}</span></span>{t.columns.map((c, i) => <span role="columnheader" key={c.id} class={current?.at === c.id ? 'on' : undefined} title={`${c.what} (${c.id})`}>{i + 1}<span class="vh"> {c.what}</span></span>)}</div>
      {t.rows.map((r, i) => <div role="row" key={r.id} class={`meet-row${current?.who === r.id ? ' on' : ''}`}><span role="rowheader" title={r.id === 'dies' ? undefined : `${r.what} (${r.id})`}><span>{name(r)}</span></span>
        {t.columns.map((col, k) => { const c = at(r.id, col.id); return <span role="gridcell" key={col.id}>{c && <a class={`spot st-${c.state}`} href={href(c.doors[0]!.id)} data-row={i} data-col={k} tabIndex={c === entry ? 0 : -1} aria-current={on(c) ? 'true' : undefined} aria-label={`${name(r)}. ${x.after}: ${col.what}. ${says(c)}`} title={says(c)}><DoorSign state={c.state} small />{words && <small>{x.short[c.state]}</small>}</a>}</span> })}</div>)}
    </div><p class="vh" id="meet-how">{x.keys}</p>
  </section>
}
