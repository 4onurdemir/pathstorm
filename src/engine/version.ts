/**
 * Which engine is in use. One manifest names it, with its packages, hashes and lock file. In order:
 *   1. the file named by PATHSTORM_ENGINE_MANIFEST;
 *   2. engine.json in the tool's cache, if it is valid, newer than the shipped one and made for this tool;
 *   3. engine/engine.json, shipped with the tool and written by scripts/engine-bump.mjs.
 * A manifest can arrive over the network, so nothing in it is used before `parseManifest` has read it.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cacheRoot } from './cache.ts'
import { moveOver } from './move.ts'

export type Archive = { file: string; url: string; sha256: string; /** Where the compiler stands inside the archive. */ program: string }
export type EngineVersion = { tag: string; /** Full text of the package.lock that pins the checker library. */ lock: string; packages: Record<string, Archive> }
export type EngineFile = { current: string; minToolVersion: string; versions: Record<string, EngineVersion> }

/** The shipped `engine/` folder; `src/engine` and `dist/engine` sit at the same depth. */
export const kitRoot = fileURLToPath(new URL('../../engine/', import.meta.url))

const REPO = 'https://github.com/anomalyco/blood'
const VERSION = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/
const SYSTEMS = ['darwin-arm64', 'linux-x64', 'linux-arm64', 'win32-x64']
const PROGRAMS = ['blood', 'bin/blood.exe']

export function compareVersions(a: string, b: string): number {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number))
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]
}

const object = (v: unknown, what: string): Record<string, unknown> => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Error(`engine manifest: ${what} must be an object`)
  return v as Record<string, unknown>
}
const need = (ok: boolean, why: string) => { if (!ok) throw new Error(`engine manifest: ${why}`) }

/** Reads a manifest strictly and returns only the fields it knows. Throws on anything unexpected in them. */
export function parseManifest(text: string): EngineFile {
  let json: unknown
  try { json = JSON.parse(text) } catch { throw new Error('engine manifest: not valid JSON') }
  const top = object(json, 'the file')
  const { current, minToolVersion } = top
  need(typeof current === 'string' && VERSION.test(current), '"current" is not a version')
  need(typeof minToolVersion === 'string' && VERSION.test(minToolVersion), '"minToolVersion" is not a version')
  const versions: EngineFile['versions'] = {}
  for (const [version, raw] of Object.entries(object(top.versions, '"versions"'))) {
    need(VERSION.test(version), `"${version.slice(0, 40)}" is not a version`)
    const v = object(raw, `version ${version}`), tag = `v${version}`
    need(v.tag === tag, `version ${version}: the tag must be ${tag}`)
    const packages: Record<string, Archive> = {}
    for (const [system, rawPack] of Object.entries(object(v.packages, `packages of ${version}`))) {
      need(SYSTEMS.includes(system), `version ${version}: unknown system "${system.slice(0, 40)}"`)
      const { file, url, sha256, program } = object(rawPack, `package ${system} of ${version}`)
      need(typeof file === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(file) && !file.includes('..'), `${version} ${system}: the file name is not a plain name`)
      need(url === `${REPO}/releases/download/${tag}/${file}`, `${version} ${system}: the URL must be the file in the release ${tag} of ${REPO}`)
      need(typeof sha256 === 'string' && /^[0-9a-f]{64}$/.test(sha256), `${version} ${system}: sha256 must be 64 hex digits`)
      need(typeof program === 'string' && PROGRAMS.includes(program), `${version} ${system}: unknown program path`)
      packages[system] = { file, url, sha256, program } as Archive
    }
    need(Object.keys(packages).length > 0, `version ${version} has no package`)
    versions[version] = { tag, lock: checkLock(v.lock, version), packages }
  }
  need(Object.hasOwn(versions, current as string), `the current version ${current} is not listed`)
  return { current: current as string, minToolVersion: minToolVersion as string, versions }
}

/** The lock names what gets fetched and compiled: only the checker library, from the same release. */
function checkLock(lock: unknown, version: string): string {
  need(typeof lock === 'string' && lock.length < 20_000, `version ${version}: the lock file text is missing`)
  const values = (key: string) => [...(lock as string).matchAll(new RegExp(`\\b${key}\\s*:\\s*"([^"]*)"`, 'g'))].map((m) => m[1])
  const only = (key: string, pattern: RegExp) => { const all = values(key); need(all.length === 1 && pattern.test(all[0]), `version ${version}: the lock file has an unexpected "${key}"`) }
  only('name', /^verify$/)
  only('url', /^https:\/\/github\.com\/anomalyco\/blood\.git$/)
  only('path', /^pkg\/verify$/)
  only('ref', new RegExp(`^refs/tags/v${version.replaceAll('.', '\\.')}$`))
  only('commit', /^[0-9a-f]{40}$/)
  only('hash', /^blake3:[0-9a-f]{64}$/)
  return lock as string
}

export type ManifestSource = { from: 'environment' | 'cache' | 'shipped'; path: string; /** Why the manifest in the cache was passed over. */ passedOver?: string }

function choose(): { file: EngineFile; source: ManifestSource } {
  const shippedPath = join(kitRoot, 'engine.json'), shipped = parseManifest(readFileSync(shippedPath, 'utf8'))
  // Versions the shipped manifest knows stay usable, so that old maps can still run.
  const withShipped = (file: EngineFile): EngineFile => ({ ...file, versions: { ...file.versions, ...shipped.versions } })
  const named = process.env.PATHSTORM_ENGINE_MANIFEST
  if (named) return { file: withShipped(parseManifest(readFileSync(named, 'utf8'))), source: { from: 'environment', path: named } }
  const cached = join(cacheRoot(), 'engine.json')
  const fallBack = (passedOver?: string) => ({ file: shipped, source: { from: 'shipped' as const, path: shippedPath, ...(passedOver ? { passedOver } : {}) } })
  if (!existsSync(cached)) return fallBack()
  try {
    const file = parseManifest(readFileSync(cached, 'utf8'))
    if (compareVersions(file.current, shipped.current) <= 0) return fallBack(`its engine ${file.current} is not newer than ${shipped.current}`)
    const tool = (JSON.parse(readFileSync(join(kitRoot, '..', 'package.json'), 'utf8')) as { version: string }).version
    if (compareVersions(file.minToolVersion, tool.split('-')[0]) > 0) return fallBack(`it needs version ${file.minToolVersion} of the tool, this is ${tool}`)
    return { file: withShipped(file), source: { from: 'cache', path: cached } }
  } catch (error) { return fallBack((error as Error).message) }
}

const chosen = choose()
export const manifestSource = chosen.source
export const engineFile = chosen.file
/** The version every map is compiled with unless another one is asked for. */
export const currentEngine = engineFile.current
export const isKnownEngine = (version: string) => Object.hasOwn(engineFile.versions, version)

/** Path of the lock file of a version, or null for a version nobody knows. Written into the cache from the manifest if needed. */
export function lockFile(version: string): string | null {
  if (!isKnownEngine(version)) return null
  const { lock } = engineFile.versions[version], shipped = join(kitRoot, 'package.lock')
  if (existsSync(shipped) && readFileSync(shipped, 'utf8') === lock) return shipped
  const folder = join(cacheRoot(), 'locks'), path = join(folder, `${version}.lock`)
  if (!existsSync(path) || readFileSync(path, 'utf8') !== lock) {
    mkdirSync(folder, { recursive: true })
    const half = `${path}.${process.pid}`
    writeFileSync(half, lock)
    moveOver(half, path)
  }
  return path
}
