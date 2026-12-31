import { Fragment } from 'preact'
import type { Result, WorkView } from '../types.ts'
import { inOrder, untried } from '../work.ts'
import { useT } from '../i18n/index.ts'
import { bindingPart, Mark, Refs, ruleText, stepLabel } from '../parts.tsx'
import { cannotBreak, onlyPlanned, ordered, reasons, summary } from '../judge.ts'
import { Fix } from './Bugs.tsx'

type P = { r: Result; go: (p: string) => string; sel?: string }

export function Rules({ r, go, sel }: P) {
  const t = useT(), pair = r.explorations.length > 1
  const latest = summary(r).latest, mute = (id?: string) => (id ? cannotBreak(latest, id) : undefined)
  const chainOf = (ids: string[]) => <ol class="chain">{ids.map((s, i) => <li key={i}>{stepLabel(r, s)}</li>)}</ol>
  return <>
    <h1>{t.rules.title}</h1>
    {[...r.map.rules.filter((x) => !mute(x.id)), ...r.map.rules.filter((x) => mute(x.id))].map((rule, i, all) => {
      const why = mute(rule.id)
      const found = r.findings.find((f) => f.ruleId === rule.id && f.path.length)
      const broken = r.explorations.map((e) => e.rules.find((x) => x.id === rule.id)).find((x) => x?.outcome === 'broken')
      const seen = summary(r).latest?.rules.find((x) => x.id === rule.id)?.whenSeen
      return <Fragment key={rule.id}>{why && !mute(all[i - 1]?.id) && <div class="apart"><h2>{t.rules.apart}</h2><p>{t.rules.apartBody}</p></div>}
      <article class={`rule-item${sel === rule.id ? ' sel' : ''}`} id={`rule-${rule.id}`}>
        <h2>{rule.text}</h2>
        {rule.harm && <p>{t.rules.harm}: {rule.harm}</p>}
        {why ? <p class="standing"><Mark kind="untested" /><span><b>{t.rules.cannot}.</b> {why}</span></p> : <ul class="outcomes">{r.explorations.map((e) => { const o = e.rules.find((x) => x.id === rule.id)?.outcome ?? 'untested'
          return <li key={e.variant} class={o}><Mark kind={o} /><span>{!pair ? t.rules.only : e.variant === 'after' && onlyPlanned(r) ? t.plate.planned : t.rules[e.variant]}: <b>{t.rules[o]}</b></span></li> })}</ul>}
        <p class="acts">
          {found && <a href={go(`bugs/${found.id}`)}>{t.rules.open}</a>}
          {r.explorations[0]?.rules.find((x) => x.id === rule.id)?.outcome === 'broken' && <a href={go(sel === rule.id ? 'rules' : `rules/${rule.id}`)} aria-current={sel === rule.id ? 'true' : undefined}>{t.rules.showOn}</a>}
        </p>
        {!found && broken?.path && <details><summary>{t.rules.open}</summary>{chainOf(broken.path.filter((p) => p.step).map((p) => p.step))}</details>}
        {!why && rule.when && seen != null && <p>{seen ? t.rules.seen(rule.when) : t.rules.notSeen(rule.when)}</p>}
        <div class="examples"><div><h3>{t.rules.allowed}</h3>{chainOf(rule.allowed)}</div>{!!rule.forbidden.length && <div><h3>{t.rules.forbidden}</h3>{chainOf(rule.forbidden)}</div>}</div>
        {rule.source.map((x, i) => <blockquote key={i}><p>{x.quote}</p><footer>{t.rules.source[x.kind]}{x.ref && <> <code>{x.ref.file}:{x.ref.line}</code></>}</footer></blockquote>)}
      </article></Fragment>
    })}
    <section><h2>{t.rules.safeguards}</h2>
      {r.safeguardTable.length ? <><p>{t.rules.safeguardsBody}</p>{r.map.safeguards.map((g) => {
        const rows = r.safeguardTable.filter((x) => x.safeguard === g.id), bad = rows.filter((x) => x.alarm && !x.alreadyBroken), ok = rows.filter((x) => !bad.includes(x))
        return rows.length ? <div class="guard" key={g.id}><h3>{g.label}</h3><Refs refs={g.refs} /><ul class="checks">
          {[...bad, ...ok].map((x) => <li key={x.rule} class={bad.includes(x) ? 'broken' : ''}><Mark kind={bad.includes(x) ? 'broken' : x.noEffect || x.alreadyBroken ? 'untested' : 'held'} /><span>{ruleText(r, x.rule)} <b>{x.noEffect ? t.rules.noEffect : x.alreadyBroken ? t.rules.already : x.alarm ? t.rules.alarm : t.rules.quiet}</b></span></li>)}</ul></div> : null })}</> : <p>{t.rules.noTable}</p>}
    </section>
  </>
}

export function Changes({ r, go }: P) {
  const t = useT(), list = ordered(r).filter((f) => f.fix)
  if (!list.length) return <><h1>{t.changes.none}</h1><p><a href={go('bugs')}>{t.changes.noneBody}</a></p></>
  return <><h1>{t.changes.title}</h1>{list.map((f) => <article key={f.id}><h2>{t.changes.forBug}: <a href={go(`bugs/${f.id}`)}>{f.harm}</a></h2><Fix f={f} r={r} bare /></article>)}</>
}

