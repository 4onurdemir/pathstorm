import type { ComponentChildren } from 'preact'
import { short, useT } from './i18n/index.ts'
import { languageName } from './words.ts'
import type { Binding, Ref, Result, Status, Verdict } from './types.ts'

/**
 * Marks borrowed from weather station charts, where the amount of filled circle says how much sky is covered.
 * Here it says how much is known. None of them is a tick.
 */
export function Mark({ kind, part = 0 }: { kind: Verdict | Status | 'part' | 'held' | 'untested' | 'broken' | 'fixed'; part?: number }) {
  const ring = (extra?: string) => <circle cx="10" cy="10" r="7.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-dasharray={extra} />
  const bolt = <path d="M11.8 2.5 5.6 11h4l-1.4 6.5L14.4 9h-4z" fill="currentColor" />
  const cross = <path d="m5 5 10 10M15 5 5 15" stroke="currentColor" stroke-width="1.8" />
  const body = (() => {
    switch (kind) {
      case 'confirmed': case 'broken': return bolt
      case 'POSSIBLE_BUG': case 'possible': return <path d="M11.8 2.5 5.6 11h4l-1.4 6.5L14.4 9h-4z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" />
      case 'BROKEN_MAP': case 'map-wrong': case 'rule-wrong': return <>{ring()}{cross}</>
      case 'PARTIAL': case 'SAMPLED': return <>{ring('3 2.6')}<path d="M10 2.5a7.5 7.5 0 0 0 0 15z" fill="currentColor" /></>
      case 'UNDECIDED': case 'unknown': case 'untested': case 'env-insufficient': return ring('3 2.6')
      case 'part': {
        const a = Math.min(0.9999, part) * Math.PI * 2, x = 10 + 7.5 * Math.sin(a), y = 10 - 7.5 * Math.cos(a)
        return <>{ring(part ? undefined : '3 2.6')}{part > 0 && <path d={`M10 10V2.5A7.5 7.5 0 ${a > Math.PI ? 1 : 0} 1 ${x} ${y}z`} fill="currentColor" />}</>
      }
      default: return ring()
    }
  })()
  return <svg class={`mark mark-${kind}`} viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">{body}</svg>
}
export const bindingPart = (b: Binding) => (b.state === 'UNBOUND' || !b.total ? 0 : b.checked / b.total)

export const Refs = ({ refs }: { refs: Ref[] }) => refs.length ? <ul class="refs">{refs.map((r) => <li key={r.file + r.line}><code>{r.file}:{r.line}</code></li>)}</ul> : null

export function Notice({ title, children }: { title: string; children?: ComponentChildren }) {
  return <div class="notice"><h1>{title}</h1>{children}</div>
}
/** On every page of a run that nobody agreed to: it may look like a result, but it is none yet. `some`: only a part of the summary rests on one. */
export function DraftSign({ some }: { some?: boolean }) {
  const t = useT().draft
  return <p class="draft-sign" role="note"><b>{t.word}:</b> {some ? t.some : t.says}</p>
}
/** Quiet line for a run whose texts were written in another language. */
export function Written({ language }: { language?: string }) {
  const t = useT()
  return language && short(language) !== t.code ? <p class="written">{t.written(languageName(language, t))}</p> : null
}
export const stepLabel = (r: Result, id: string) => r.map.steps.find((s) => s.id === id)?.label ?? id
export const actorLabel = (r: Result, id: string) => r.map.actors.find((a) => a.id === id)?.label ?? id
export const ruleText = (r: Result, id: string) => r.map.rules.find((x) => x.id === id)?.text ?? r.findings.find((f) => f.ruleId === id)?.expected ?? id
export const typing = (e: KeyboardEvent) => { const el = e.target as HTMLElement | null; return !!el?.closest?.('input:not([type=range]), textarea, select, [contenteditable]') }
