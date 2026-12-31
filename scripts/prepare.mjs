/** Builds everything, the interface included. npm runs this after a plain `npm install` and when it installs the tool from git. */
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { npm } from './npm.mjs'

const root = join(import.meta.dirname, '..'), ui = join(root, 'ui')
// During `npm install -g` npm hands its own settings down (global, prefix); the inner npm must not act on them.
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^npm_(config_(global|prefix|location|local_prefix|omit|include|production|dry_run|json|silent|loglevel)|package_|lifecycle_)/i.test(k)))
const INSTALL = ['ci', '--ignore-scripts', '--include=dev', '--no-audit', '--no-fund']
for (const [command, args, cwd] of [
  // With `npm install -g <git address>` npm does not put the compiler into its own copy.
  ...(existsSync(join(root, 'node_modules/typescript')) ? [] : [[...npm(INSTALL), root]]),
  [process.execPath, [join(root, 'scripts/build.mjs')], root],
  [...npm(INSTALL), ui],
  [...npm(['run', 'build']), ui],
]) {
  // Standard output belongs to whoever called npm, for example `npm pack --json`.
  const done = spawnSync(command, args, { cwd, env, stdio: ['inherit', 2, 2] })
  if (done.status !== 0) { console.error(`building failed: ${args.join(' ')}${done.error ? ` (${done.error.message})` : ''}`); process.exit(done.status ?? 1) }
}
