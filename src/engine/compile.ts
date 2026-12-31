/** Turns map.blood into a program. Compiled maps are kept by content, so nothing is built twice. */
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { copyFile, cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tempFolder } from './temp.ts'
import { moveOver } from './move.ts'
import { cacheRoot, engineEnv, ensureEngine, run } from './toolchain.ts'
import { currentEngine, kitRoot, lockFile } from './version.ts'

export { kitRoot }

const PROGRAM = process.platform === 'win32' ? 'map.exe' : 'map'

export type Compiled = { ok: true; program: string } | { ok: false; error: string; /** The compiler was stopped. That says nothing about the map. */ interrupted?: true }

async function kitFiles(): Promise<string[]> {
  return [...(await readdir(join(kitRoot, 'kit'))).filter((f) => f.endsWith('.blood')).sort().map((f) => join('kit', f)), 'main.blood', 'package.blood']
}

export async function compileMap(source: string, version = currentEngine, signal?: AbortSignal): Promise<Compiled> {
  const files = await kitFiles()
  const hash = createHash('sha256').update(`${version}\n`).update(source)
  const lock = lockFile(version)
  if (!lock) return { ok: false, error: `there is no lock file for engine ${version}` }
  hash.update(await readFile(lock))
  for (const file of files) hash.update(await readFile(join(kitRoot, file)))
  const home = join(cacheRoot(), 'maps', hash.digest('hex').slice(0, 32))
  const program = join(home, PROGRAM)
  if (existsSync(program)) return { ok: true, program }

  const { blood, env } = await ensureEngine({ version })
  const work = await tempFolder('build', 'm-')
  try {
    for (const file of files) if (!file.startsWith('kit')) await copyFile(join(kitRoot, file), join(work, file))
    await copyFile(lock, join(work, 'package.lock'))
    await cp(join(kitRoot, 'kit'), join(work, 'kit'), { recursive: true })
    await writeFile(join(work, 'map.blood'), source)
    const args = ['--no-color', 'build', '--release', '-o', join(work, PROGRAM)]
    let built = await run(blood, args, { cwd: work, env, signal })
    // First build ever: the checker library has to be fetched once. The lock file pins its content.
    if (built.code !== 0 && !built.interrupted && /offline|fetch|not cached/i.test(built.out)) built = await run(blood, args, { cwd: work, env: engineEnv(false), signal })
    if (built.code !== 0 && built.interrupted) return { ok: false, interrupted: true, error: 'compiling was stopped before it was done; this says nothing about the map' }
    if (built.code !== 0 || !existsSync(join(work, PROGRAM))) return { ok: false, error: tidy(built.out) }
    await mkdir(home, { recursive: true })
    // Another process may have put the same program there and be running it, which Windows does not let us replace.
    try { moveOver(join(work, PROGRAM), program) } catch (error) { if (!existsSync(program)) throw error }
    return { ok: true, program }
  } finally {
    await rm(work, { recursive: true, force: true })
  }
}

/** Compiler output without the lines that only concern the machinery. */
const tidy = (text: string) => text.split('\n').filter((l) => l.trim() !== '').slice(0, 60).join('\n')
