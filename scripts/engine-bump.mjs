#!/usr/bin/env node
/**
 * Moves the tool to another engine version:  node scripts/engine-bump.mjs <version|latest> [--root DIR]
 *
 * It writes two files and nothing else: engine/engine.json, with a new entry that holds the hashes of the
 * release's SHA256SUMS.txt and the new lock, and engine/package.lock. Older entries stay, so that a map
 * the new engine cannot compile can still be explored with the old one. Afterwards run: npm run test:engine-compat
 */
import { spawnSync } from 'node:child_process'
import { copyFileSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'

const REPO = 'https://github.com/anomalyco/blood'
const PACKAGES = {
  'darwin-arm64': { name: 'macos-arm64.tar.gz', program: 'blood' },
  'linux-x64': { name: 'linux-x86_64.tar.gz', program: 'blood' },
  'linux-arm64': { name: 'linux-arm64.tar.gz', program: 'blood' },
  'win32-x64': { name: 'windows-x86_64.zip', program: 'bin/blood.exe' },
}
const { values, positionals: [wanted] } = parseArgs({ allowPositionals: true, options: { root: { type: 'string' } } })
const root = resolve(values.root ?? join(import.meta.dirname, '..')), folder = join(root, 'engine'), file = join(folder, 'engine.json')
const stop = (why) => { console.error(why); process.exit(1) }
if (!wanted) stop('usage: node scripts/engine-bump.mjs <version|latest> [--root DIR]')

async function get(url) {
  const answer = await fetch(url)
  if (!answer.ok) stop(`${answer.status} ${url}`)
  return answer
}
const version = wanted === 'latest'
  ? (await get(`${REPO}/releases/latest`)).url.split('/').at(-1).replace(/^v/, '')
  : wanted.replace(/^v/, '')
if (!/^\d+\.\d+\.\d+$/.test(version)) stop(`"${version}" is not a version`)

const engines = JSON.parse(readFileSync(file, 'utf8')), old = engines.current
if (version === old) { console.log(`already at ${version}`); process.exit(0) }
const tag = `v${version}`, base = `${REPO}/releases/download/${tag}`
const sums = new Map((await (await get(`${base}/SHA256SUMS.txt`)).text()).trim().split('\n').map((l) => l.trim().split(/\s+\*?/).reverse()))
const packages = {}
for (const [system, { name, program }] of Object.entries(PACKAGES)) {
  const pack = `blood-${version}-${name}`, sha256 = sums.get(pack)
  if (!/^[0-9a-f]{64}$/.test(sha256 ?? '')) { console.error(`note: ${tag} has no package for ${system}`); continue }
  packages[system] = { file: pack, url: `${base}/${pack}`, sha256, program }
}
if (Object.keys(packages).length === 0) stop(`${tag} has no package this tool knows`)

let work
try {
  // The tool's own installer does the rest: download, SHA-256, unpack, start.
  const { ensureEngine, engineEnv } = await import(pathToFileURL(join(root, 'src/engine/toolchain.ts')).href)
  const { blood } = await ensureEngine({ version, packages, log: (l) => console.log(l) })
  const { tempFolder } = await import(pathToFileURL(join(root, 'src/engine/temp.ts')).href)
  work = await tempFolder('build', 'bump-')
  for (const name of ['package.blood', 'package.lock']) copyFileSync(join(folder, name), join(work, name))
  const done = spawnSync(blood, ['--no-color', 'pkg', 'update'], { cwd: work, env: engineEnv(false), encoding: 'utf8' })
  if (done.status !== 0) throw new Error(`blood pkg update failed:\n${done.stdout}${done.stderr}`)
  const lock = readFileSync(join(work, 'package.lock'), 'utf8')
  if (!lock.includes(`refs/tags/${tag}`)) throw new Error(`the new lock file does not point to ${tag}:\n${lock}`)
  const next = `${JSON.stringify({ ...engines, current: version, versions: { ...engines.versions, [version]: { tag, lock, packages } } }, null, 2)}\n`
  const { parseManifest } = await import(pathToFileURL(join(root, 'src/engine/version.ts')).href)
  parseManifest(next)
  writeFileSync(join(folder, 'package.lock'), lock)
  writeFileSync(file, next)
} catch (error) {
  stop(`nothing was changed: ${error.message}`)
} finally {
  if (work) rmSync(work, { recursive: true, force: true })
}
console.log(`engine ${old} -> ${version}. Now run: npm run test:engine-compat`)
