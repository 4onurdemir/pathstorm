/** Looks for places that seem to write the data of the rule and that nobody spoke of. A hint from words, not an analysis. */
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import type { HoldsSettings } from './settings.ts'

const SKIP_DIR = new Set(['node_modules', 'vendor', 'dist', 'build', '.git', '.venv', 'venv', 'target', 'coverage'])
const CODE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|py|php|rb|go|java|kt|cs|rs|ex|exs|scala|swift|sql|sh|vue|svelte|prisma)$/i
const NOT_LIVE = /(^|\/)(tests?|specs?|__tests__|fixtures?|factories|seeds?|seeders|migrations?|migrate|docs?|examples?)(\/|$)|[._-](test|spec)\.\w+$|\.d\.ts$|(^|\/)(schema|structure)\.\w+$/i
const WRITE = /\b(insert\s+into|update|delete\s+from|replace\s+into|upsert|merge\s+into|truncate)\b|(\.|->|::)(save|create|update|destroy|delete|upsert|insert|increment|decrement|write)\w*[!?]?\s*(\(|$|\s)/i

function files(code: string): string[] {
  if (existsSync(join(code, '.git'))) {
    try { return execFileSync('git', ['-C', code, 'ls-files', '-co', '--exclude-standard', '-z'], { maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] }).toString().split('\0').filter(Boolean) } catch { /* looked through by hand */ }
  }
  const out: string[] = []
  const walk = (dir: string) => { for (const e of readdirSync(dir, { withFileTypes: true })) { if (e.isDirectory()) { if (!SKIP_DIR.has(e.name)) walk(join(dir, e.name)) } else if (e.isFile()) out.push(relative(code, join(dir, e.name)).split(sep).join('/')) } }
  walk(code)
  return out
}

/** One line per file: the first line near which the data is named and something is written. */
export function maybeWriters(s: HoldsSettings, code: string): string[] {
  const known = new Set([...s.writers, ...s.writes].map((p) => p.at.replace(/:\d+$/, '').replace(/^\.\//, ''))), away = [...Object.keys(s.notWriters), ...s.carry].map((p) => p.replace(/^\.\//, ''))
  const name = new RegExp(`(?<![A-Za-z0-9])(${s.data.map((d) => d.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![A-Za-z0-9])`, 'i')
  return files(code).flatMap((f) => {
    if (!CODE.test(f) || NOT_LIVE.test(f) || f.split('/').some((p) => SKIP_DIR.has(p)) || known.has(f)) return []
    if (away.some((a) => f === a || f.startsWith(a.endsWith('/') ? a : `${a}/`))) return []
    const path = join(code, f)
    if (!existsSync(path) || statSync(path).size > 1_000_000) return []
    const lines = readFileSync(path, 'utf8').split('\n')
    const at = lines.findIndex((l, i) => name.test(l) && lines.slice(Math.max(0, i - 1), i + 3).some((x) => WRITE.test(x)))
    return at < 0 ? [] : [`${f}:${at + 1}`]
  })
}

const SPEAKS: Record<string, RegExp> = {
  expires: /\b\w*(lease|ttl|expir|locked_?(at|until)|visibility_?timeout|stale)\w*/i,
  exhausted: /\b\w*(max_?(attempts|retries|tries)|attempts|retries|retry|retry_on)\b/i,
  late: /\b\w*(webhook|callback_?url|timeout)\w*/i,
}
/** A kind was ruled out, but a file of the fix has a word for it: said next to the reason, for a second look. */
export function doubts(s: HoldsSettings, code: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [kind, word] of Object.entries(SPEAKS)) if (kind in s.notPossible) for (const f of new Set([...s.writes, ...s.writers].map((p) => p.at.replace(/:\d+$/, '')))) {
    const lines = readFileSync(join(code, f), 'utf8').split('\n'), i = lines.findIndex((l) => word.test(l))
    if (i >= 0) { out[kind] = `${f}:${i + 1} "${word.exec(lines[i]!)![0]}"`; break }
  }
  return out
}
