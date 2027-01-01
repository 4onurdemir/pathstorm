/** "Does the code do what the plan says?" The plan beside the code up to the move where they part; the moves that were played stand on the plate, by the sentence of the plan they come from. */
import { useMemo } from 'preact/hooks'
import type { Aim } from '../Plate.tsx'
import { DoorSign, type Look } from '../order.tsx'
import { Twin, type TwinRow } from '../twin.tsx'
import type { Page } from './data.ts'
import { type Exam, type Follow, followOf, type Group, type Place } from './follow.ts'
import { DoorLink, Folded, Frame, Head, useRoute, useStage } from './frame.tsx'
import { Deltas, labelOf, StepCell, Switch } from './steps.tsx'
import { partingOf, stormOf } from './storm.ts'
import { StormPlate, useOpening } from './Storm.tsx'
import { WORDS, type Words } from './words.ts'

const LOOK = { same: 'held', differs: 'broken', unknown: 'not-tried' } as const

export function FollowPage({ page }: { page: Page }) {
  const f = useMemo(() => followOf(page.data, page.lang), [page]), w = WORDS[page.lang], x = w.follow, { route, step } = useRoute()
  const place = f.places.find((p) => p.id === route.id), chosen = place ? undefined : f.groups.find((g) => g.id === route.id && !g.places.length)
  const first = f.places[0], group = chosen ?? (place || first ? f.groups.find((g) => g.places.includes((place ?? first)!)) : f.groups.find((g) => g.look !== 'held') ?? f.groups[0])
  const shown = chosen ? undefined : place ?? first, id = shown?.id ?? group?.id, { stage, sheet } = useStage(id)
  const name = (g: Group) => (g.sentence ? <><b class="no">{g.sentence.number}</b> {g.sentence.text}</> : x.deaths), says = (g: Group) => (g.look === 'not-tried' && g.played > 0 ? x.partly : x.state[g.look] ?? '')
  const count = (g: Group) => (f.grouped ? x.some(g.moves, g.parted, g.moves - g.played) : undefined)
  const list = (title: string, look: Look) => { const all = f.groups.filter((g) => g.look === look); return all.length > 0 && <><h3>{title} <b>{all.length}</b></h3><ul class="doors">{all.map((g) => <DoorLink key={g.id} id={g.places[0]?.id ?? g.id} look={g.look} says={says(g)} what={name(g)} small={count(g)} on={g === group} />)}</ul></> }
  const title = shown ? x.title(shown.moves.length, shown.moves.length ? labelOf(w.steps)(shown.moves.at(-1)!) : '') : group?.sentence?.number ?? x.deaths
  // The storm of the plan, if the result brings it: the way that was played on the real code goes through it, up to where they part.
  const storm = useMemo(() => stormOf(page.data, { names: f.names, sentences: f.sentences, turns: [], parted: f.places.flatMap((p) => p.onStorm.slice(-1)) }, w.steps), [f]), [opening, setOpening] = useOpening(storm, page.id)
  const on = route.id === shown?.id ? route.at : undefined
  const aim = useMemo((): Aim => {
    if (!storm || !shown || route.id !== shown.id) return { kind: 'all' }
    const { path, start } = partingOf(shown, labelOf(w.steps))
    return { kind: 'path', path, nodes: shown.onStorm, at: Math.min(on ?? path.length, path.length), side: storm.pair ? 'after' : 'before', start, goesWrong: true, says: title }
  }, [storm, shown, route.id, on])
  const rest = page.untried.filter((u) => !page.reasons.includes(u))

  return <Frame page={page} mood={f.word === 'same' ? 'good' : f.word === 'differs' ? 'bad' : 'wait'} sheet={sheet} chosen={id ? title : ''}
    opening={opening} storm={storm && <StormPlate {...{ page, storm, aim, opening, setOpening }} onStep={(n) => { if (shown) step(shown.id, n) }} />}
    plate={<aside class="plate guard-plate sentences" aria-label={x.moves} inert={opening}>
      <h2>{x.moves}{aim.kind !== 'all' && <a href="#/">{w.steps.whole}</a>}</h2><p>{f.grouped ? x.lead : x.old}</p>
      {list(x.parted, 'broken')}{list(x.odd, 'not-counted')}{list(x.left, 'not-tried')}{list(x.same, 'held')}
    </aside>}>
    <Head look={LOOK[f.word]} question={x.question} word={x.word[f.word]} among={f.word === 'same' ? x.among : undefined}>
      {f.unproved && <p class="warn unproved">{x.unproved}</p>}
      <p class="said">{page.said}</p>
      <p>{x.played(f.played, f.moves)} {f.played > 0 && x.kills(f.kills)}</p>
      {page.reasons.length > 0 && (f.word === 'unknown' ? <section><h2>{w.missing}</h2><ul>{page.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul></section> : <Folded title={w.also} items={page.reasons} />)}
    </Head>
    {(shown || group) && <section class="stage" ref={stage} tabIndex={-1} aria-label={title}>
      {shown && <Switch ids={f.places.map((p) => p.id)} at={shown.id} label={x.place} prev={w.plan.prev} next={w.plan.next} />}
      {shown ? <Parting key={shown.id} {...{ w, f }} p={shown} title={title} at={on} onStep={(n) => step(shown.id, n)} />
        : <header><p class="says">{says(group!)}</p><h2>{group!.sentence ? <><span class="no">{group!.sentence.number}</span> {group!.sentence.text}</> : x.deaths}</h2></header>}
      {!shown && group?.look === 'not-counted' && <p class="warn">{x.once}</p>}
      {group && group.kinds.length > 0 && (shown ? <details><summary>{x.kinds} ({group.moves})</summary><Kinds g={group} w={w} /></details> : <div><h3>{x.kinds} ({group.moves})</h3><Kinds g={group} w={w} /></div>)}
    </section>}
    <ExamBox e={f.exam} w={w} rest={rest} />
    <section class="below"><Folded title={w.assumed} items={page.assumed} open={page.assumed.length < 5} /><Folded title={w.steps.names} items={f.names.all} /></section>
    <p class="quiet claim">{page.limits}</p>
  </Frame>
}

/** The moves up to the one that differs, and there the two values side by side. */
function Parting({ p, f, w, title, at, onStep }: { p: Place; f: Follow; w: Words; title: string; at?: number; onStep: (n: number) => void }) {
  const x = w.follow, t = w.steps, n = p.moves.length, said = f.groups.filter((g) => g.places.includes(p) && g.sentence).map((g) => g.sentence!)
  const value = (o: Place['offs'][number], v: string) => <span class="delta" key={o.raw}>{o.isAnswer ? x.answer : o.what}: <b>{v}</b></span>
  const rows = p.moves.map((m, i): TwinRow => i + 1 < n ? { left: <span><StepCell step={m} t={t} />{m.answer && <span class="delta">{t.answer(m.answer)}</span>}<Deltas all={m.changes} /></span>, right: <span class="still">{x.agrees}</span> }
    : { left: <span><StepCell step={m} t={t} /><span class="from-plan">{p.offs.map((o) => value(o, o.plan))}</span></span>, right: <span class="fate broken"><b>{x.here}</b>{p.offs.map((o) => value(o, o.code))}</span>, mark: 'end' })
  return <><header><p class="says">{x.state.broken}</p><h2>{title}</h2></header>
    <div class="versus sides"><div><h3>{x.heads[0]}</h3><p>{p.offs.map((o) => value(o, o.plan))}</p></div><div class="off"><h3>{x.heads[1]}</h3><p>{p.offs.map((o) => value(o, o.code))}</p></div></div>
    {said.map((s) => <p key={s.id}><b class="no">{s.number}</b> {s.text}</p>)}
    <Twin rows={rows} at={at} onStep={onStep} t={w.play} heads={<>{x.heads.map((h) => <div class="col-head" key={h}><b>{h}</b></div>)}</>} />
    <p class="quiet">{f.word === 'differs' ? x.decide : x.weak}</p></>
}
const Kinds = ({ g, w }: { g: Group; w: Words }) => <ul class="kinds">{g.kinds.map((k, i) => { const left = k.moves - k.played; return <li key={i}><StepCell step={k.step} t={w.steps} sources={false} /><span>{k.parted || left ? w.follow.some(k.moves, k.parted, left) : `${w.follow.count(k.moves)}, ${w.follow.allSame}`}</span></li> })}</ul>

/** An exam that cannot fail says nothing, so these two questions stand beside every result. */
function ExamBox({ e, w, rest }: { e: Exam; w: Words; rest: string[] }) {
  const x = w.follow, files = e.files.join(', ')
  const needs: Look = e.needsCode === 'yes' ? 'held' : e.needsCode === 'no' ? 'broken' : 'not-tried', finds: Look = e.finds === 'yes' || e.finds === 'line' ? 'held' : e.finds === 'no' ? 'broken' : 'not-tried'
  const found = e.finds === 'yes' ? x.findsOne.yes(e.found ? (e.found.isAnswer ? x.answer : e.found.what) : '?', e.found?.plan ?? '?', e.found?.code ?? '?') : e.finds === 'no' ? x.findsOne.no : e.finds === 'line' ? x.findsOne.line(e.line!.file, e.line!.line) : e.tried ? x.findsOne.lines(e.tried) : x.findsOne.none
  if (!e.known && !rest.length) return null
  return <section class="exam"><h2>{x.exam}</h2><dl class="three">
    {e.known && <><div><dt>{x.needs}</dt><dd><DoorSign state={needs} small />{x.needsCode[e.needsCode](files)}</dd></div>
      <div><dt>{x.finds}</dt><dd><DoorSign state={finds} small />{found}</dd></div></>}
    {rest.length > 0 && <div><dt>{x.rest}</dt><dd><ul>{rest.map((r, i) => <li key={i}>{r}</li>)}</ul></dd></div>}
  </dl></section>
}
