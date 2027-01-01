/** "Does the plan hold?" What was found stands first, step by step; every sentence of the plan is a door. Where the plan is silent, the question to the reader is the largest thing on the page. */
import { useMemo } from 'preact/hooks'
import type { Aim } from '../Plate.tsx'
import { Twin, type TwinRow } from '../twin.tsx'
import type { Page } from './data.ts'
import { DoorLink, Folded, Frame, Head, useRoute, useStage } from './frame.tsx'
import { type Finding, type Plan, planOf, type Sentence } from './plan.ts'
import { ChangeCell, Facts, labelOf, StepCell, Switch } from './steps.tsx'
import { pathOf, stormOf } from './storm.ts'
import { StormPlate, useOpening } from './Storm.tsx'
import { WORDS, type Words } from './words.ts'

const KINDS = ['breaks', 'hole', 'disagree', 'never-ends'] as const
const LOOK = { holds: 'held', breaks: 'broken', hole: 'asks', disagree: 'broken', 'never-ends': 'stuck', unsure: 'not-tried' } as const
const isFinding = (x: Finding | Sentence | undefined): x is Finding => !!x && 'kind' in x

export function PlanPage({ page }: { page: Page }) {
  const p = useMemo(() => planOf(page.data, page.lang), [page]), w = WORDS[page.lang], x = w.plan
  const { route, step } = useRoute(), door = p.findings.find((f) => f.id === route.id) ?? p.sentences.find((s) => s.id === route.id) ?? p.first, { stage, sheet } = useStage(door?.id)
  const title = (f: Finding) => f.kind === 'hole' ? (f.dies ? x.askDies : x.ask(f.step)) : f.kind === 'never-ends' ? x.circle : f.kind === 'disagree' ? f.about : f.sentences[0]!.text || f.sentences[0]!.number
  const says = (d: Finding | Sentence) => (isFinding(d) && d.kind === 'disagree' ? x.contradicts : x.state[d.look] ?? '')
  const counts = KINDS.map((k) => [k, p.findings.filter((f) => f.kind === k).length] as const).filter(([, n]) => n > 0).map(([k, n]) => x.counts[k](n)).join(', ')
  const on = route.id === door?.id ? route.at : undefined

  // At first the whole storm is there. Whoever looks at something that was found sees its way through it.
  const storm = useMemo(() => stormOf(page.data, { ...p, turns: p.findings.flatMap((f) => f.turns) }, w.steps), [p]), [opening, setOpening] = useOpening(storm, page.id)
  // The storm also shows what lies behind a broken promise, so it can hold more than the verdict needed. One number stands on the page.
  const situations = storm?.result.explorations.at(-1)!.states ?? p.situations
  const aim = useMemo((): Aim => {
    if (!storm || !door || route.id !== door.id) return { kind: 'all' }
    const { explorations } = storm.result
    if (!isFinding(door)) return explorations[0]!.sample.nodes.some((x) => x.bad.includes(door.number)) ? { kind: 'rule', id: door.number } : { kind: 'all' }
    const { path, start } = pathOf(door, labelOf(w.steps))
    return path.length ? { kind: 'path', path, nodes: door.onStorm, at: Math.min(on ?? path.length, path.length), side: storm.pair ? 'after' : 'before', start, goesWrong: true, says: door.kind === 'breaks' ? w.steps.broken(title(door)) : title(door) } : { kind: 'all' }
  }, [storm, door, route.id, on])

  const text = (s: Sentence) => <><b class="no">{s.number}</b> {s.text}</>
  const list = (name: string, all: Sentence[], note?: string) => all.length > 0 && <><h3>{name} <b>{all.length}</b></h3>{note && <p>{note}</p>}<ul class="doors">{all.map((s) => <DoorLink key={s.id} id={s.id} look={s.look} says={says(s)} what={text(s)} on={s === door} />)}</ul></>
  const found = new Set(p.findings.flatMap((f) => f.sentences)), rest = p.sentences.filter((s) => !found.has(s))

  return <Frame page={page} mood={p.word === 'holds' ? 'good' : p.word === 'hole' || p.word === 'unsure' ? 'wait' : 'bad'} sheet={sheet} chosen={door ? `${says(door)}. ${isFinding(door) ? title(door) : door.number}` : ''}
    opening={opening} storm={storm && <StormPlate {...{ page, storm, aim, opening, setOpening }} onStep={(n) => { if (door) step(door.id, n) }} />}
    plate={<aside class="plate guard-plate sentences" aria-label={w.steps.sentences} inert={opening}>
      <h2>{w.steps.sentences}{aim.kind !== 'all' && <a href="#/">{w.steps.whole}</a>}</h2><p>{x.lead}</p>
      {p.findings.length > 0 && <><h3>{x.found} <b>{p.findings.length}</b></h3><ul class="doors">{p.findings.map((f) => <DoorLink key={f.id} id={f.id} look={f.look} says={says(f)} on={f === door}
        what={f.kind === 'breaks' ? text(f.sentences[0]!) : f.kind === 'disagree' ? <><b class="no">{f.sentences.map((s) => s.number).join(', ')}</b> {f.about}</> : title(f)} />)}</ul></>}
      {list(x.untried, rest.filter((s) => s.look === 'not-tried'))}
      {list(x.open, rest.filter((s) => s.look === 'not-counted'), p.stopped ? x.halfway : undefined)}
      {list(x.kept, rest.filter((s) => s.look === 'held'), p.findings.length ? x.behind : undefined)}
    </aside>}>
    <Head look={LOOK[p.word]} question={x.question} word={x.word[p.word]} among={p.word === 'holds' ? x.among : undefined} quiet={p.word === 'hole'}>
      <p class="said">{page.said}</p>
      <p>{[p.findings.length > 1 && `${counts.charAt(0).toLocaleUpperCase(page.lang)}${counts.slice(1)}.`, situations > 0 && x.situations(situations)].filter(Boolean).join(' ')}</p>
      {page.reasons.length > 0 && (p.word === 'unsure' ? <section><h2>{w.missing}</h2><ul>{page.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul></section> : <Folded title={w.also} items={page.reasons} />)}
    </Head>
    {door && <section class={`stage${isFinding(door) ? ` is-${door.kind}` : ''}`} ref={stage} tabIndex={-1} aria-label={isFinding(door) ? title(door) : door.number}>
      {isFinding(door) && <Switch ids={p.findings.map((f) => f.id)} at={door.id} label={x.finding} prev={x.prev} next={x.next} />}
      {isFinding(door) ? <Found key={door.id} {...{ w, p }} f={door} title={title(door)} says={says(door)} at={on} onStep={(n) => step(door.id, n)} /> : <Told s={door} w={w} p={p} says={says(door)} />}
    </section>}
    <section class="below">
      <Folded title={w.assumed} items={page.assumed} open={page.assumed.length < 5} />
      {p.loose.length > 0 && <Folded title={x.loose} items={p.loose} />}
      <Folded title={w.steps.names} items={p.names.all} />
    </section>
    <p class="quiet claim">{page.limits}</p>
  </Frame>
}

/** A sentence of the plan, and what the data says for it. */
function Told({ s, w, p, says }: { s: Sentence; w: Words; p: Plan; says: string }) {
  const x = w.plan
  return <><header><p class="says">{says}</p><h2><span class="no">{s.number}</span> {s.text}</h2></header>
    <p>{s.look === 'not-tried' ? x.notTried : p.stopped ? x.halfway : s.look === 'held' ? x.fine : ''}</p>
    {s.doubts.length > 0 && s.look !== 'not-tried' && <div><h3>{x.unclear}</h3><ul>{s.doubts.map((d, i) => <li key={i}>{d}</li>)}</ul></div>}
    <Tried s={s} x={x} /></>
}
const Tried = ({ s, x, folded }: { s: Sentence; x: Words['plan']; folded?: boolean }) => !s.says.length ? null : folded ? <details><summary>{s.number}: {x.tried} ({s.says.length})</summary><p class="quiet">{x.triedLead}</p><ul>{s.says.map((t, i) => <li key={i}>{t}</li>)}</ul></details>
  : <div><h3>{x.tried}</h3><p class="quiet">{x.triedLead}</p><ul>{s.says.map((t, i) => <li key={i}>{t}</li>)}</ul></div>

function Found({ f, w, title, says, at, onStep }: { f: Finding; w: Words; p: Plan; title: string; says: string; at?: number; onStep: (n: number) => void }) {
  const x = w.plan, t = w.steps
  const rows: TwinRow[] = f.steps.map((s, i) => ({ left: <StepCell step={s} t={t} />, right: <ChangeCell step={s} t={t} />, mark: f.kind === 'never-ends' && i >= f.back ? 'round' : '' }))
  const fate = (kind: string, said: string) => <span class={`fate ${kind}`}><b>{said}</b></span>
  if (f.kind === 'breaks') {
    if (!rows.length) rows.push({ left: <span>{x.atStart}</span>, right: <span /> })
    rows.push({ left: fate('broken', x.brokenEnd(f.sentences[0]!.number)), right: <span class="fate broken"><Facts all={f.broken} /></span>, mark: 'end' })
  } else if (f.kind === 'never-ends') rows.push({ left: fate('stuck', x.circleEnd(f.back + 1)), right: <span />, mark: 'end' })
  else rows.push({ left: <StepCell step={{ text: f.step, dies: f.kind === 'hole' && f.dies, raw: f.raw }} t={t} />, right: fate(f.kind === 'hole' ? 'stuck' : 'broken', f.kind === 'hole' ? x.silentEnd : x.disagreeEnd), mark: 'end' })
  const all = [...new Set([...f.sentences, ...(f.kind === 'hole' ? f.near ?? [] : [])])]
  return <>
    <header><p class="says">{says}</p><h2 class={f.kind === 'hole' ? 'question' : undefined}>{f.kind === 'breaks' && f.sentences[0]!.text && <><span class="no">{f.sentences[0]!.number}</span> </>}{title}</h2></header>
    {f.kind === 'hole' && <><p class="you">{x.askYou}</p>{f.now.length > 0 && <div class="this-moment"><h3>{x.now}</h3><ul class="facts">{f.now.map((v) => <li key={v.name}><span>{v.name}</span> <b>{v.value}</b></li>)}</ul></div>}{f.places > 1 && <p class="quiet">{x.places(f.places)}</p>}</>}
    {f.kind === 'disagree' && <div class={f.sentences.length > 1 ? 'versus' : ''}>{f.sentences.map((s) => <div key={s.id}><h3>{f.sentences.length > 1 ? s.number : x.sameTwice}</h3><p>{s.text || s.number}</p></div>)}</div>}
    {f.kind === 'disagree' && f.places && <p class="raw-name">{f.places}</p>}
    <Twin rows={rows} at={at} onStep={onStep} t={w.play} heads={<>{x.heads.map((h) => <div class="col-head" key={h}><b>{h}</b></div>)}</>} />
    {f.kind === 'hole' && f.near && (f.near.length ? <div><h3>{x.near}</h3><ul>{f.near.map((s) => <li key={s.id}><b>{s.number}</b> {s.text}</li>)}</ul></div> : <p class="quiet">{x.nearNone}</p>)}
    {all.map((s) => <Tried key={s.id} s={s} x={x} folded />)}
  </>
}
