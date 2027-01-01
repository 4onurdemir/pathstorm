/**
 * What the program puts into the page, and careful readers for it: a result can come from an older version, and a page that shows less is
 * better than one that shows nothing. Sentences of the program arrive in words; the pages only add names for what they draw.
 */
export type LangCode = 'en' | 'tr'
export type Page = {
  kind: 'plan' | 'follow' | 'holds'; lang: LangCode; id: string; name: string; at: string
  /** The verdict in a plain sentence. */
  said: string
  /** Why it is not known, or what is open beside the verdict. */
  reasons: string[]
  untried: string[]; assumed: string[]; limits: string
  /** The result as `--json` prints it, or the whole record. */
  data: unknown
}
type Any = Record<string, unknown>
export const obj = (v: unknown): Any => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Any) : {})
export const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
export const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
export const str = (v: unknown): string => (typeof v === 'string' ? v : '')
/** A sentence in both languages, or one text. */
export const say = (v: unknown, lang: LangCode): string => (typeof v === 'string' ? v : str(obj(v)[lang]) || str(obj(v).en))
export const strings = (v: unknown): string[] => list(v).map((x) => (typeof x === 'string' ? x : JSON.stringify(x) ?? ''))

/** `.None` when this is no page of the program. */
export function pageOf(text: string | null | undefined): Page | null {
  try {
    const p = obj(JSON.parse(text ?? 'null')), kind = str(p.kind)
    if (kind !== 'plan' && kind !== 'follow' && kind !== 'holds') return null
    return { kind, lang: p.lang === 'tr' ? 'tr' : 'en', id: str(p.id), name: str(p.name), at: str(p.at), said: str(p.said), reasons: strings(p.reasons), untried: strings(p.untried), assumed: strings(p.assumed), limits: str(p.limits), data: p.data }
  } catch { return null }
}
