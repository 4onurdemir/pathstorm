import { createContext } from 'preact'
import { useContext } from 'preact/hooks'
import en, { type Messages } from './en.ts'
import tr from './tr.ts'

export const LANGS = { en, tr } as Record<string, Messages>
export const Lang = createContext<Messages>(en)
export const useT = () => useContext(Lang)

export const saved = () => { try { return localStorage.getItem('lang') } catch { return null } }
export const save = (l: string) => { try { localStorage.setItem('lang', l) } catch { /* private window */ } }
/** A chosen language wins, then the language of the map, then the browser. */
export const pick = (mapLanguage?: string) => [saved(), mapLanguage, navigator.language].map((l) => l?.slice(0, 2)).find((l) => l && LANGS[l]) ?? 'en'

export const value = (v: string | number | boolean, t: Messages) => (typeof v === 'boolean' ? (v ? t.yes : t.no) : typeof v === 'number' ? t.n(v) : v)

const unit = (v: number, u: string, t: Messages, digits = 0) => new Intl.NumberFormat(t.code, { style: 'unit', unit: u, unitDisplay: 'long', maximumFractionDigits: digits }).format(v)
export function duration(ms: number, t: Messages): string {
  const s = ms / 1000
  if (ms < 1000) return unit(ms, 'millisecond', t)
  if (s < 60) return unit(s, 'second', t, 1)
  if (s < 5400) return unit(s / 60, 'minute', t, s < 600 ? 1 : 0)
  if (s < 172800) return unit(s / 3600, 'hour', t)
  if (s < 86400 * 730) return unit(s / 86400, 'day', t)
  return unit(s / (86400 * 365.25), 'year', t)
}
export const when = (iso: string, t: Messages) => { const d = new Date(iso); return isNaN(+d) ? '' : new Intl.DateTimeFormat(t.code, { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(d) }
