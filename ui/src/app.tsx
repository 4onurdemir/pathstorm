import { render } from 'preact'
import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { names as product } from '../../src/names.ts'
import type { Decision, Result, RunDetail, RunSummary, Verdict, WorkView } from './types.ts'
import { ApiError, embedded, getRun, getSettings, heldOpen, listRuns, Replaced, sendDecision } from './api.ts'
import { type Decided, decisionBox } from './decide.ts'
import { inOrder, nextOpen, withDots } from './work.ts'
import type { Messages } from './i18n/en.ts'
import { Lang, LANGS, pick, useT, when } from './i18n/index.ts'
import { type Aim, Plate } from './Plate.tsx'
import { DraftSign, Mark, Notice, typing, Written } from './parts.tsx'
import { Logo } from './Logo.tsx'
import { ruleText } from './parts.tsx'
import { wrong } from './words.ts'
import { homeOf, summary } from './judge.ts'
import { latest } from './latest.ts'
import { onShow } from './moves.ts'
import { Overview } from './views/Overview.tsx'
import { Bugs, split, type Telling } from './views/Bugs.tsx'
import { Changes, MapView, Rules, Unchecked } from './views/Other.tsx'
import { DecisionBar, type Said, TodoList, useWorkKeys, WorkList } from './views/Work.tsx'
import { Held } from './views/Held.tsx'
import { heldWords } from './i18n/holds.ts'
import { Live } from './views/Live.tsx'
import { Search } from './Search.tsx'

const VIEWS = ['overview', 'bugs', 'rules', 'changes', 'unchecked', 'map'] as const
/** With a summary of the agent the list comes first and the numbers last. `list` is where its decisions end. */
const WORK_VIEWS = ['work', 'unchecked', 'bugs', 'rules', 'changes', 'map', 'overview'] as const
type View = (typeof VIEWS)[number] | 'work' | 'list'
type Route = { run: string | null; /** Null: the first page of the run, whichever that is. */ view: View | null; arg?: string; at?: number; telling: Telling }

