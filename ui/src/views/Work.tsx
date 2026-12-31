/** The first page of a run that carries the agent's summary: a short list, each row with its order, its way on the storm and a decision. */
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import type { Decision, PathStep, Result, WorkView } from '../types.ts'
import type { Messages } from '../i18n/en.ts'
import { useT } from '../i18n/index.ts'
import { actorLabel, Mark, ruleText, typing } from '../parts.tsx'
import type { Decided } from '../decide.ts'
import { asText, groupsOf, inOrder, type Group, type Row, untried } from '../work.ts'
import { usePlay } from '../play.ts'

export const CHOICES: Decision[] = ['plan', 'known', 'no']
type Shared = { r: Result; w: WorkView; decided: Decided; go: (p: string) => string }

const EvidenceTag = ({ x, t }: { x: Row; t: Messages }) => <span class={`evidence ev-${x.evidence}`}><Mark kind={x.evidence === 'red' || x.evidence === 'proved' ? 'broken' : x.evidence === 'none' ? 'untested' : 'held'} />{t.work.evidence[x.evidence]}</span>

export function WorkList({ r, w, decided, go, openId, stage, at, after, still, onStep, playing }: Shared & {
  openId?: string; /** The run whose map the open row walks on; null while it is on its way. */ stage: Result | null; at: number; after: boolean; still: boolean; onStep: (n: number) => void; /** The order plays by itself when the row opens. */ playing: boolean
}) {
  const t = useT(), { kind } = w.work, groups = groupsOf(w, r.runId), rows = groups.flatMap((g) => [...g.proven, ...g.open])
  const missed = untried(rows).length + w.work.notChecked.length, questions = [...new Set([...(w.work.questions ?? []), ...r.pendingDecisions])]
  const list = (some: Row[]) => <ol class="rows">{some.map((x) => <Item key={x.row.id} {...{ r, w, decided, go, x, stage, at, after, still, onStep, playing }} open={x.row.id === openId} />)}</ol>
  const proven = rows.filter((x) => x.confirmed).length
  return <>
    <header class="work-head">
      <h1>{w.work.title}</h1>
      {kind === 'debug' && <p>{t.work.debugLead(rows.length)}</p>}
      {kind === 'audit' && <p>{t.work.auditLead(proven, rows.length - proven)}</p>}
      {w.work.recommendation && <p class="advice"><b>{t.work.recommendation}:</b> {w.work.recommendation}</p>}
      {!!questions.length && <p><a href="#questions" onClick={(e) => { e.preventDefault(); document.getElementById('questions')?.scrollIntoView({ block: 'start', behavior: still ? 'auto' : 'smooth' }) }}>{t.work.waitingQuestions(questions.length)}</a></p>}
    </header>
    {rows.length > 0 && <div class="row-heads" aria-hidden="true"><span>{t.work.head.happens}</span><span>{t.work.head.known}</span><span>{t.work.head.test}</span><span>{t.work.head.decision}</span></div>}
    {!rows.length && <p>{t.work.empty}</p>}
    {kind !== 'audit' ? list(rows) : groups.map((g) => <section class="part" key={g.id} aria-label={g.title ?? t.work.other}>
      <h2>{g.title ?? t.work.other}</h2><PartNote g={g} t={t} />
      {!!g.proven.length && <><h3>{t.work.proven}</h3>{list(g.proven)}</>}
      {!!g.open.length && <><h3>{t.work.open}</h3>{list(g.open)}</>}
      {!g.proven.length && !g.open.length && <p>{t.work.noRows}</p>}
    </section>)}
    {!!questions.length && <section class="ask" id="questions"><h2>{t.work.questions}</h2><ul>{questions.map((q) => <li key={q}>{q}</li>)}</ul></section>}
    {kind === 'audit' && <section class="missed"><h2>{t.overview.unchecked}</h2>{w.work.notChecked.length ? <ul>{w.work.notChecked.map((q) => <li key={q}>{q}</li>)}</ul> : <p>{t.work.untriedNone}</p>}</section>}
    <a class="dash" href={go('unchecked')}>{missed ? t.work.untried(missed) : t.overview.allUnchecked}</a>
  </>
}

