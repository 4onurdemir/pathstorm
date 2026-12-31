/** The report as one file: the interface's own export page with the result inside. */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { EXIT, Stop } from '../cli/project.ts'
import { packageRoot } from '../cli/tools.ts'
import type { Result } from '../contract.ts'

export const uiRoot = join(packageRoot, 'dist/ui')

export function reportHtml(result: Result, page = join(uiRoot, 'report.html'), others: Record<string, Result> = {}): string {
  if (!existsSync(page)) throw new Stop(`${page} is missing: the interface is not built. In a checkout run: npm run build:ui`, EXIT.missing)
  const html = readFileSync(page, 'utf8'), mark = 'id="embedded-result">null<'
  if (html.split(mark).length !== 2) throw new Stop('the export page has no single place for the result', EXIT.broken)
  // "<" would end the script block early, whatever a label contains.
  return html.replace(mark, () => `id="embedded-result">${JSON.stringify(Object.keys(others).length ? { ...result, others } : result).replace(/</g, '\\u003c')}<`)
}
