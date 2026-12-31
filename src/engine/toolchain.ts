/**
 * Finds or installs an engine named in engine/engine.json. Everything stays in the tool's own cache,
 * nothing is global, and several versions can stand side by side.
 *
 * Installed and run: macos-arm64, and in CI linux-x86_64 and windows-x86_64. NOT RUN: linux-arm64. The Windows package is
 * a zip with bin/ and share/ folders, and its own release calls it experimental.
 */
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { arch, platform, release } from 'node:os'
import { join, win32 } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { cacheRoot } from './cache.ts'
import { moveOver } from './move.ts'
import { sweepTemp, tempFolder } from './temp.ts'
import { currentEngine, engineFile, type Archive } from './version.ts'

export class EngineMissing extends Error {}

const SUPPORTED = 'Supported: macOS 15 or newer on Apple Silicon; Linux with glibc 2.27 or newer on x64 and arm64; Windows 10 or 11 on x64.'

export type Host = { platform: string; arch: string; release: string; /** Undefined on a Linux without glibc. */ glibc?: string }

export function thisHost(): Host {
  const report = process.report?.getReport() as { header?: { glibcVersionRuntime?: string } } | undefined
  return { platform: platform(), arch: arch(), release: release(), glibc: report?.header?.glibcVersionRuntime }
}

/** The package for a system, or a refusal that says why. */
export function archiveFor(host: Host, version = currentEngine, packages: Record<string, Archive> | undefined = engineFile.versions[version]?.packages): Archive {
  if (!packages) throw new EngineMissing(`engine ${version} is not listed in engine/engine.json; listed: ${Object.keys(engineFile.versions).join(', ')}`)
  const refuse = (why: string): never => { throw new EngineMissing(`the engine cannot run here: ${why}. ${SUPPORTED}`) }
  if (host.platform === 'darwin') {
    if (host.arch !== 'arm64') return refuse('there is no engine for an Intel Mac (on Apple Silicon, use an arm64 build of Node)')
    if (Number.parseInt(host.release, 10) < 24) return refuse('it needs macOS 15 or newer')
  }
  if (host.platform === 'linux') {
    if (!host.glibc) return refuse('this Linux has no glibc; there is no engine for musl systems such as Alpine')
    const [major, minor] = host.glibc.split('.').map(Number)
    if (major < 2 || (major === 2 && minor < 27)) return refuse(`it needs glibc 2.27, this system has glibc ${host.glibc}`)
  }
  return packages[`${host.platform}-${host.arch}`] ?? refuse(`there is no engine ${version} for ${host.platform} ${host.arch}`)
}

/**
 * Ways to unpack, tried in order. Windows has both programs built in. They are called by full path:
 * a tar from another package may come first on the path and may not read zip files.
 */
export function unpackCommands(archive: string, into: string, system: string = platform(), systemRoot = process.env.SystemRoot ?? 'C:\\Windows'): { command: string; args: string[] }[] {
  if (system !== 'win32') return [{ command: 'tar', args: ['-xzf', archive, '-C', into] }]
  const quoted = (path: string) => `'${path.replaceAll("'", "''")}'`
  return [
    { command: win32.join(systemRoot, 'System32', 'tar.exe'), args: ['-xf', archive, '-C', into] },
    {
      command: win32.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      args: ['-NoProfile', '-NonInteractive', '-Command', `$ErrorActionPreference = 'Stop'; Expand-Archive -LiteralPath ${quoted(archive)} -DestinationPath ${quoted(into)} -Force`],
    },
  ]
}

export type Engine = { version: string; blood: string; env: NodeJS.ProcessEnv }

export { cacheRoot }

const CLANG: Record<string, string> = {
  darwin: 'clang is missing. Install the Xcode Command Line Tools: xcode-select --install',
  linux: 'clang 16 or newer is missing. Install it with your package manager.',
  win32: 'clang 16 or newer is missing. Install LLVM (with lld-link) and the Visual Studio Build Tools with the C++ workload and a Windows SDK, or set BLOOD_CC to clang.exe.',
}

const engineDir = (version: string) => join(cacheRoot(), 'engine', version)

export function run(command: string, args: string[], opts: { cwd?: string; env?: NodeJS.ProcessEnv; timeoutMs?: number; signal?: AbortSignal } = {}): Promise<{ code: number | null; out: string; /** Ended by a signal, for example Ctrl-C, instead of by itself. */ interrupted: boolean }> {
  return new Promise((done) => {
    const child = spawn(command, args, { cwd: opts.cwd, env: opts.env ?? process.env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, timeout: opts.timeoutMs })
    let out = ''
    child.stdout.on('data', (d) => { out += d })
    child.stderr.on('data', (d) => { out += d })
    const stop = () => { child.kill('SIGKILL') }
    if (opts.signal?.aborted) stop()
    opts.signal?.addEventListener('abort', stop, { once: true })
    const end = (code: number | null, signal: string | null, more = '') => {
      opts.signal?.removeEventListener('abort', stop)
      // 128 plus the number of the signal is how a program says that it stopped because of one; the last code is Ctrl-C on Windows.
      done({ code, out: out + more, interrupted: signal !== null || opts.signal?.aborted === true || [129, 130, 137, 143, 0xC000013A].includes(code ?? 0) })
    }
    child.on('error', (e) => end(null, null, e.message))
    child.on('close', (code, signal) => end(code, signal))
  })
}

