/**
 * The language of everything a person reads. The user chooses it once, at setup; it is never guessed.
 * A project may say otherwise. The tool's own sentences exist in English and Turkish; for any other
 * language they are English, while the agent still writes in the chosen one.
 */
import { existsSync, readFileSync, rmdirSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { product } from '../product.ts'
import type { Ctx } from './commands.ts'
import { EXIT, Project, Stop, writeJson } from './project.ts'
import { pickLang, texts, type Lang } from './text.ts'

export const userSettings = (home: string) => join(home, '.local/state', product.bin, 'settings.json')
export const projectSettings = (p: Project) => join(p.dir, 'settings.json')

const NAMED: Record<string, string> = { english: 'en', ingilizce: 'en', turkish: 'tr', türkçe: 'tr', turkce: 'tr', german: 'de', deutsch: 'de', french: 'fr', français: 'fr', spanish: 'es', español: 'es' }
/** "TR", "tr_TR" and "Türkçe" become "tr" or "tr-TR"; null when it names no language. */
export function languageCode(input: string): string | null {
  const word = input.trim().replaceAll('_', '-')
  const text = NAMED[word.toLowerCase()] ?? NAMED[word.toLocaleLowerCase('tr')] ?? word
  try {
    const code = Intl.getCanonicalLocales(text)[0]
    // The standard accepts any two or three letters; a language without a name is a slip of the pen.
    return code && new Intl.DisplayNames(['en'], { type: 'language', fallback: 'none' }).of(code) ? code : null
  } catch { return null }
}
export const sameLanguage = (a: string, b: string) => languageCode(a)?.split('-')[0] === languageCode(b)?.split('-')[0]
/** The name of a language in that language: "Türkçe". */
export const languageName = (code: string) => new Intl.DisplayNames([code], { type: 'language' }).of(code) ?? code

export type Chosen = { code: string; from: 'project' | 'user' }
function read(path: string): string | null {
  if (!existsSync(path)) return null
  let value: unknown
  try { value = (JSON.parse(readFileSync(path, 'utf8')) as { language?: unknown }).language } catch { value = null }
  const code = typeof value === 'string' ? languageCode(value) : null
  if (!code) throw new Stop(`${path} names no language. Repair it with: ${product.bin} language <code>`, EXIT.broken)
  return code
}
export const userLanguage = (home: string) => read(userSettings(home))
export function chosenLanguage(home: string, p?: Project): Chosen | null {
  const own = p ? read(projectSettings(p)) : null
  if (own) return { code: own, from: 'project' }
  const user = userLanguage(home)
  return user ? { code: user, from: 'user' } : null
}

/** The language of the tool's own sentences: --lang, then the choice, then what the computer says. */
export function frameLang(flag: unknown, ctx: Pick<Ctx, 'cwd' | 'home' | 'env'>): Lang {
  if (typeof flag === 'string') return pickLang(flag, {})
  if (ctx.env.PATHSTORM_LANG) return pickLang(ctx.env.PATHSTORM_LANG, {})
  let chosen: Chosen | null = null
  // A damaged settings file must not keep the repairing command from speaking.
  try { chosen = chosenLanguage(ctx.home, Project.find(ctx.cwd, ctx.home)) } catch { /* said by the command that needs it */ }
  return chosen ? pickLang(chosen.code, {}) : pickLang(undefined, ctx.env)
}

/** For commands that make or read words for people. */
export function requireLanguage(ctx: Pick<Ctx, 'home'>, p: Project, lang: Lang): Chosen {
  const chosen = chosenLanguage(ctx.home, p)
  if (!chosen) throw new Stop(texts[lang].noLanguage, EXIT.missing)
  return chosen
}

export function writeLanguage(path: string, code: string): void { writeJson(path, { language: code }) }
/** Takes the choice back, and the folder with it if nothing else is in there. */
export function forgetLanguage(home: string): void {
  rmSync(userSettings(home), { force: true })
  try { rmdirSync(dirname(userSettings(home))) } catch { /* other files are there */ }
}
