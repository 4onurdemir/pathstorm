import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import type { Result } from './types.ts'
import { useT } from './i18n/index.ts'

type Item = { kind: 'page' | 'row' | 'bug' | 'rule' | 'step' | 'file' | 'gap'; text: string; to: string }
export function Search({ r, pages, open, onClose, go }: { r: Result; pages: { id: string; label: string }[]; open: boolean; onClose: () => void; go: (p: string) => void }) {
  const t = useT(), box = useRef<HTMLDialogElement>(null), [q, setQ] = useState(''), [at, setAt] = useState(0)
  const items = useMemo(() => {
    const out: Item[] = pages.map((p) => ({ kind: 'page', text: p.label, to: p.id }))
    r.work?.work.rows.forEach((x) => out.push({ kind: 'row', text: x.happens, to: `work/${x.id}` }))
    r.findings.forEach((f) => out.push({ kind: 'bug', text: f.harm, to: `bugs/${f.id}` }))
    r.map.rules.forEach((x) => out.push({ kind: 'rule', text: x.text, to: `rules/${x.id}` }))
    r.map.steps.forEach((x) => out.push({ kind: 'step', text: x.label, to: `map/${x.id}` }))
    r.notCovered.forEach((x) => out.push({ kind: 'gap', text: x, to: 'unchecked' }))
    const files = new Map<string, string>()
    r.findings.forEach((f) => f.refs.forEach((x) => files.set(`${x.file}:${x.line}`, `bugs/${f.id}`)))
    r.map.steps.forEach((s) => s.refs.forEach((x) => files.has(`${x.file}:${x.line}`) || files.set(`${x.file}:${x.line}`, `map/${s.id}`)))
    files.forEach((to, text) => out.push({ kind: 'file', text, to }))
    return out
  }, [r, t])
  const fold = (s: string) => s.toLocaleLowerCase(t.code).normalize('NFD').replace(/\p{M}/gu, '').replace(/ı/g, 'i')
  const words = fold(q).split(/\s+/).filter(Boolean)
  const hits = items.filter((i) => words.every((w) => fold(`${i.text} ${t.search.kinds[i.kind]}`).includes(w))).slice(0, 40)
  useLayoutEffect(() => { const d = box.current!; if (open && !d.open) { setQ(''); setAt(0); d.showModal() } if (!open && d.open) d.close() }, [open])
  useEffect(() => { box.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }) }, [at])
  const choose = (i?: Item) => { if (i) { onClose(); go(i.to) } }
  return <dialog ref={box} class="search" aria-label={t.search.title} onClose={onClose} onClick={(e) => e.target === box.current && onClose()}>
    <input type="text" role="combobox" aria-expanded="true" aria-controls="hits" aria-activedescendant={hits[at] ? `hit-${at}` : undefined} placeholder={t.search.placeholder} aria-label={t.search.placeholder} value={q}
      onInput={(e) => { setQ(e.currentTarget.value); setAt(0) }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowDown') { e.preventDefault(); setAt(Math.min(hits.length - 1, at + 1)) } else if (e.key === 'ArrowUp') { e.preventDefault(); setAt(Math.max(0, at - 1)) } else if (e.key === 'Enter') { e.preventDefault(); choose(hits[at]) }
      }} />
    <ul id="hits" role="listbox">{hits.map((h, i) => <li key={h.kind + h.text + i} id={`hit-${i}`} role="option" aria-selected={i === at} onClick={() => choose(h)} onPointerMove={() => i !== at && setAt(i)}><span>{h.text}</span><small>{t.search.kinds[h.kind]}</small></li>)}</ul>
    {!hits.length && <p>{t.search.none(q)}</p>}
    <p class="quiet">{r.work ? t.search.keysWork : t.search.keys}</p>
  </dialog>
}
