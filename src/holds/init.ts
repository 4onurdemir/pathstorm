/** Writes a test and a settings file that run at once, on a small example, for the agent to change. */
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { BadSettings } from './settings.ts'

export const LANGUAGES = {
  php: { ext: 'php', command: 'php tests/holds/play.php', signs: ['composer.json'] },
  typescript: { ext: 'ts', command: 'node --disable-warning=ExperimentalWarning tests/holds/play.ts', signs: ['tsconfig.json', 'package.json'] },
  python: { ext: 'py', command: 'python3 tests/holds/play.py', signs: ['pyproject.toml', 'requirements.txt', 'setup.py', 'manage.py', 'Pipfile'] },
} as const
export type Language = keyof typeof LANGUAGES

export function guessLanguage(root: string): Language | null {
  // A PHP project often has a package.json for its pages as well, so PHP is asked first.
  return (['php', 'python', 'typescript'] as Language[]).find((l) => LANGUAGES[l].signs.some((f) => existsSync(join(root, f)))) ?? null
}
/** Returns the files it wrote, from the project folder. Never writes over a file. */
export function writeSkeleton(root: string, language: string, templates: string): { files: string[]; settings: string } {
  if (!(language in LANGUAGES)) throw new BadSettings(`--init: one of ${Object.keys(LANGUAGES).join(', ')}`)
  const { ext, command } = LANGUAGES[language as Language], from = join(templates, language), to = 'tests/holds', settings = `${to}/holds.json`
  const copies: [string, string][] = [[`play.${ext}`, `${to}/play.${ext}`], [`old/pay.${ext}`, `${to}/sample/old/pay.${ext}`], [`new/pay.${ext}`, `${to}/sample/new/pay.${ext}`]]
  const files = [...copies.map(([, f]) => f), settings], there = files.filter((f) => existsSync(join(root, f)))
  if (there.length) throw new BadSettings(`--init writes over nothing; already there: ${there.join(', ')}`)
  for (const [a, b] of copies) { mkdirSync(dirname(join(root, b)), { recursive: true }); cpSync(join(from, a), join(root, b)) }
  const code = readFileSync(join(from, `new/pay.${ext}`), 'utf8').split('\n'), line = (what: RegExp) => String(code.findIndex((l) => what.test(l)) + 1)
  const marks: Record<string, string> = { COMMAND: command, EXT: ext, CHARGE: line(/charge\(/), MARK: line(/UPDATE/), PAY: line(/pay\(/) }
  writeFileSync(join(root, settings), readFileSync(join(templates, 'settings.json'), 'utf8').replace(/\b(COMMAND|EXT|CHARGE|MARK|PAY)\b/g, (m) => marks[m]!))
  return { files, settings }
}
