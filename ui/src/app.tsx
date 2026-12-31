import { render } from 'preact'
import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { names as product } from '../../src/names.ts'
import type { Result, RunDetail, RunSummary, Verdict } from './types.ts'
import { ApiError, embedded, getRun, getSettings, heldOpen, listRuns } from './api.ts'
import type { Messages } from './i18n/en.ts'
import { Lang, LANGS, pick, useT, when } from './i18n/index.ts'
import { type Aim, Plate } from './Plate.tsx'
import { Mark, Notice, typing, Written } from './parts.tsx'
import { Logo } from './Logo.tsx'
import { ruleText } from './parts.tsx'
import { wrong } from './words.ts'
import { homeOf, summary } from './judge.ts'
import { latest } from './latest.ts'
import { onShow } from './moves.ts'
import { Overview } from './views/Overview.tsx'
import { Bugs, split, type Telling } from './views/Bugs.tsx'
import { Changes, MapView, Rules, Unchecked } from './views/Other.tsx'
import { Live } from './views/Live.tsx'
import { Search } from './Search.tsx'

const VIEWS = ['overview', 'bugs', 'rules', 'changes', 'unchecked', 'map'] as const
type View = (typeof VIEWS)[number]
type Route = { run: string | null; view: View; arg?: string; at?: number; telling: Telling }

function read(): Route {
  const [, a, id, view, arg, at, telling] = location.hash.replace(/^#/, '').split('/').map((x) => { try { return decodeURIComponent(x) } catch { return x } })
  const run = a === 'run' && id ? id : embedded ? embedded.runId : null
  return { run, view: VIEWS.includes(view as View) ? (view as View) : 'overview', arg: arg || undefined, at: at === undefined ? undefined : Math.max(0, parseInt(at) || 0), telling: telling === 'after' ? 'after' : 'bug' }
}
const seen = (id: string) => { try { return !!localStorage.getItem(`played:${id}`) } catch { return false } }
const mark = (id: string) => { try { localStorage.setItem(`played:${id}`, '1') } catch { /* private window */ } }

function App() {
  const [route, setRoute] = useState(read), [asked, setAsked] = useState(0), [lang, setLang] = useState<string | null>(null), chosen = useRef<string | null>(null)
  useEffect(() => { const f = () => setRoute(read()); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) }, [])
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
        <span class="run-main"><b>{r.title}</b><small>{when(r.startedAt, t)}{r.states ? `, ${t.runs.situations(r.states)}` : ''}</small></span>
        <span class="run-says"><b>{outcome(r, t).says}</b>{outcome(r, t).more.map((x) => <small key={x}>{x}</small>)}</span></a></li>)}</ul>}
    </main>}</div>
}

function Run(p: { route: Route; asked: number; suggest: (l?: string) => void }) {
  const id = p.route.run!, [d, setD] = useState<RunDetail | null>(null), [err, setErr] = useState<ApiError | null>(null), t = useT(), answers = useMemo(latest, [id])
  const load = useCallback(() => {
    setErr(null)
    answers.ask(getRun(id), (x) => { p.suggest(x.state === 'finished' ? x.result.map.language : x.map?.language); setD(x) }, (e) => setErr(e instanceof ApiError ? e : new ApiError('bad-data')))
  }, [id])
  useEffect(load, [load, p.asked])
  useEffect(() => () => answers.drop(), [answers])
  const bar = (title: string) => <header class="bar"><Name home title={t.nav.runs} /><span class="title">{title}</span></header>
  if (err) return <div class="shell">{bar('')}<Failure e={err} retry={load} /></div>
  if (!d) return <div class="shell">{bar('')}</div>
  if (d.state === 'finished') return <Report r={d.result} route={p.route} />
  return <div class="shell">{bar(d.map?.title ?? id)}<Live id={id} map={d.map} interrupted={d.state === 'interrupted'} onFinished={load} key={t.code} /></div>
}