function read(): Route {
  const [, a, id, view, arg, at, telling] = location.hash.replace(/^#/, '').split('/').map((x) => { try { return decodeURIComponent(x) } catch { return x } })
  const run = a === 'run' && id ? id : embedded ? embedded.runId : null
  return { run, view: ([...WORK_VIEWS, 'list'] as string[]).includes(view) ? (view as View) : null, arg: arg || undefined, at: at === undefined ? undefined : Math.max(0, parseInt(at) || 0), telling: telling === 'after' ? 'after' : 'bug' }
}
const seen = (id: string) => { try { return !!localStorage.getItem(`played:${id}`) } catch { return false } }
const mark = (id: string) => { try { localStorage.setItem(`played:${id}`, '1') } catch { /* private window */ } }

function App() {
  const [route, setRoute] = useState(read), [asked, setAsked] = useState(0), [lang, setLang] = useState<string | null>(null), chosen = useRef<string | null>(null)
  useEffect(() => { const f = () => setRoute(read()); addEventListener('hashchange', f); /* The address may have changed between the first drawing and this line; the page would show another run than it names. */ f(); return () => removeEventListener('hashchange', f) }, [])
  // The language was chosen at installation. Only a server that does not know it leaves the choice to the run.
  useEffect(() => { void getSettings().then((s) => { if (chosen.current) return; chosen.current = s?.language ?? null; setLang(pick(s?.language)) }) }, [])
  useEffect(() => { if (lang) document.documentElement.lang = lang }, [lang])
  useEffect(() => heldOpen(({ runId, language }) => {
    if (language) { chosen.current = language; setLang(pick(language)) }
    if (onShow(runId, read().run) === 'ask again') setAsked((n) => n + 1)
    else location.hash = runId ? `#/run/${encodeURIComponent(runId)}` : '#/'
    window.focus()
  }), [])
  const suggest = useCallback((l?: string) => { if (!chosen.current) setLang(pick(l)) }, [])
  if (!lang) return null
  return <Lang.Provider value={LANGS[lang]}>{route.run ? <Run key={route.run} route={route} asked={asked} suggest={suggest} /> : <Runs />}</Lang.Provider>
}

const Name = ({ home, title }: { home?: boolean; title?: string }) => home && !embedded ? <a class="name" href="#/" title={title}><Logo /><span>{product.name}</span></a> : <span class="name"><Logo /><span>{product.name}</span></span>

function Failure({ e, retry }: { e: ApiError; retry: () => void }) {
  const t = useT().errors, body = t[`${e.kind}Body`]
  return <main class="sheet alone"><Notice title={t[e.kind]}><p>{typeof body === 'string' ? body : body(product.bin)}</p><p><button type="button" class="main" onClick={retry}>{t.retry}</button></p></Notice></main>
}

/** One line for the list. A planned fix never hides a bug, and a bug that is really fixed no longer reads as open. */
function outcome(r: RunSummary, t: Messages): { mark: Parameters<typeof Mark>[0]['kind']; says: string; more: string[] } {
  if (r.held) return { mark: r.held === 'held' ? 'held' : r.held === 'unknown' ? 'untested' : 'broken', says: r.held === 'held' ? heldWords[t.code]!.shortHeld : heldWords[t.code]!.verdict[r.held], more: [] }
  const c = r.findings.confirmed ?? 0, p = r.findings.possible ?? 0, w = t.runs
  if (r.state !== 'finished') return { mark: 'PARTIAL', says: r.state === 'running' ? w.running : w.interrupted, more: p ? [w.also(p)] : [] }
  const low = (v: Verdict) => t.verdict[v].charAt(0).toLocaleLowerCase(t.code) + t.verdict[v].slice(1)
  const bound = !r.binding || r.binding.state === 'UNBOUND' ? t.binding.UNBOUND : t.binding[r.binding.state](r.binding.checked, r.binding.total)
  const second = r.after ? [(r.codeChanged ? w.afterFix : w.planned)(low(r.after))] : []
  if (c) {
    const all = r.fixed === c
    return { mark: !all ? 'confirmed' : p ? 'possible' : r.after === 'NO_BUG_PATH' ? 'fixed' : r.after ?? 'UNDECIDED', says: all ? w.fixed(c) : r.fixed ? w.someFixed(c, r.fixed) : w.confirmed(c, r.codeChanged), more: [...(p ? [w.also(p)] : []), ...second, bound] }
  }
  if (r.before === 'BROKEN_MAP') return { mark: 'BROKEN_MAP', says: t.verdict.BROKEN_MAP, more: [bound] }
  if (p) return { mark: 'possible', says: w.possible(p, r.codeChanged), more: [...second, bound] }
  if (r.before !== 'NO_BUG_PATH') return { mark: r.before ?? 'UNDECIDED', says: t.verdict[r.before ?? 'UNDECIDED'], more: [...second, bound] }
  if (r.after && r.after !== 'NO_BUG_PATH') return { mark: r.after, says: second[0], more: [bound] }
  return bound === t.binding.UNBOUND ? { mark: 'NO_BUG_PATH', says: w.cleanUnbound, more: [] } : { mark: 'NO_BUG_PATH', says: w.clean, more: [bound] }
}

function Runs() {
  const t = useT(), [runs, setRuns] = useState<RunSummary[] | null>(null), [err, setErr] = useState<ApiError | null>(null)
  const load = () => { setErr(null); listRuns().then(setRuns, (e) => setErr(e instanceof ApiError ? e : new ApiError('bad-data'))) }
  useEffect(() => { load(); const id = setInterval(() => { if (!document.hidden) listRuns().then((r) => { setErr(null); setRuns(r) }, () => {}) }, 5000); return () => clearInterval(id) }, [])
  useEffect(() => { document.title = `${t.runs.title}, ${product.name}` }, [t])
  return <div class="shell"><header class="bar"><Name /></header>
    {err && !runs ? <Failure e={err} retry={load} /> : <main class="sheet alone">
      {runs && !runs.length ? <Notice title={t.runs.empty}><p>{t.runs.emptyBody(product.bin)}</p></Notice> : <h1>{t.runs.title}</h1>}
      {runs && <ul class="runs">{runs.map((r) => <li key={r.runId}><a href={`#/run/${encodeURIComponent(r.runId)}`}>
        <Mark kind={outcome(r, t).mark} />
        <span class="run-main"><b>{r.work?.title ?? r.title}</b>{r.draft && <small class="draft-word">{t.draft.word}: {t.draft.says}</small>}<small>{r.held && `${heldWords[t.code]!.question} `}{r.work && `${t.work.tab[r.work.kind]}, `}{when(r.startedAt, t)}{r.states && !r.work ? `, ${t.runs.situations(r.states)}` : ''}</small></span>
        <span class="run-says"><b>{outcome(r, t).says}</b>{r.work && <small>{t.work.progress(r.work.decided, r.work.rows)}</small>}{outcome(r, t).more.map((x) => <small key={x}>{x}</small>)}</span></a></li>)}</ul>}
    </main>}</div>
}

function Run(p: { route: Route; asked: number; suggest: (l?: string) => void }) {
  const id = p.route.run!, [d, setD] = useState<RunDetail | null>(null), [err, setErr] = useState<ApiError | null>(null), t = useT(), answers = useMemo(latest, [id])
  const load = useCallback(() => {
    setErr(null)
    answers.ask(getRun(id), (x) => { p.suggest(x.held ? undefined : x.state === 'finished' ? x.result.map.language : x.map?.language); setD(x) }, (e) => setErr(e instanceof ApiError ? e : new ApiError('bad-data')))
  }, [id])
  useEffect(load, [load, p.asked])
  useEffect(() => () => answers.drop(), [answers])
  const bar = (title: string, draft = false) => <header class="bar"><Name home title={t.nav.runs} /><span class="title">{title}</span>{draft && <DraftSign />}</header>
  if (err) return <div class="shell">{bar('')}<Failure e={err} retry={load} /></div>
  if (!d) return <div class="shell">{bar('')}</div>
  if (d.held) {
    const path = (x: string) => `#/run/${encodeURIComponent(id)}/${x}`
    return <div class="shell">{bar('')}<Title text={d.held.settings.mustNotHappen} /><Held h={d.held} arg={p.route.arg} at={p.route.at} href={path} quietly={(x) => { history.replaceState(null, '', path(x)); dispatchEvent(new HashChangeEvent('hashchange')) }} /></div>
  }
  if (d.state === 'finished') return <Report r={d.result} route={p.route} reload={load} />
  return <div class="shell">{bar(d.map?.title ?? id, d.draft)}<Live id={id} map={d.map} interrupted={d.state === 'interrupted'} onFinished={load} key={t.code} /></div>
}

function Title({ text }: { text: string }) { useEffect(() => { document.title = `${text}, ${product.name}` }, [text]); return null }

/** The run whose map an open row walks on. Null while it is loading or when it is gone. */
function useStage(r: Result, w: WorkView | undefined, id: string | undefined): Result | null {
  const [other, setOther] = useState<Result | null>(null), away = id !== undefined && id !== r.runId
  useEffect(() => {
    if (!away || other?.runId === id) return
    const answers = latest()
    answers.ask(getRun(id), (d) => setOther(d.state === 'finished' ? d.result ?? null : null), () => setOther(null))
    return () => answers.drop()
  }, [id, away])
  const base = !away ? r : other?.runId === id ? other : null
  return useMemo(() => base && withDots(base, w?.dots[base.runId]), [base, w])
}

/** Decisions of the list: on the page at once, in the file right after. */
function useDecisions(r: Result, w: WorkView | undefined, reload: () => void) {
  const t = useT(), [decided, setDecided] = useState<Decided>(w?.decisions ?? {}), [said, setSaid] = useState<Said>(null)
  const box = useMemo(() => decisionBox(w?.decisions ?? {}, (row, d) => sendDecision(r.runId, w!.id, row, d), setDecided), [r.runId, w?.id])
  useEffect(() => { setDecided(w?.decisions ?? {}) }, [box])
  const set = (row: string, d: Decision | null) => box.set(row, d).catch((e) => { if (e instanceof Replaced) { setSaid({ text: t.work.replaced }); reload() } else setSaid({ text: t.work.notSaved, bad: true }) })
  return { decided, now: box.now, set, said, setSaid }
}

function Report({ r, route, reload }: { r: Result; route: Route; reload: () => void }) {
  const t = useT(), s = useMemo(() => summary(r), [r]), w = r.work
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  const worth = s.now.verdict !== 'BROKEN_MAP' && r.explorations.length > 0
  const views = w ? WORK_VIEWS : VIEWS, view: View = route.view && (w || (route.view !== 'work' && route.view !== 'list')) ? route.view : views[0]
  const [opening, setOpening] = useState(() => worth && !still && !w && view === 'overview' && !seen(r.runId))
  // The opening belongs to the overview. Whoever leaves it, with the back button for example, has seen enough.
  const playing = opening && view === 'overview'
  useEffect(() => playing ? () => setOpening(false) : undefined, [playing])
  const [search, setSearch] = useState(false), sheet = useRef<HTMLElement>(null)
  const href = (path: string) => `#/run/${encodeURIComponent(r.runId)}/${path}`
  const go = (path: string) => { location.hash = href(path) }
  const quietly = (path: string) => { history.replaceState(null, '', href(path)); dispatchEvent(new HashChangeEvent('hashchange')) }
  const { arg } = route
  const bugs = s.confirmed.length + s.possible.length

  // The row on screen, its step and the map it walks on.
  const rows = useMemo(() => w ? inOrder(w, r.runId) : [], [w]), row = view === 'work' ? rows.find((x) => x.row.id === arg) : undefined, back = w?.work.kind === 'debug'
  const stage = useStage(r, w, row?.runId), { decided, now, set, said, setSaid } = useDecisions(r, w, reload)
  const later = !!row?.check?.afterFix && route.telling === 'after', way = row?.check ? (later ? row.check.afterFix!.path : row.check.path) : [], ends = way.length
  // Told from the result: at first only the end is lit, then the order plays back. Without motion all of it is there at once.
  const rowAt = Math.min(route.at ?? (back && !later && still ? 0 : ends), ends)
  const toRow = (id: string | null) => { setSaid(null); go(id ? `work/${encodeURIComponent(id)}` : 'work') }
  const onRowStep = (n: number) => { if (row) quietly(`work/${row.row.id}/${n}${later ? '/after' : ''}`) }
  // A symptom has its first order on the storm from the start.
  useEffect(() => { if (back && view === 'work' && !arg && rows[0]) quietly(`work/${rows[0].row.id}`) }, [])
  const quietUntil = useRef(0)
  const onDecide = (d: Decision, key = false) => {
    // The buttons stay where they are while the row changes: the second half of a double click is no decision about the next row.
    if (!row || (!key && performance.now() < quietUntil.current)) return
    const { id, happens } = row.row, old = now()[id] ?? null, next = old === d ? null : d
    void set(id, next)
    const undo = () => { setSaid(null); void set(id, old); go(`work/${id}`) }
    setSaid(next ? { text: `${t.work.decided[next]}: ${happens}`, undo } : null)
    if (old !== null) return
    quietUntil.current = performance.now() + 450
    const to = nextOpen(rows, now(), id)
    go(to ? `work/${to}` : 'list')
  }
  useWorkKeys({ rows: view === 'work' ? rows : [], openId: row?.row.id, decide: embedded ? null : (d) => onDecide(d, true), goTo: toRow })

  // The bug on screen and its step.
  const finding = view === 'bugs' ? r.findings.find((f) => f.id === arg) ?? [...s.confirmed, ...s.possible, ...r.findings][0] : undefined
  const home = finding && homeOf(finding, r)
  const after = !!finding && route.telling === 'after' && home?.side !== 'after'
  const told = finding ? (after ? finding.afterFix?.path ?? [] : finding.path) : [], len = split(told).steps.length
  const at = Math.min(route.at ?? len, len)
  const onStep = (n: number) => { if (finding) quietly(`bugs/${finding.id}/${n}${after ? '/after' : ''}`) }
  const aim = useMemo<Aim>(() => {
    if (row) {
      const c = row.check, hurts = !!c?.breaks.length || !!row.finding
      if (!c) return { kind: 'all', note: t.work.offMap }
      if (!stage) return { kind: 'all', note: row.run ? t.work.loading : t.work.gone }
      if (!way.length) return { kind: 'all' }
      return { kind: 'path', path: way, nodes: later ? c.afterFix!.nodes : c.nodes, at: rowAt, side: later ? 'after' : c.side, start: c.start, back: back && !later, goesWrong: later ? !!c.afterFix!.breaks.length : hurts, says: later ? t.bug.saysAfter : row.row.happens }
    }
    if (finding && len) return { kind: 'path', ruleId: after ? undefined : finding.ruleId, path: told, nodes: after ? finding.afterFix?.nodes : undefined, at, side: after ? 'after' : home?.side, start: home?.start, goesWrong: !after || !!finding.afterFix?.breaks?.length, says: after ? (finding.afterFix?.breaks?.length ? ruleText(r, finding.afterFix.breaks[0]) : t.bug.saysAfter) : wrong(finding) || ruleText(r, finding.ruleId) }
    return view === 'rules' && arg ? { kind: 'rule', id: arg } : view === 'map' && arg ? { kind: 'step', id: arg } : { kind: 'all' }
  }, [finding, row, stage, rowAt, later, at, view, arg, after, t])

  useEffect(() => { document.title = `${r.draft && w ? `${t.draft.word}: ` : ''}${w?.work.title ?? r.map.title}, ${product.name}` }, [r])
  useEffect(() => { if (!opening && !w) mark(r.runId) }, [opening])
  useEffect(() => {
    if (view === 'rules' && arg) document.getElementById(`rule-${arg}`)?.scrollIntoView({ block: 'nearest' }); else if (view !== 'work' && (view !== 'map' || !arg)) sheet.current?.scrollTo(0, 0)
    if (innerWidth < 900 && view !== 'work' && !(view === 'rules' && arg) && !(view === 'map' && arg)) scrollTo(0, 0)
    document.querySelector('.tabs [aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' })
  }, [view, arg])
  useEffect(() => { if (view === 'work' && !arg) { sheet.current?.scrollTo(0, 0); if (innerWidth < 900) scrollTo(0, 0) } }, [view])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || typing(e) || document.querySelector('dialog[open]')) return
      if (e.key === '/') { e.preventDefault(); setSearch(true) }
      // With a list the numbers decide about its rows, so they never lead to another page.
      const n = +e.key; if (!w && n >= 1 && n <= VIEWS.length) go(VIEWS[n - 1])
    }
    addEventListener('keydown', key); return () => removeEventListener('keydown', key)
  }, [r])

  const tabs = views.map((id) => ({ id, label: id === 'work' ? t.work.tab[w!.work.kind] : t.nav[id] })), tab = view === 'list' ? 'work' : view
  const shared = w && { r, w, decided, go: href }
  const body = view === 'work' && shared ? <WorkList {...shared} openId={row?.row.id} stage={row ? stage : null} at={rowAt} after={later} still={still} onStep={onRowStep} playing={back && !still && route.at === undefined} />
    : view === 'list' && shared ? <TodoList {...shared} />
    : view === 'bugs' ? <Bugs r={r} id={finding?.id} at={at} telling={after ? 'after' : 'bug'} go={href} onStep={onStep} /> : view === 'rules' ? <Rules r={r} go={href} sel={arg} /> : view === 'changes' ? <Changes r={r} go={href} />
    : view === 'unchecked' ? <Unchecked r={r} go={href} /> : view === 'map' ? <MapView r={r} go={href} sel={arg} /> : <Overview r={r} go={href} />
  const own = useMemo(() => withDots(r, w?.dots[r.runId]), [r]), shown = row ? stage ?? own : own
  const partly = !r.draft && Object.values(w?.runs ?? {}).some((x) => x?.draft)
  return <div class={`shell${playing ? ' is-opening' : ''}${r.draft ? ' is-draft' : ''}`}>
    <header class="bar" inert={playing}>
      <Name home title={t.nav.runs} />
      <nav class="tabs" aria-label={t.nav.main}>{tabs.map((x) => <a key={x.id} href={href(x.id)} aria-current={tab === x.id ? 'page' : undefined}><span>{x.label}</span>{x.id === 'bugs' && !w && bugs > 0 && <span class="n">{t.n(bugs)}</span>}</a>)}</nav>
      <span class="grow" />
      <button type="button" class="find" onClick={() => setSearch(true)}>{t.nav.search}<kbd>/</kbd></button>
      {(r.draft || partly) && <DraftSign some={partly} />}
    </header>
    <div class={`run view-${view}${row ? ' has-row' : ''}`}>
      <main class="sheet" ref={sheet} inert={playing} tabIndex={-1}><Written language={r.map.language} />{body}
        {view === 'work' && shared && rows.length > 0 && <DecisionBar {...shared} openId={row?.row.id} said={said} onDecide={(d) => onDecide(d)} fixed={!!embedded} />}</main>
      {r.explorations.length > 0 && <Plate key={shown.runId} result={shown} aim={aim} draft={!!shown.draft} opening={playing} plain={view === 'work' || view === 'list'} first={w && w.work.kind !== 'design' ? 'before' : undefined} onDone={() => setOpening(false)} onReplay={() => { if (view !== 'overview') go('overview'); setOpening(true) }} onStep={row ? onRowStep : onStep} />}
    </div>
    <Search r={r} pages={tabs} open={search} onClose={() => setSearch(false)} go={go} />
  </div>
}

render(<App />, document.getElementById('app')!)
