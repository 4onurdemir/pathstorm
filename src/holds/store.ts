/** Results of `holds` inside the project, one file each. Nothing here is an ok or a proof; it may be deleted at any time. */
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { HoldsResult } from './run.ts'
import type { HoldsSettings } from './settings.ts'

export type HoldsRecord = {
  schema: 1; runId: string; startedAt: string; finishedAt: string
  /** The command that plays all orders again. */
  again: string
  settings: Pick<HoldsSettings, 'mustNotHappen' | 'whyNotOneConstraint' | 'old' | 'new' | 'command' | 'writes' | 'writers' | 'notWriters' | 'notPossible' | 'repeats' | 'sample'>
  result: HoldsResult
}
const ID = /^held-[0-9]{8}-[0-9]{6}-[0-9a-f]{4}$/
const folder = (dir: string) => join(dir, 'holds')

export function newHoldsId(at = new Date()): string {
  const d = at.toISOString().replace(/[-:]/g, '')
  return `held-${d.slice(0, 8)}-${d.slice(9, 15)}-${randomBytes(2).toString('hex')}`
}
/** `dir`: the tool's folder in the project. */
export function saveHolds(dir: string, record: HoldsRecord): void {
  const at = folder(dir), file = join(at, `${record.runId}.json`)
  mkdirSync(at, { recursive: true })
  // Results belong to this computer; the test and its settings are what the project keeps.
  if (!existsSync(join(at, '.gitignore'))) writeFileSync(join(at, '.gitignore'), '*\n')
  writeFileSync(`${file}.new`, JSON.stringify(record)); renameSync(`${file}.new`, file)
}
/** Newest first. */
export const holdsIds = (dir: string) => existsSync(folder(dir)) ? readdirSync(folder(dir)).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).filter((id) => ID.test(id)).sort().reverse() : []
export function loadHolds(dir: string, id: string): HoldsRecord | null {
  if (!holdsIds(dir).includes(id)) return null
  try { const r = JSON.parse(readFileSync(join(folder(dir), `${id}.json`), 'utf8')) as HoldsRecord; return r.schema === 1 && r.runId === id && r.result?.breaking ? r : null } catch { return null }
}
