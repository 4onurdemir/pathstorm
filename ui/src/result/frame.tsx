/** What the three result pages share: the way around in a page, its frame, and the lists below the steps. */
import type { ComponentChildren } from 'preact'
import { useCallback, useEffect, useRef, useState } from 'preact/hooks'
import { Logo } from '../Logo.tsx'
import { type Look, DoorSign } from '../order.tsx'
import { type Page } from './data.ts'
import { when, WORDS } from './words.ts'

type Route = { id: string; at?: number }
const read = (): Route => {
  const [, id = '', at] = location.hash.replace(/^#/, '').split('/').map((x) => { try { return decodeURIComponent(x) } catch { return x } })
  return { id, at: at === undefined || at === '' ? undefined : Math.max(0, parseInt(at) || 0) }
}
export const href = (id: string) => `#/${encodeURIComponent(id)}`

/** The door on show and its step stand in the address, so that back, forward and a reload keep them. */
export function useRoute() {
  const [route, setRoute] = useState(read)
  useEffect(() => { const f = () => setRoute(read()); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) }, [])
  const step = useCallback((id: string, at: number) => {
    setRoute({ id, at })
    try { history.replaceState(null, '', `${href(id)}/${at}`) } catch { /* some browsers forbid it for a file */ }
  }, [])
  return { route, step }
}

/** Where the order is told. On a narrow window it lies above the doors; beside them it only has to come into sight. */
export function useStage(id: string | undefined) {
  const stage = useRef<HTMLElement>(null), sheet = useRef<HTMLElement>(null), shown = useRef(id)
  useEffect(() => {
    if (shown.current === id) return
    shown.current = id
    const s = stage.current, box = sheet.current
    if (!s || !box) return
    if (innerWidth <= 900) { s.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); return }
    const top = s.getBoundingClientRect().top - box.getBoundingClientRect().top
    if (top < 0 || top > box.clientHeight * 0.5) box.scrollTo(0, box.scrollTop + top - 20)
  }, [id])
  return { stage, sheet }
}

/** `mood`: what the verdict is worth, for its colour. `chosen`: the title of the door on show, said to those who cannot see it change. */
export function Frame({ page, mood, sheet, chosen, children, plate, storm, opening }: {
  page: Page; mood: 'good' | 'bad' | 'wait'; sheet: { current: HTMLElement | null }; chosen: string; children: ComponentChildren; plate: ComponentChildren
  /** The storm lies above the doors. `opening`: it has the whole window to itself for a moment. */ storm?: ComponentChildren; opening?: boolean
}) {
  const t = WORDS[page.lang], box = useRef<HTMLDivElement>(null)
  // What is folded on the screen is not lost on paper.
  useEffect(() => {
    const all = () => [...(box.current?.querySelectorAll('details') ?? [])]
    let shut: HTMLDetailsElement[] = []
    const open = () => { shut = all().filter((d) => !d.open); for (const d of shut) d.open = true }, close = () => { for (const d of shut) d.open = false }
    addEventListener('beforeprint', open); addEventListener('afterprint', close)
    return () => { removeEventListener('beforeprint', open); removeEventListener('afterprint', close) }
  }, [])
  return <div class={`shell${opening ? ' is-opening' : ''}`} ref={box}>
    <header class="bar" inert={opening}><span class="name"><Logo /><span>Pathstorm</span></span>{page.name && <span class="title"><span class="vh">{t.made} </span>{page.name}</span>}<span class="grow" /><span class="written">{when(page.at, page.lang)}</span></header>
    <div class={`run held result m-${mood}${storm ? ' has-storm' : ''}`}><main class="sheet" ref={sheet} inert={opening} tabIndex={-1}>{children}</main>{storm}{plate}</div>
    <p class="vh" role="status">{chosen}</p>
  </div>
}

export function Head({ look, question, word, among, quiet, children }: { look: Look; question: string; word: string; among?: string; /** The word steps back behind something more urgent. */ quiet?: boolean; children?: ComponentChildren }) {
  return <header class={`held-head${quiet ? ' is-quiet' : ''}`}><DoorSign state={look} big />
    <div><p class="ask-it">{question}</p><h1><strong>{word}</strong>{among && <> <span>{among}</span></>}</h1></div>{children}</header>
}
export const Folded = ({ title, items, open }: { title: string; items: string[]; open?: boolean }) => items.length ? <details open={open}><summary>{title} ({items.length})</summary><ul>{items.map((x, i) => <li key={i}>{x}</li>)}</ul></details> : null

/** A door of the list. `says`: its state; `small`: a quiet line below. */
export function DoorLink({ id, look, says, more, what, small, on }: { id: string; look: Look; says: string; more?: string; what: ComponentChildren; small?: ComponentChildren; on: boolean }) {
  return <li><a class={`door st-${look}`} href={href(id)} aria-current={on ? 'true' : undefined}><DoorSign state={look} /><span><small class="says"><b>{says}</b>{more && <>, {more}</>}</small><span class="what">{what}</span>{small && <small>{small}</small>}</span></a></li>
}
