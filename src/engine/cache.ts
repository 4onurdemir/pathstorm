import { homedir } from 'node:os'
import { join } from 'node:path'
import { names } from '../names.ts'

/** The tool's own folder for engines, compiled maps and the engine's caches. */
export function cacheRoot(): string {
  return process.env.PATHSTORM_CACHE || join(process.env.XDG_CACHE_HOME || join(homedir(), '.cache'), names.bin)
}