/** What a section rests on. A section without rows must not look clean when nobody tried anything. */
function PartNote({ g, t }: { g: Group; t: Messages }) {
  if (g.run === null) return <p class="quiet">{t.work.gone}</p>
  if (!g.run) return !g.mapped && !g.proven.length && !g.open.some((x) => x.check) ? <p class="quiet">{t.work.readOnly}</p> : null
  const b = t.binding[g.run.binding.state]
  return <p class="quiet">{g.run.draft && <b class="draft-word">{t.draft.word}. </b>}{g.run.before && `${t.verdict[g.run.before]}. `}{typeof b === 'string' ? b : b(g.run.binding.checked, g.run.binding.total)}.</p>
}

function Item({ r, w, decided, go, x, open, stage, at, after, still, onStep, playing }: Shared & { x: Row; open: boolean; stage: Result | null; at: number; after: boolean; still: boolean; onStep: (n: number) => void; playing: boolean }) {
  const t = useT(), { row } = x, d = decided[row.id], box = useRef<HTMLLIElement>(null), inside = useRef<HTMLElement>(null), id = `row-${row.id}`
  useLayoutEffect(() => {
    if (!open) return
    // The keys belong to the open row from now on, so the focus goes there. On the first page nothing is taken away from the reader.
    const fresh = !document.activeElement || document.activeElement === document.body
    if (!fresh) inside.current?.focus({ preventScroll: true })
    // The title belongs to the first row when the page opens with it: in a debug it is the symptom.
    if (fresh && !box.current?.previousElementSibling && !box.current?.closest('.part')) return
    // A row that does not fit is read from its beginning.
    const room = (innerWidth <= 900 ? 0 : box.current?.closest('.sheet')?.clientHeight ?? 0) - 170
    box.current?.scrollIntoView({ block: box.current.offsetHeight > room ? 'start' : 'nearest', behavior: still ? 'auto' : 'smooth' })
  }, [open])
  return <li ref={box} id={id} class={`${open ? 'open' : ''}${d ? ` is-${d}` : ''}`}>
    <h2><button type="button" class="row-line" aria-expanded={open} aria-controls={`${id}-more`} onClick={() => { location.hash = go(open ? 'work' : `work/${row.id}`) }}>
      <span class="happens">{row.happens}{x.run?.draft && !r.draft && <small class="draft-word">{t.draft.word}</small>}{!x.check ? <small>{t.work.offMap}</small> : !x.check.breaks.length && !x.finding && <small>{t.work.noBreakShort}</small>}</span>
      <span class={`known kn-${row.known}`}><i class="vh">{t.work.isNew}: </i>{t.work.known[row.known]}</span>
      <EvidenceTag x={x} t={t} />
      <span class="chosen">{d ? t.work.decided[d] : ''}</span>
    </button></h2>
    <section id={`${id}-more`} ref={inside} tabIndex={-1} hidden={!open} aria-label={row.happens}>{open && <Order key={after ? 'after' : 'before'} {...{ r, w, go, x, stage, at, after, onStep }} self={playing} />}</section>
  </li>
}

