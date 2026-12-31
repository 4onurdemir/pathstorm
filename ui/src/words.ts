/** Says what is in the data with the words the data brings along. Raw field names and values are the last resort. */
import type { Finding, MapDoc, PathStep, Result, StateView, Value } from './types.ts'
import type { Messages } from './i18n/en.ts'

export const fieldLabel = (map: MapDoc, key: string) => map.fields?.[key]?.label ?? key
export const fieldValue = (map: MapDoc, key: string, v: Value | undefined, t: Messages) =>
  v === undefined ? t.bug.unknownBefore : map.fields?.[key]?.values?.[String(v)] ?? (typeof v === 'boolean' ? (v ? t.yes : t.no) : typeof v === 'number' ? t.n(v) : v)

/** One sentence: what goes wrong. */
export const wrong = (f: Finding) => f.summary ?? f.harm
/** Older runs carry a list like "A = Expired, file A = false" here. Nobody should have to read that. */
export const isRaw = (f: Finding) => !!f.automatic?.includes('actual') || /\S = \S/.test(f.actual)

/** Situations whose full state is in the data, found by the steps that lead to them. */
export function knownStates(r: Result, side: 'before' | 'after'): Map<string, { now: PathStep; was?: StateView }> {
  const out = new Map<string, { now: PathStep; was?: StateView }>()
  const add = (path: PathStep[] | undefined, start?: StateView) => {
    const steps = path?.filter((p) => p.step) ?? []
    steps.forEach((now, i) => out.set(steps.slice(0, i + 1).map((p) => p.step).join('>'), { now, was: i ? steps[i - 1].state : start }))
  }
  const e = r.explorations.find((x) => x.variant === side)
  e?.rules.forEach((x) => add(x.path, x.start)); add(e?.stuck.path, e?.stuck.start)
  if (side === 'after') r.findings.forEach((f) => add(f.afterFix?.path))
  return out
}
export const languageName = (code: string, t: Messages) => { try { return new Intl.DisplayNames([t.code], { type: 'language' }).of(code) ?? code } catch { return code } }
