/**
 * Drafts: an agent tries a doubt of its own on a small map, without the user's ok. The rules are then the agent's
 * alone, so a draft is never clean, never proves anything, never ends a piece of work and never turns into more.
 *
 * Whether that is allowed depends on what a mistake would cost, and the map has to say so (`stakes`). The tool cannot
 * know whether the agent wrote the truth. It asks back where the words of the map speak of money, loss or access, and
 * a map that was called "high" once does not become "low" to get round the user.
 */
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import type { MapDoc } from '../contract.ts'
import type { Context } from '../report/run.ts'
import { keep, keptMap, openMessages, requireApproval, standing } from './approval.ts'
import { EXIT, readJson, Stop, type Project } from './project.ts'
import type { Text } from './text.ts'
import type { LoadedMap } from './tools.ts'

// Beginnings of words, English and Turkish.
const HEAVY = /(?<!\p{L})(money|pay(s|ing|ment|out)?(?!\p{L})|paid|charg|refund|invoic|balance|price|discount|credit|delet|lost(?!\p{L})|los(e|es|ing|s)(?!\p{L})|access|permission|password|secret|security|leak|para(?!\p{L})|para(s|y|n|d)[ıiaı]|ücret|öde[mnrdy]|kapora|iade|fatura|bakiye|kredi|indirim|fiyat|sil(er|in|me|di|iyor|ecek|ip)|kay[ıi]p|kayb|yetki|erişi|şifre|parola|güvenli|sız(ar|ma|dır))\p{L}*/giu

/** Words of a "low" map that speak of something that is rarely low. Asked about, never judged. */
export function heavyWords(doc: MapDoc): string[] {
  if (doc.stakes !== 'low') return []
  const text = [doc.title, doc.goal, ...doc.rules.flatMap((r) => [r.text, r.harm ?? ''])].join('\n').replace(/İ/g, 'i')
  return [...new Set((text.match(HEAVY) ?? []).map((x) => x.toLowerCase()))]
}

/** Every copy of this map that was explored, proposed or refused as a draft. */
function wasHigh(p: Project, id: string): boolean {
  const dir = join(p.mapDir(id), 'approved')
  return existsSync(dir) && readdirSync(dir).some((hash) => keptMap(p, id, hash)?.doc.stakes === 'high')
}

export function requireDraft(p: Project, id: string, map: LoadedMap, t: Text, pick = false): void {
  // Only picks orders for `holds`, where the real code decides. It opens nothing else: lists and reports still ask for the ok.
  if (pick) return
  if (map.doc.stakes === 'high') {
    // Kept, so that writing "low" right after this changes nothing.
    keep(p, id, map)
    throw new Stop(t.draftHigh(id), EXIT.notApproved)
  }
  if (map.doc.stakes !== 'low') throw new Stop(t.draftStakes)
  if (openMessages(p, id)) throw new Stop(t.waiting(id), EXIT.notApproved)
  if (wasHigh(p, id)) throw new Stop(t.draftWasHigh(id), EXIT.notApproved)
}

const runsOf = (p: Project, id: string, hash: string) => p.runs().flatMap((r) => { const c = readJson<Context>(join(p.runDir(r), 'context.json')); return c && c.mapId === id && c.mapHash === hash ? [c] : [] })

/**
 * What lists made from a map rest on: the user's ok, a draft of exactly this map, or an example that ships with the
 * tool and is unchanged. Anything else is refused.
 */
export function basisOf(p: Project, id: string, map: LoadedMap, t: Text): 'agreed' | 'example' | 'draft' {
  const runs = runsOf(p, id, map.hash)
  if (runs.some((c) => c.example)) return 'example'
  if (standing(p, id, map).state !== 'go' && runs.some((c) => c.draft)) { requireDraft(p, id, map, t); return 'draft' }
  requireApproval(p, id, map, t)
  return 'agreed'
}