function Order({ w, go, x, stage, at, after, onStep, self }: { r: Result; w: WorkView; go: (p: string) => string; x: Row; stage: Result | null; at: number; after: boolean; onStep: (n: number) => void; self: boolean }) {
  const t = useT(), { row, check } = x, again = check?.afterFix, back = w.work.kind === 'debug' && !after
  const told: PathStep[] = after ? again?.path ?? [] : check?.path ?? [], own = check && row.story.length === check.path.length
  const n = check ? told.length : row.story.length, { play, step, toggle } = usePlay({ at, n: check ? n : 0, onStep, back, pace: back ? 950 : 1300, self: self && back })
  const lines = check ? told.map((s, i) => ({ k: i + 1, who: stage ? actorLabel(stage, s.actor) : '', text: own ? row.story[i] : s.label })) : row.story.map((text, i) => ({ k: i + 1, who: '', text }))
  const bad = !!check?.breaks.length || !!x.finding, stuck = x.finding?.ruleId === 'stuck'
  const broken = after ? again?.breaks ?? [] : check?.breaks ?? []
  const says = !check ? t.work.offMapLong : after ? (broken.length ? t.bug.moved : again?.replaced ? t.bug.gone : again?.refused ? t.bug.stopsHere : t.bug.endsWell)
    : broken.length ? t.work.breaks : stuck ? t.work.stuck : t.work.noBreak
  // Where the change makes no difference there is no second side to look at.
  const changes = !!again && !!(again.refused || again.differs || again.breaks.length)
  const about = `bugs/${row.finding}`
  return <>
    {check && !own && <p>{row.story.join(' ')}</p>}
    {again && changes && <div class="switch" role="group" aria-label={t.work.orders}>
      <a href={go(`work/${row.id}`)} aria-current={!after ? 'true' : undefined}>{t.work.before}</a><a href={go(`work/${row.id}/${again.path.length}/after`)} aria-current={after ? 'true' : undefined}>{t.work.after}</a></div>}
    <ol class={`order${check ? '' : ' untried'}${back ? ' back' : ''}`} reversed={back} aria-label={t.work.pieces}>
      {(back ? [...lines].reverse() : lines).map(({ k, who, text }) => {
        const inner = <><b>{k}</b>{who && <span class="who">{who}</span>}<span class="what">{text}{after && again?.differs?.index === k - 1 && <small>{t.bug.differs}</small>}</span></>
        const last = k === n && !after && bad
        return <li key={k} class={`${check && k === at ? 'now ' : ''}${check && (back ? k < at : k > at) ? 'later ' : ''}${last ? 'end' : ''}`}>
          {check ? <button type="button" onClick={() => step(k)} aria-current={k === at ? 'step' : undefined}>{inner}</button> : <div>{inner}</div>}</li>
      })}
      {after && again?.refused && <li class="refused"><div><Mark kind="BROKEN_MAP" /><span class="who">{stage ? actorLabel(stage, again.refused.actor) : ''}</span><span class="what"><s>{own ? row.story[told.length] : again.refused.label}</s><small>{t.bug.refused}</small></span></div></li>}
      {after && again?.instead.map((m) => <li class="instead" key={m.step}><div><b /><span class="who">{stage ? actorLabel(stage, m.actor) : ''}</span><span class="what">{m.label}<small>{t.bug.instead}</small></span></div></li>)}
    </ol>
    <p class={`verdict${broken.length || (!after && stuck) ? ' hot' : ''}`}>{!check && <><b>{t.work.offMap}.</b> </>}{broken.length ? <><b>{says}:</b> {stage ? broken.map((b) => ruleText(stage, b)).join(' ') : ''}</> : says}</p>
    {!!again?.because?.length && after && <p class="quiet">{t.bug.because}: {again.because.join('; ')}</p>}
    {check && n > 0 && <div class="controls">
      <button type="button" onClick={() => step(at - 1)} disabled={at <= 0}>{back ? t.work.earlier : t.bug.prev}</button>
      <button type="button" class="main" onClick={toggle}>{play ? t.bug.pause : back ? t.work.playBack : t.bug.play}</button>
      <button type="button" onClick={() => step(at + 1)} disabled={at >= n}>{back ? t.work.later : t.bug.next}</button>
      <span class="where">{at ? t.bug.of(at, n) : t.bug.start}</span>
    </div>}
    <dl class="about">
      <div class="first"><dt>{t.work.advice}</dt><dd>{row.advice}</dd></div>
      <div><dt>{t.work.state}</dt><dd>{x.confirmed ? t.work.states.confirmed : t.work.states[row.status]}</dd></div>
      <div><dt>{t.work.isNew}</dt><dd>{t.work.known[row.known]}</dd></div>
      <div><dt>{t.work.often}</dt><dd>{!row.often || row.often === 'unknown' ? t.work.oftenUnknown : row.often}</dd></div>
      <div><dt>{t.work.test}</dt><dd>{t.work.evidenceLong[x.evidence]}{row.test?.where && <> <code>{row.test.where}</code></>}</dd></div>
    </dl>
    {row.finding && x.run && <p><a href={stage && x.runId !== undefined ? `#/run/${encodeURIComponent(x.runId)}/${about}` : go(about)}>{t.work.details}</a></p>}
  </>
}

export type Said = { text: string; undo?: () => void; bad?: boolean } | null
/** Stays at the foot of the list: the three decisions while a row is open, how far one is, and the way to the list. */
export function DecisionBar({ r, w, decided, go, openId, said, onDecide, fixed }: Shared & { openId?: string; said: Said; onDecide: (d: Decision) => void; /** A copy in a file: nothing can be written. */ fixed: boolean }) {
  const t = useT(), all = w.work.rows.length, done = Object.keys(decided).length, words = { plan: t.work.plan, known: t.work.knew, no: t.work.no }
  return <div class="decide">
    {openId && !fixed && <div class="choices" role="group" aria-label={t.work.decide}>{CHOICES.map((d, i) =>
      <button type="button" key={d} aria-pressed={decided[openId] === d} aria-keyshortcuts={String(i + 1)} onClick={() => onDecide(d)}>{words[d]}<kbd aria-hidden="true">{i + 1}</kbd></button>)}</div>}
    <div class="foot">
      {r.draft && <b class="draft-word">{t.draft.word}</b>}<p role="status" class={said?.bad ? 'warn' : ''}>{said ? <>{said.text} {said.undo && <button type="button" class="link" onClick={said.undo}>{t.work.undo}</button>}</> : fixed ? t.work.readOnlyFile : t.work.progress(done, all)}</p>
      <a class="to-list" href={go('list')}>{t.work.toList}{said && !said.bad ? <span class="so-far"> {t.n(done)}/{t.n(all)}</span> : null}</a>
    </div>
    <p class="keys quiet">{fixed ? t.work.keysFile : t.work.keys}</p>
  </div>
}

