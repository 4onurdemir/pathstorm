/** How to start npm from a script. On Windows npm is a .cmd file, which Node starts only through a shell; the program behind it needs none. */
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'

export function npm(args) {
  const beside = join(dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js')
  // npm_execpath is set while npm runs a script; under pnpm or yarn it names those instead.
  const script = /npm-cli\.js$/.test(process.env.npm_execpath ?? '') ? process.env.npm_execpath : process.platform === 'win32' && existsSync(beside) ? beside : null
  return script ? [process.execPath, [script, ...args]] : ['npm', args]
}
/** npm's JSON answer. `npm pack` runs our "prepare" first, and npm prints that script's name to the same place. */
export function answerOf(text) {
  for (let at = 0; at >= 0; at = text.indexOf('\n', at) + 1 || -1) {
    if (text[at] !== '[' && text[at] !== '{') continue
    try { return JSON.parse(text.slice(at)) } catch { /* another line that begins like JSON */ }
  }
  throw new Error(`npm gave no JSON answer:\n${text.slice(-2000)}`)
}
