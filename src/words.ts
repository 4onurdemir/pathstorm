/** Words for the names and values a map shows. map.blood keeps short ids, map.json says what they mean. */
import type { MapDoc, StateView } from './contract.ts'

export const fieldLabel = (doc: MapDoc, name: string) => doc.fields?.[name]?.label ?? name
/** `yesNo`: how the reader's language says true and false, unless the map has better words. */
export function valueText(doc: MapDoc, name: string, value: string | number | boolean | undefined, yesNo: readonly [string, string] = ['yes', 'no']): string {
  const words = doc.fields?.[name]?.values, key = String(value)
  if (words && Object.hasOwn(words, key)) return words[key]!
  return value === true ? yesNo[0] : value === false ? yesNo[1] : key
}

/** Names without a label and texts without words, as they occur in these states. Numbers, yes and no speak for themselves. */
export function wordless(doc: MapDoc, states: StateView[]): string[] {
  const out = new Set<string>()
  for (const state of states) {
    for (const [name, value] of Object.entries(state)) {
      if (!doc.fields?.[name]) out.add(name)
      if (typeof value === 'string' && value !== '' && !Object.hasOwn(doc.fields?.[name]?.values ?? {}, value)) out.add(`${name} = ${value}`)
    }
  }
  return [...out].sort()
}
