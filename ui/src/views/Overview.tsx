import type { Result } from '../types.ts'
import { duration, useT } from '../i18n/index.ts'
import { bindingPart, Mark } from '../parts.tsx'
import { wrong } from '../words.ts'
import { cannotBreak, fixState, onlyPlanned, ordered, reasons, summary } from '../judge.ts'

export function headline(r: Result, t: ReturnType<typeof useT>): string {
  const s = summary(r), h = t.headline
  // A run that cannot be trusted says so first, whatever else it lists. Bugs already proven in real code still count.
  if (s.confirmed.length) return s.fixed.length === s.confirmed.length ? h.fixed(s.fixed.length) : s.fixed.length ? h.someFixed(s.confirmed.length, s.fixed.length) : h.confirmed(s.confirmed.length)
  if (s.now.verdict === 'BROKEN_MAP') return h.broken
  if (s.possible.length) return h.possible(s.possible.length)
  switch (s.now.verdict) {
    case 'POSSIBLE_BUG': return h.possibleNoFinding
    case 'PARTIAL': return h.partial
    case 'SAMPLED': return h.sampled
    case 'UNDECIDED': return h.undecided
    default: return s.bound ? h.clean(r.binding.checked, r.binding.total) : h.cleanUnbound
  }
}

export function Overview({ r, go }: { r: Result; go: (path: string) => string }) {
  const t = useT(), s = summary(r), v = (x: keyof typeof t.verdict) => t.verdict[x]
  const others = r.findings.length - s.confirmed.length - s.possible.length
  const edges = r.explorations.reduce((a, e) => a + e.edges, 0), states = r.explorations.reduce((a, e) => a + e.states, 0)
  const b = t.binding[r.binding.state]
  const was = s.before && s.after ? r.explorations.length > 1 : false
  const lower = (x: string) => x.charAt(0).toLocaleLowerCase(t.code) + x.slice(1)
  const untested = s.latest?.rules.filter((x) => x.outcome === 'untested') ?? [], mute = untested.filter((x) => cannotBreak(s.latest, x.id)), open = untested.filter((x) => !mute.includes(x))
  return <>
    <h1>{headline(r, t)}</h1>
    <a class="jump" href={go('unchecked')}>{t.overview.unchecked}: {t.n(r.notCovered.length + untested.length + (s.bound ? 0 : 1))}</a>
    {!!r.findings.length && <ul class="harms">
      {ordered(r).slice(0, 4).map((f) => <li key={f.id}><a href={go(`bugs/${f.id}`)}>
        <Mark kind={f.status} /><span><b>{wrong(f)}</b><small>{t.status[f.status]}{f.fix || f.status === 'confirmed' ? `. ${t.fixState[fixState(f, r)]}.` : '.'}</small></span>
      </a></li>)}
    </ul>}
    <dl class="three">
      <div><dt>{t.three.map}</dt><dd><Mark kind={s.now.verdict} /><span>{was && s.before ? (onlyPlanned(r) ? t.todayPlanned : t.beforeAfter)(lower(v(s.before.verdict)), lower(v(s.now.verdict))) : `${v(s.now.verdict)}.`}
        {s.now.doubt && <> {t.doubt[s.now.doubt]}</>}{reasons(s.latest, r, t).map((x) => <> {x}{/[.!?]$/.test(x) ? '' : '.'}</>)}</span></dd></div>
      <div><dt>{t.three.code}</dt><dd><Mark kind="part" part={bindingPart(r.binding)} /><span>{typeof b === 'string' ? b : b(r.binding.checked, r.binding.total)}.</span></dd></div>
      <div><dt>{t.three.findings}</dt><dd><Mark kind={s.confirmed.length ? 'confirmed' : s.possible.length ? 'possible' : 'part'} part={0} /><span>{t.findings(s.confirmed.length, s.possible.length, others)}.</span></dd></div>
    </dl>
    <section class="gaps">
      <h2>{t.overview.unchecked}</h2>
      <ul>
        {!s.bound && <li>{t.binding.UNBOUND}.</li>}
        {open.length > 0 && <li>{t.unchecked.untested}: {t.n(open.length)}</li>}
        {mute.length > 0 && <li>{t.rules.apart}: {t.n(mute.length)}</li>}
        {r.notCovered.slice(0, 4).map((x) => <li key={x}>{x}</li>)}
        {!r.notCovered.length && <li>{t.unchecked.nothingListed}</li>}
      </ul>
      <a class="more" href={go('unchecked')}>{t.overview.allUnchecked}</a>
    </section>
    {!!r.loosened.length && <section><h2>{t.overview.loosened}</h2><ul>{r.loosened.map((x) => <li key={x}>{x}</li>)}</ul></section>}
    {!!r.pendingDecisions.length && <section class="ask"><h2>{t.overview.decisions}</h2><ul>{r.pendingDecisions.map((x) => <li key={x}>{x}</li>)}</ul></section>}
    <section class="effort">
      <h2>{t.overview.effort}</h2>
      <p>{t.overview.effortLine(t.n(states), t.n(edges))} {t.overview.took(duration(r.explorations.reduce((a, e) => a + e.elapsedMs, 0), t))}{edges > 3600 && <> {t.overview.byHand(duration(edges * 1000, t))}</>}</p>
      <p class="quiet">{t.overview.more}</p>
    </section>
    {!!r.map.assumptions.length && <section><h2>{t.overview.assumptions}</h2><ul>{r.map.assumptions.map((a) => <li key={a.id}>{a.text}</li>)}</ul></section>}
    {!!r.map.bounds.length && <section><h2>{t.overview.bounds}</h2><dl class="sizes">{r.map.bounds.map((x) => <div key={x.id}><dt>{x.label}</dt><dd>{t.n(x.value)}</dd></div>)}</dl></section>}
  </>
}
