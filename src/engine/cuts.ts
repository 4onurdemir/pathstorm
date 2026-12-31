/**
 * Repairs that nothing on the map can cut short. The most expensive bugs sit there: a rescue, an undo or a
 * cleanup that is itself interrupted.
 *
 * A program cannot see from a step what it is for, so map.json says it: `repairs` on the step, `cuts` on the
 * fault. A step that only sounds like a repair is asked about, never judged. All of this is advice: it changes
 * no verdict and looks at map.json alone.
 */
import type { MapDoc } from '../contract.ts'

export type Uncut = {
  /** Marked as a repair, and no fault says that it cuts it. */
  uncut: string[]
  /** Sounds like a repair, and the map does not say whether it is one. */
  unmarked: string[]
}

// Beginnings of words, English and Turkish. The id counts as words too: `w_restores_data`.
const SOUNDS = /(^|[^\p{L}])(recover|rescu|repair|restor|roll(s|ed|ing)?[ -]?back|(goes|go|going|put|puts|switch|switches)( \p{L}+){0,2} back|undo|revert|compensat|clean(s|ed|ing)?[ -]?up|cleans?($|[^\p{L}])|cleanup|kurtar|onar(ır|ma|ım)|geri (al|dön|koy|yükle|çevir)|temizl|telafi)/iu

const sounds = (step: MapDoc['steps'][number]) => SOUNDS.test(step.id.replace(/[_-]+/g, ' ')) || SOUNDS.test(step.label)

export function uncutRepairs(doc: MapDoc): Uncut {
  const cut = new Set(doc.steps.flatMap((s) => s.cuts ?? []))
  // A fault that happens to mention the cleanup is no repair.
  const normal = doc.steps.filter((s) => s.kind === 'normal' && !cut.has(s.id) && s.cannotBeCut === undefined)
  return { uncut: normal.filter((s) => s.repairs === true).map((s) => s.id), unmarked: normal.filter((s) => s.repairs === undefined && sounds(s)).map((s) => s.id) }
}