function Report({ r, route }: { r: Result; route: Route }) {
  const t = useT(), s = useMemo(() => summary(r), [r])
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  const worth = s.now.verdict !== 'BROKEN_MAP' && r.explorations.length > 0
  const [opening, setOpening] = useState(() => worth && !still && route.view === 'overview' && !seen(r.runId))
  // The opening belongs to the overview. Whoever leaves it, with the back button for example, has seen enough.
  const playing = opening && route.view === 'overview'
  useEffect(() => playing ? () => setOpening(false) : undefined, [playing])
  const [search, setSearch] = useState(false), sheet = useRef<HTMLElement>(null)
  const href = (path: string) => `#/run/${encodeURIComponent(r.runId)}/${path}`
  const go = (path: string) => { location.hash = href(path) }
  const { view, arg } = route
  const bugs = s.confirmed.length + s.possible.length

  // The bug on screen and its step.
  const finding = view === 'bugs' ? r.findings.find((f) => f.id === arg) ?? [...s.confirmed, ...s.possible, ...r.findings][0] : undefined
  const home = finding && homeOf(finding, r)
  const after = !!finding && route.telling === 'after' && home?.side !== 'after'
  const told = finding ? (after ? finding.afterFix?.path ?? [] : finding.path) : [], len = split(told).steps.length
  const at = Math.min(route.at ?? len, len)
  const onStep = (n: number) => { if (finding) { history.replaceState(null, '', href(`bugs/${finding.id}/${n}${after ? '/after' : ''}`)); dispatchEvent(new HashChangeEvent('hashchange')) } }
  const aim = useMemo<Aim>(() => finding && len ? { kind: 'path', ruleId: after ? undefined : finding.ruleId, path: told, nodes: after ? finding.afterFix?.nodes : undefined, at, side: after ? 'after' : home?.side, start: home?.start, goesWrong: !after || !!finding.afterFix?.breaks?.length, says: after ? (finding.afterFix?.breaks?.length ? ruleText(r, finding.afterFix.breaks[0]) : t.bug.saysAfter) : wrong(finding) || ruleText(r, finding.ruleId) }
    : view === 'rules' && arg ? { kind: 'rule', id: arg } : view === 'map' && arg ? { kind: 'step', id: arg } : { kind: 'all' }, [finding, at, view, arg, after, t])

  useEffect(() => { document.title = `${r.map.title}, ${product.name}` }, [r])
  useEffect(() => { if (!opening) mark(r.runId) }, [opening])
  useEffect(() => {
    if (view === 'rules' && arg) document.getElementById(`rule-${arg}`)?.scrollIntoView({ block: 'nearest' }); else if (view !== 'map' || !arg) sheet.current?.scrollTo(0, 0)
    if (innerWidth < 900 && !(view === 'rules' && arg) && !(view === 'map' && arg)) scrollTo(0, 0)
    document.querySelector('.tabs [aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' })
  }, [view, arg])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || typing(e) || document.querySelector('dialog[open]')) return
      if (e.key === '/') { e.preventDefault(); setSearch(true) }
      const n = +e.key; if (n >= 1 && n <= VIEWS.length) go(VIEWS[n - 1])
    }
    addEventListener('keydown', key); return () => removeEventListener('keydown', key)
  }, [r])

  const tabs = VIEWS.map((id) => ({ id, label: t.nav[id] }))
  const body = view === 'bugs' ? <Bugs r={r} id={finding?.id} at={at} telling={after ? 'after' : 'bug'} go={href} onStep={onStep} /> : view === 'rules' ? <Rules r={r} go={href} sel={arg} /> : view === 'changes' ? <Changes r={r} go={href} />
    : view === 'unchecked' ? <Unchecked r={r} go={href} /> : view === 'map' ? <MapView r={r} go={href} sel={arg} /> : <Overview r={r} go={href} />
  return <div class={`shell${playing ? ' is-opening' : ''}`}>
    <header class="bar" inert={playing}>
      <Name home title={t.nav.runs} />
      <nav class="tabs" aria-label={t.nav.main}>{tabs.map((x) => <a key={x.id} href={href(x.id)} aria-current={view === x.id ? 'page' : undefined}><span>{x.label}</span>{x.id === 'bugs' && bugs > 0 && <span class="n">{t.n(bugs)}</span>}</a>)}</nav>
      <span class="grow" />
      <button type="button" class="find" onClick={() => setSearch(true)}>{t.nav.search}<kbd>/</kbd></button>
    </header>
    <div class={`run view-${view}`}>
      <main class="sheet" ref={sheet} inert={playing} tabIndex={-1}><Written language={r.map.language} />{body}</main>
      {r.explorations.length > 0 && <Plate result={r} aim={aim} opening={playing} onDone={() => setOpening(false)} onReplay={() => { if (view !== 'overview') go('overview'); setOpening(true) }} onStep={onStep} />}
    </div>
    <Search r={r} pages={tabs} open={search} onClose={() => setSearch(false)} go={go} />
  </div>
}

render(<App />, document.getElementById('app')!)
