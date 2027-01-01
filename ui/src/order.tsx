/** One order of events, played on the old and the new code: the door that stands for it, and its steps. Written from the lines of the runs alone. */
import type { ComponentChildren } from 'preact'
import { useMemo, useRef, useState } from 'preact/hooks'
import { eventOf, pairUp, type Door, type DoorState } from '../../src/holds/doors.ts'
import type { Place } from '../../src/holds/kinds.ts'
import type { Side } from '../../src/holds/run.ts'
import type { HoldsMessages } from './i18n/holds.ts'
import { Twin } from './twin.tsx'

/** `lost`: whoever came in between lost its work. `asks`: nothing is wrong by itself, but a person has to say if it is right. */
export type Look = DoorState | 'lost' | 'asks'
export type OrderDoor = Omit<Door, 'state'> & { state: Look }

/** A door says its state by its shape: shut, open, drawn in dashes, or boarded up. The words stand beside it. */
export function DoorSign({ state, big, small }: { state: Look; big?: boolean; small?: boolean }) {
  const hourglass = state === 'stuck' || state === 'stuck-before', open = state === 'broken' || state === 'lost' || state === 'asks' || hourglass, dashed = state === 'not-tried' || state === 'not-counted'
  return <svg class={`door-sign ds-${state}`} viewBox="0 0 40 56" width={big ? 60 : small ? 20 : 30} height={big ? 84 : small ? 28 : 42} aria-hidden="true">
    <path class="frame" d="M4 54V3h32v51" stroke-dasharray={dashed ? '4 3.4' : undefined} /><path class="floor" d="M0 54h40" />
    {state === 'held' && <><rect class="leaf" x="7.5" y="6.5" width="25" height="47" /><circle class="knob" cx="28" cy="31" r="1.9" /></>}
    {open && <><path class="light" d="M7.5 6.5h25V54h-25z" /><path class="leaf" d="M7.5 6.5 20 12v45L7.5 53.5z" />
      {state === 'broken' ? <path class="bolt" d="m28.4 20-6 11h4l-2 9 7.2-12.4h-4.2z" /> : state === 'lost' ? <path class="cross" d="m22.6 25.5 7.6 9M30.2 25.5l-7.6 9" /> : state === 'asks' ? <text class="ask" x="26.3" y="37" text-anchor="middle">?</text>
        : <path class="bolt" d="M23.5 23h7v2.2l-2.6 4.3 2.6 4.3V36h-7v-2.2l2.6-4.3-2.6-4.3z" />}</>}
    {dashed && <text x="20" y="35" text-anchor="middle">?</text>}
    {state === 'ruled-out' && <path class="plank" d="M5 17 35 27M5 41 35 31" />}
  </svg>
}

const source = (x: string, t: HoldsMessages) => (x === '.' ? t.files : x)

/** `says`: the state of the door in words. `why`: why a run does not count. `children`: what else is to be said about this order, above its steps. */
export function Stage({ settings: s, again, door, title, says, why, t, at, onStep, children }: {
  settings: { old: string; new: string; writes: Place[]; writers: Place[] }; again?: string; door: OrderDoor; title: string; says: string; why: string
  t: HoldsMessages; at?: number; onStep: (n: number) => void; children?: ComponentChildren
}) {
  const two = !!door.old && door.old.lines.length > 0
  const rows = useMemo(() => pairUp(two ? door.old!.lines : [], door.new?.lines ?? []), [door])
  const command = door.order && again ? `${again} --only ${door.order.id}` : ''
  const cell = (line: string | null) => {
    if (!line) return <span class="none"><span class="vh">{t.nothing}</span></span>
    const e = eventOf(line), m = t.event, id = e.rest.split(' ')[0], place = s.writers.find((x) => x.id === id)?.what || s.writes.find((x) => x.id === e.rest)?.what || e.rest
    const who = <b class="who">{e.name.toUpperCase()}</b>
    switch (e.verb) {
      case 'begin': return <span>{who} {m.begin(place)}</span>
      case 'at': return <span>{who} {m.at(place)}</span>
      case 'end': return <span>{who} {m.end(e.rest)}</span>
      case 'left': return <span>{m.left(e.rest)}</span>
      case 'rule': return <span class={`fate ${e.name}`}><b>{m[e.name === 'broken' ? 'broken' : 'holds']}</b><small>{e.rest}</small></span>
      case 'work': return <span class={`fate ${e.name}`}><b>{m[e.name as 'finished'] ?? e.name}</b><small>{e.rest}</small></span>
      case 'theirs': return <span class={`fate theirs-${e.name}`}><b>{t.theirs[e.name] ?? e.name}</b><small>{e.rest}</small></span>
      default: return <span>{who} {(m as unknown as Record<string, string>)[e.verb] ?? e.verb}</span>
    }
  }
  const head = (name: string, from: string, x?: Side) => <div class="col-head"><b>{name}</b><small>{source(from, t)}</small>{x && <span class={`fate-word f-${x.kind}`}>{t.side[x.kind] ?? x.kind}</span>}</div>
  return <>
    <header><p class="says">{says}{door.since && t.since[door.since] ? `, ${t.since[door.since]}` : ''}{door.reported ? `. ${t.reported}` : ''}</p><h2>{title}</h2></header>
    {children}
    {door.order && door.order.steps.length > 0 && <div class="in-words"><h3 class="vh">{t.inWords}</h3><ol>{door.order.steps.map((x, i) => <li key={i}>{x}</li>)}</ol></div>}
    {!door.order && <><p>{door.reason ?? (door.points ? '' : t.noReason)}</p>{door.state === 'ruled-out' && <p class="warn">{t.outNote}{door.doubt && ` ${t.doubt(door.doubt)}`}</p>}</>}
    {door.state === 'not-counted' && <p class="warn">{why || t.partly['not-counted']}</p>}
    {rows.length > 0 && <Twin single={!two} at={at} onStep={onStep} t={t} heads={<>{two && head(t.old, s.old, door.old)}{head(t.new, s.new, door.new)}</>} rows={rows.map(([a, b]) => ({ left: two ? cell(a) : undefined, right: cell(b) }))} />}
    {door.new && <p class="quiet">{[door.new.counts ? t.differ : t.repeats(door.new.runs), door.new.calm && (['broken', 'lost', 'stuck'].includes(door.new.kind) ? t.calmOk : t.calmBad), !two && door.new.kind === 'holds' && t.onlyNew].filter(Boolean).join(' ')}</p>}
    {[door.new, door.old].filter((x) => x?.output).slice(0, 1).map((x) => <details key="o"><summary>{t.output}</summary><pre class="raw">{x!.output}</pre></details>)}
    {command && <Again {...{ command, t }} />}
  </>
}
/** A command to copy. */
export function Again({ command, t }: { command: string; t: { again: string; copy: string; copied: string } }) {
  const [done, setDone] = useState(false), code = useRef<HTMLElement>(null)
  const copy = () => navigator.clipboard?.writeText(command).then(() => { setDone(true); setTimeout(() => setDone(false), 1800) }, () => { getSelection()?.selectAllChildren(code.current!) })
  return <div class="again-line"><p>{t.again}</p><code ref={code}>{command}</code><button type="button" onClick={copy}>{done ? t.copied : t.copy}</button><span class="vh" role="status">{done ? t.copied : ''}</span></div>
}
