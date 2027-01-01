/** The names of a plan as people read them; the same rules as app/src/plan/names.blood, which a test compares. */
import { type LangCode, list, obj, str } from './data.ts'

const big = (c: string) => c.toLowerCase() !== c, small = (c: string) => c.toUpperCase() !== c
/** `SecondCharges` is "Second charges", and `money_taken` is "money taken". A word in capitals, such as SMS, stays. */
export function plain(name: string): string {
  const all = [...name], words: string[] = ['']
  all.forEach((c, i) => {
    if (c === '_' || c === ' ') { words.push(''); return }
    const begins = i > 0 && big(c) && (!big(all[i - 1]!) || (i + 1 < all.length && small(all[i + 1]!)))
    if (begins && words[words.length - 1] !== '') words.push('')
    words[words.length - 1] += c
  })
  const out: string[] = []
  // İ has no other small letter than i, and toLowerCase() would give it a dot of its own.
  for (const w of words) if (w) out.push(!out.length || ([...w].length > 1 && w === w.toUpperCase()) ? w : w.replaceAll('İ', 'i').toLowerCase())
  return out.join(' ')
}

export type Value = string | number | boolean
export type Names = {
  name: (raw: string) => string; value: (v: unknown) => string
  /** A fact, a note, or `Asked.with_key`, the part of an answer. */
  what: (raw: string) => string
  /** "Bank asked (with key: yes)" */
  answer: (a: unknown) => string
  /** Every name with its words, for a reader who wants to compare the two. */
  all: string[]
}
export function namesOf(words: unknown, lang: LangCode): Names {
  const known = new Map(list(words).map((w) => [str(obj(w).name), str(obj(w).words)] as const).filter(([n, w]) => n && w))
  const name = (raw: string) => known.get(raw) ?? plain(raw)
  const value = (v: unknown): string => typeof v === 'string' ? known.get(v) ?? v : typeof v === 'boolean' ? (lang === 'tr' ? (v ? 'evet' : 'hayır') : v ? 'yes' : 'no') : v === null || v === undefined ? (lang === 'tr' ? 'hiçbir şey' : 'nothing') : typeof v === 'number' ? String(v) : answer(v)
  const answer = (a: unknown): string => {
    const o = obj(a), own = typeof a === 'string' ? a : str(o.name), given = o.parts
    if (!own) return JSON.stringify(a) ?? ''
    const parts = Array.isArray(given) ? given.map((p) => [str(obj(p).name), obj(p).value] as const) : Object.entries(obj(given))
    return parts.length ? `${name(own)} (${parts.map(([n, v]) => `${name(n)}: ${value(v)}`).join(', ')})` : name(own)
  }
  const what = (raw: string) => { const [a = '', b] = raw.split('.'); return b ? `${name(b)} (${name(a)})` : name(a) }
  return { name, value, what, answer, all: [...known].map(([n, w]) => `${n}: ${w}`) }
}
/** The same in the names of the file: whoever wrote the words for them can be wrong. */
export const rawValue = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v) ?? '')
export function rawAnswer(a: unknown): string {
  const o = obj(a), parts = list(o.parts).map((p) => `${str(obj(p).name)}: ${rawValue(obj(p).value)}`)
  return parts.length ? `${str(o.name)} (${parts.join(', ')})` : str(o.name)
}
