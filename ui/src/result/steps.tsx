/** One step of a plan in the table of steps: who or what moves, and what it changes. */
import { Left, Right } from '../Icons.tsx'
import { href } from './frame.tsx'
import type { Change, Fact, Step } from './plan.ts'
import type { Words } from './words.ts'

type StepWords = Words['steps']
export const Deltas = ({ all }: { all: Change[] }) => <>{all.map((c) => <span class="delta" key={c.name}>{c.name}: <s>{c.from}</s> → <b>{c.to}</b></span>)}</>
export const Facts = ({ all }: { all: Fact[] }) => <>{all.map((f) => <span class="delta" key={f.name}>{f.name}: <b>{f.value}</b></span>)}</>

/** A step in a few words, for a label on the storm. */
export const labelOf = (t: StepWords) => (s: { text: string; dies: boolean; stop?: string }) => (s.dies ? t.dies : s.stop ? `${s.text} (${t.inside})` : s.text)

/** The step in words, where the process dies in it, and the sentences that say so. The names of the file stand there while the step is on show. */
export const StepCell = ({ step: s, t, sources = true }: { step: Pick<Step, 'text' | 'dies' | 'stop' | 'raw'> & { sources?: string[] }; t: StepWords; sources?: boolean }) => <span class={s.dies || s.stop ? 'deadly' : undefined}>
  {(s.dies || s.stop) && <b class="who">{t.dead}</b>} {s.dies ? t.dies : s.text}{s.stop && <small>{t.stop[s.stop]}</small>}
  {sources && !!s.sources?.length && <small class="from">{s.sources.join(', ')}</small>}{s.raw && <small class="raw-name">{s.raw}</small>}</span>
/** What a step answers and changes. */
export const ChangeCell = ({ step: s, t }: { step: Step; t: StepWords }) => <span>{s.answer && <span class="delta">{t.answer(s.answer)}</span>}<Deltas all={s.changes} />{!s.answer && !s.changes.length && <span class="still">{t.nothing}</span>}</span>

/** From one thing that was found to the next. */
export function Switch({ ids, at, label, prev, next }: { ids: string[]; at: string; label: (i: number, n: number) => string; prev: string; next: string }) {
  const i = ids.indexOf(at)
  if (ids.length < 2 || i < 0) return null
  const go = (k: number, name: string, icon: preact.JSX.Element) => ids[k] === undefined ? <span class="arrow off" aria-hidden="true">{icon}</span> : <a class="arrow" href={href(ids[k]!)} aria-label={name} title={name}>{icon}</a>
  return <nav class="found-switch" aria-label={label(i + 1, ids.length)}>{go(i - 1, prev, <Left />)}<b>{label(i + 1, ids.length)}</b>{go(i + 1, next, <Right />)}</nav>
}