/** What the summary itself leaves open, before what the map leaves open. */
function Untried({ r, w, go }: P & { w: WorkView }) {
  const t = useT(), rows = untried(inOrder(w, r.runId)), others = Object.entries(w.runs).filter(([id, x]) => x && id !== r.runId && x.notCovered.length)
  return <>
    <section><h2>{t.work.untriedTitle}</h2>{w.work.notChecked.length ? <ul>{w.work.notChecked.map((x) => <li key={x}>{x}</li>)}</ul> : <p>{t.work.untriedNone}</p>}</section>
    {!!rows.length && <section><h2>{t.work.untriedRows}</h2><ul>{rows.map((x) => <li key={x.row.id}><a href={go(`work/${x.row.id}`)}>{x.row.happens}</a></li>)}</ul></section>}
    {others.map(([id, x]) => <section key={id}><h2>{x!.title}</h2><ul>{x!.notCovered.map((y) => <li key={y}>{y}</li>)}</ul></section>)}
  </>
}

export function Unchecked({ r, go }: P) {
  const t = useT(), { latest, now } = summary(r), b = t.binding[r.binding.state]
  const mute = r.map.rules.filter((x) => cannotBreak(latest, x.id))
  const untested = r.map.rules.filter((x) => !mute.includes(x) && (latest?.rules.find((o) => o.id === x.id)?.outcome ?? 'untested') === 'untested')
  const hits = latest?.boundsHit ?? [], why = reasons(latest, r, t)
  return <>
    <h1>{t.unchecked.title}</h1><p class="lead">{t.unchecked.body}</p>
    {r.work && <Untried r={r} w={r.work} go={go} />}
    {(!!why.length || now.doubt) && <section><h2>{t.unchecked.reason}</h2><ul>{why.map((x) => <li key={x}>{x}</li>)}{now.doubt && <li>{t.doubt[now.doubt]}</li>}</ul></section>}
    {!!latest?.recovery?.hopeless && <section><h2>{t.unchecked.hopeless}</h2><p>{t.unchecked.hopelessLine(latest.recovery.hopeless)}</p></section>}
    <section><h2>{t.unchecked.outside}</h2>{r.notCovered.length ? <ul>{r.notCovered.map((x) => <li key={x}>{x}</li>)}</ul> : <p>{t.unchecked.nothingListed}</p>}</section>
    <section><h2>{t.unchecked.code}</h2><p class="standing"><Mark kind="part" part={bindingPart(r.binding)} /><span>{typeof b === 'string' ? b : b(r.binding.checked, r.binding.total)}.</span></p></section>
    {!!untested.length && <section><h2>{t.unchecked.untested}</h2><ul>{untested.map((x) => <li key={x.id}>{x.text}</li>)}</ul></section>}
    {!!mute.length && <section><h2>{t.rules.apart}</h2><p>{t.rules.apartBody}</p><dl class="bounds">{mute.map((x) => <div key={x.id}><dt>{x.text}</dt><dd>{cannotBreak(latest, x.id)}</dd></div>)}</dl></section>}
    <section><h2>{t.unchecked.bounds}</h2><dl class="bounds">{r.map.bounds.map((x) => { const h = hits.find((y) => y.id === x.id)
      return <div key={x.id}><dt>{x.label}: <b>{t.n(x.value)}</b></dt><dd>{x.why} {h ? t.unchecked.hit(h.times) : !r.boundTable?.some((y) => y.bound === x.id) && t.unchecked.notHit}{r.boundTable?.filter((y) => y.bound === x.id).map((y) => <> {t.unchecked.raised(y.tried, t.verdict[y.verdict])}</>)}</dd></div> })}</dl>
      {hits.filter((h) => !r.map.bounds.some((x) => x.id === h.id)).map((h) => <p key={h.id}>{t.unchecked.otherHit(h.id, h.times)}</p>)}</section>
    <section><h2>{t.unchecked.assumptions}</h2><dl class="bounds">{r.map.assumptions.map((a) => { const x = r.assumptionTable.find((y) => y.assumption === a.id)
      return <div key={a.id}><dt>{a.text}</dt><dd>{x?.noEffect ? t.unchecked.noEffect : x ? <>{t.unchecked.without(t.verdict[x.withoutIt])}. {x.brokenRules.map((id) => ruleText(r, id)).join(' ')}</> : t.unchecked.notTried}</dd></div> })}</dl></section>
    {!!r.pendingDecisions.length && <section class="ask"><h2>{t.unchecked.decisions}</h2><ul>{r.pendingDecisions.map((x) => <li key={x}>{x}</li>)}</ul></section>}
  </>
}

export function MapView({ r, go, sel }: P) {
  const t = useT(), counts = summary(r)
  const times = (id: string) => (counts.before === undefined ? 0 : r.explorations.reduce((a, e) => a + (e.steps.find((s) => s.id === id)?.changedState ?? 0), 0))
  return <>
    <h1>{r.map.title}</h1><p class="lead">{r.map.goal}</p><p class="quiet">{t.map.body}</p>
    <div class="actors">{r.map.actors.map((a) => <section key={a.id}><h2>{a.label} <small>{t.map.kinds[a.kind]}</small></h2>
      <ul class="steps">{r.map.steps.filter((s) => s.actor === a.id).map((s) => <li key={s.id} class={s.kind}>
        <a href={go(sel === s.id ? 'map' : `map/${s.id}`)} aria-current={sel === s.id ? 'true' : undefined}><b>{s.label}</b>
          <small>{s.kind === 'fault' && `${t.map.fault}, `}{times(s.id) ? t.map.changed(times(s.id)) : t.map.idle}</small></a>
        {sel === s.id && <>{s.offReason && <p>{s.offReason}</p>}<Refs refs={s.refs} /></>}
      </li>)}</ul></section>)}</div>
    {!!r.map.willTry.length && <section><h2>{t.map.willTry}</h2><ul>{r.map.willTry.map((x) => <li key={x}>{x}</li>)}</ul></section>}
  </>
}