/** Where the decisions end: what to do, ready to be taken along. */
export function TodoList({ r, w, decided, go }: Shared) {
  const t = useT(), rows = inOrder(w, r.runId), of = (d: Decision | null) => rows.filter((x) => (decided[x.row.id] ?? null) === d)
  const text = asText(w, r.runId, decided, { draft: t.draft.list, planned: t.work.planned, waiting: t.work.waiting, known: t.work.decided.known, no: t.work.decided.no, advice: t.work.advice, order: t.work.order, test: t.work.test, questions: t.work.questions, notChecked: t.overview.unchecked, tests: { red: t.work.evidence.red, green: t.work.evidence.green } })
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null), area = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { setCopied(null) }, [text])
  useEffect(() => { if (copied === 'no') { area.current?.focus(); area.current?.select() } }, [copied])
  const copy = () => { const no = () => setCopied('no'); try { navigator.clipboard.writeText(text).then(() => setCopied('yes'), no) } catch { no() } }
  const short = (title: string, list: Row[]) => !!list.length && <section><h2>{title}</h2><ul>{list.map((x) => <li key={x.row.id}><a href={go(`work/${x.row.id}`)}>{x.row.happens}</a></li>)}</ul></section>
  const plan = of('plan')
  return <>
    <header class="work-head"><h1>{t.work.listTitle}</h1><p>{t.work.counted(Object.keys(decided).length, rows.length)}</p></header>
    <div class="controls"><button type="button" class="main" onClick={copy}>{t.work.copy}</button><a href={go('work')}>{t.work.back}</a><span role="status">{copied === 'yes' ? t.work.copied : copied === 'no' ? t.work.copyFailed : ''}</span></div>
    {copied === 'no' && <textarea class="to-copy" ref={area} readOnly rows={10} value={text} aria-label={t.work.listTitle} />}
    <section><h2>{t.work.planned}</h2>{plan.length ? <ol class="planned">{plan.map((x) => <li key={x.row.id}><a href={go(`work/${x.row.id}`)}>{x.row.happens}</a><p>{x.row.advice}</p><EvidenceTag x={x} t={t} />{x.row.test?.where && <code>{x.row.test.where}</code>}</li>)}</ol> : <p>{t.work.listEmpty}</p>}</section>
    {short(t.work.waiting, of(null))}{short(t.work.decided.known, of('known'))}{short(t.work.decided.no, of('no'))}
    <a class="dash" href={go('unchecked')}>{t.overview.allUnchecked}</a>
  </>
}

export function useWorkKeys({ rows, openId, decide, goTo }: { rows: Row[]; openId?: string; decide: ((d: Decision) => void) | null; goTo: (row: string | null) => void }) {
  const ref = useRef({ rows, openId, decide, goTo }); ref.current = { rows, openId, decide, goTo }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const c = ref.current
      // A key that is held down must not decide one row after the other.
      if (e.repeat || typing(e) || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || document.querySelector('dialog[open], .plate.big, .tip.fixed')) return
      const at = c.rows.findIndex((x) => x.row.id === c.openId), n = +e.key
      if (e.key === 'n' && c.rows[at + 1]) c.goTo(c.rows[at + 1].row.id)
      else if (e.key === 'p' && at > 0) c.goTo(c.rows[at - 1].row.id)
      else if (e.key === 'Escape' && c.openId) { const line = document.querySelector<HTMLElement>(`#row-${CSS.escape(c.openId)} .row-line`); c.goTo(null); line?.focus() }
      else if (c.openId && n >= 1 && n <= CHOICES.length) c.decide?.(CHOICES[n - 1])
    }
    addEventListener('keydown', key); return () => removeEventListener('keydown', key)
  }, [])
}