/** The engine writes its caches where XDG_CACHE_HOME (on Windows LOCALAPPDATA) points, so it never touches a personal install. */
export function engineEnv(offline: boolean): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, XDG_CACHE_HOME: join(cacheRoot(), 'engine-cache'), BLOOD_TOOLCHAIN: 'local', BLOOD_TOOLCHAIN_AUTO: '0' }
  for (const key of ['BLOOD_DB', 'BLOOD_STD_STORE', 'BLOOD_PKG_CACHE', 'BLOOD_PKG_OFFICIAL_REPO', 'BLOOD_TOOLCHAIN_REPO']) delete env[key]
  if (platform() === 'win32') env.LOCALAPPDATA = env.XDG_CACHE_HOME
  if (offline) env.BLOOD_OFFLINE = '1'
  else delete env.BLOOD_OFFLINE
  return env
}

async function sha256(file: string): Promise<string> {
  const hash = createHash('sha256')
  await pipeline(createReadStream(file), hash)
  return hash.digest('hex')
}

/** The installed engine, or null. Never downloads. */
export async function findEngine(version = currentEngine, packages = engineFile.versions[version]?.packages): Promise<Engine | null> {
  const dir = engineDir(version), program = packages?.[`${platform()}-${arch()}`]?.program
  if (!program || !existsSync(join(dir, 'ready.json')) || !existsSync(join(dir, program))) return null
  return { version, blood: join(dir, program), env: engineEnv(true) }
}

/**
 * Installs the engine if needed. `archive` or PATHSTORM_ENGINE_ARCHIVE names a file already on disk;
 * it has to match the same SHA-256 as a download.
 */
export async function ensureEngine(opts: { version?: string; /** For a version no manifest lists yet; used by the bump script. */ packages?: Record<string, Archive>; archive?: string; log?: (line: string) => void } = {}): Promise<Engine> {
  await sweepTemp()
  const version = opts.version ?? currentEngine
  const found = await findEngine(version, opts.packages)
  if (found) return found
  const log = opts.log ?? (() => {})
  const wanted = archiveFor(thisHost(), version, opts.packages)
  const clang = await run(process.env.BLOOD_CC ?? 'clang', ['--version'])
  const major = /clang version (\d+)/.exec(clang.out)?.[1]
  if (clang.code !== 0 || (platform() !== 'darwin' && Number(major) < 16)) throw new EngineMissing(CLANG[platform()] ?? CLANG.linux)

  const work = await tempFolder('engine', '.install-')
  try {
    let archive = opts.archive ?? (version === currentEngine ? process.env.PATHSTORM_ENGINE_ARCHIVE : undefined)
    if (!archive) {
      archive = join(work, wanted.file)
      log(`downloading ${wanted.url} (about 140 MB)`)
      const answer = await fetch(wanted.url)
      if (!answer.ok || !answer.body) throw new EngineMissing(`download failed: ${answer.status} ${wanted.url}`)
      await pipeline(Readable.fromWeb(answer.body as import('node:stream/web').ReadableStream), createWriteStream(archive))
    }
    const sum = await sha256(archive)
    if (sum !== wanted.sha256) throw new EngineMissing(`the engine archive does not match its SHA-256.\nexpected ${wanted.sha256}\ngot      ${sum}`)
    const into = join(work, 'engine')
    await mkdir(into)
    const errors: string[] = []
    for (const { command, args } of unpackCommands(archive, into)) {
      const done = await run(command, args)
      if (done.code === 0 && existsSync(join(into, wanted.program))) { errors.length = 0; break }
      errors.push(`${command}: ${done.out.trim() || `no ${wanted.program} after unpacking`}`)
    }
    if (errors.length > 0) throw new EngineMissing(`could not unpack the engine:\n${errors.join('\n')}`)
    const answer = await run(join(into, wanted.program), ['--version'], { env: engineEnv(true) })
    if (!answer.out.includes(version)) throw new EngineMissing(`the unpacked engine does not start as version ${version}: ${answer.out.trim()}`)
    await writeFile(join(into, 'ready.json'), JSON.stringify({ version, sha256: sum }))
    try { moveOver(into, engineDir(version)) } catch (error) { if (!existsSync(join(engineDir(version), 'ready.json'))) throw error }
    log(`engine ${version} is ready in ${engineDir(version)}`)
  } finally {
    // The archive holds read-only folders.
    if (platform() !== 'win32') await run('chmod', ['-R', 'u+w', work])
    await rm(work, { recursive: true, force: true })
  }
  return { version, blood: join(engineDir(version), wanted.program), env: engineEnv(true) }
}

export async function engineReceipt(version = currentEngine): Promise<{ version: string; sha256: string } | null> {
  try { return JSON.parse(await readFile(join(engineDir(version), 'ready.json'), 'utf8')) } catch { return null }
}
