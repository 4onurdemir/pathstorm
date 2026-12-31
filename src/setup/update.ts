/**
 * `update`: a newer engine, never by itself. Fetches one small file from the project's repository,
 * which names the newest engine version that passed the project's own checks. The new engine is
 * installed beside the old one and used only after the self test passed with it.
 */
import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { withLock } from '../cli/lock.ts'
import { moveOver } from '../engine/move.ts'
import { compareVersions, parseManifest } from '../engine/version.ts'
import { REPOSITORY } from './repository.ts'

export type News =
  | { state: 'current'; have: string; offered: string }
  | { state: 'newer'; have: string; offered: string; manifest: string }
  | { state: 'tool-too-old'; have: string; offered: string; needsTool: string }

const VERSION = /^\d{1,6}\.\d{1,6}\.\d{1,6}$/, MAX_BYTES = 1_000_000
/** A pre-release of the tool counts as the version it leads to. */
export const isNewer = (a: string, b: string) => compareVersions(a.split('-')[0]!, b.split('-')[0]!) > 0
const isLocal = (url: URL) => url.protocol === 'http:' && (url.hostname === '127.0.0.1' || url.hostname === 'localhost')

export const manifestUrl = (env: NodeJS.ProcessEnv) => env.PATHSTORM_MANIFEST_URL ?? REPOSITORY.manifest

/** The engine part reads the file strictly; asked first is only whether this tool is new enough to read it at all. */
export function readManifest(text: string, toolVersion: string, platform: string): { offered: string; needsTool: string | null } {
  let m: { minToolVersion?: unknown; current?: unknown } | null
  try { m = JSON.parse(text) as typeof m } catch { throw new Error('the version file is not valid JSON') }
  if (typeof m?.minToolVersion === 'string' && VERSION.test(m.minToolVersion) && isNewer(m.minToolVersion, toolVersion)) {
    return { offered: typeof m.current === 'string' && VERSION.test(m.current) ? m.current : '?', needsTool: m.minToolVersion }
  }
  const file = parseManifest(text)
  if (!file.versions[file.current]!.packages[platform]) throw new Error(`there is no engine ${file.current} for ${platform}`)
  return { offered: file.current, needsTool: null }
}
function secure(text: string): boolean { try { const u = new URL(text); return u.protocol === 'https:' || isLocal(u) } catch { return false } }

export async function look(o: { url: string; have: string; toolVersion: string; platform: string }): Promise<News> {
  if (!secure(o.url)) throw new Error(`${o.url} is not an HTTPS address`)
  let answer: Response
  try { answer = await fetch(o.url, { signal: AbortSignal.timeout(20_000), headers: { accept: 'application/json' } }) } catch (e) { throw new Error(`could not reach ${o.url}: ${((e as Error).cause as Error | undefined)?.message ?? (e as Error).message}`) }
  if (!secure(answer.url)) throw new Error('the version file was moved to an address that is not HTTPS')
  if (!answer.ok) throw new Error(`${o.url} answered ${answer.status}`)
  const text = await answer.text()
  if (text.length > MAX_BYTES) throw new Error('the version file is far too large')
  const { offered, needsTool } = readManifest(text, o.toolVersion, o.platform)
  if (needsTool) return { state: 'tool-too-old', have: o.have, offered, needsTool }
  // An older version is never offered: going back could bring a repaired fault back.
  return isNewer(offered, o.have) ? { state: 'newer', have: o.have, offered, manifest: text } : { state: 'current', have: o.have, offered }
}

export type Try = (env: NodeJS.ProcessEnv, args: string[]) => Promise<{ code: number | null; out: string }>
/** The choice of engine is made when the program starts, so the new one is tried in a process of its own. */
export const tryWith = (script: string, log: (l: string) => void): Try => (env, args) => new Promise((done) => {
  const child = spawn(process.execPath, [script, ...args], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  let out = ''
  child.stdout.on('data', (d: Buffer) => { out += String(d) })
  child.stderr.on('data', (d: Buffer) => { out += String(d); for (const l of String(d).split('\n')) if (l.trim()) log(l) })
  child.on('error', (e) => done({ code: null, out: e.message }))
  child.on('close', (code) => done({ code, out }))
})

/** Installs, tests, and only then switches. Whatever goes wrong before the last line, the old engine stays in use. */
export async function switchTo(o: { manifest: string; version: string; cache: string; env: NodeJS.ProcessEnv; attempt: Try }): Promise<{ ok: true } | { ok: false; why: string }> {
  mkdirSync(o.cache, { recursive: true })
  const candidate = join(o.cache, `engine.${process.pid}.candidate.json`)
  writeFileSync(candidate, o.manifest)
  try {
    const env: NodeJS.ProcessEnv = { ...o.env, PATHSTORM_ENGINE_MANIFEST: candidate }
    // A leftover archive of the old version must not be taken for the new one.
    delete env.PATHSTORM_ENGINE_ARCHIVE
    const installed = await o.attempt(env, ['doctor', '--install', '--json'])
    let engine: { ok: boolean; text: string } | undefined, error: string | undefined
    try { const r = JSON.parse(installed.out.trim().split('\n').at(-1)!) as { error?: string; checks?: { id: string; ok: boolean; text: string }[] }; error = r.error; engine = r.checks?.find((c) => c.id === 'engine') } catch { /* told below */ }
    if (!engine?.ok) return { ok: false, why: `the new engine could not be installed: ${error ?? tail(installed.out)}` }
    if (!engine.text.includes(o.version)) return { ok: false, why: `the tool started with "${engine.text}" instead of the new version` }
    const tested = await o.attempt(env, ['selftest'])
    if (tested.code !== 0) return { ok: false, why: `the self test failed with the new engine:\n${tail(tested.out)}` }
    // Another update may have finished while this one was testing. Looking and switching are one step.
    return withLock(join(o.cache, 'engine.lock'), () => {
      const file = join(o.cache, 'engine.json')
      let now: string | undefined
      try { now = parseManifest(readFileSync(file, 'utf8')).current } catch { /* none, or not usable */ }
      if (now && isNewer(now, o.version)) return { ok: false as const, why: `engine ${now} was put in use in the meantime` }
      moveOver(candidate, file)
      return { ok: true as const }
    })
  } finally { rmSync(candidate, { force: true }) }
}
const tail = (text: string) => text.trim().split('\n').slice(-12).join('\n')

