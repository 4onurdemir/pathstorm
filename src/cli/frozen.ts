/**
 * A command works on one reading of the map. Files change while a command runs (another agent, an
 * editor), so the engine is given a private copy of exactly what was read, checked and announced.
 */
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import type { MapDoc } from '../contract.ts'
import { hashOf, problemsOf } from '../engine/mapFile.ts'
import { EXIT, Stop } from './project.ts'
import type { LoadedMap } from './tools.ts'

export function readMap(dir: string): LoadedMap {
  const both = () => [readFileSync(join(dir, 'map.json'), 'utf8'), readFileSync(join(dir, 'map.blood'), 'utf8')] as const
  let [json, source] = both()
  // Two files cannot be read at once: read until two readings agree, so a half-saved pair is not taken for a map.
  for (let i = 0; ; i++) {
    const again = both()
    if (again[0] === json && again[1] === source) break
    if (i === 20) throw new Stop(`the map in ${dir} keeps changing; try again when nobody is writing it`, EXIT.undecided)
    ;[json, source] = again
  }
  let doc: MapDoc
  try { doc = JSON.parse(json) as MapDoc } catch (e) { throw new Stop(`map.json is not valid JSON: ${(e as Error).message}`, EXIT.broken) }
  return { dir, json, source, doc, hash: hashOf(json, source), problems: problemsOf(doc) }
}

export async function withFrozen<T>(map: LoadedMap, work: (dir: string) => Promise<T>): Promise<T> {
  const parent = mkdtempSync(join(tmpdir(), 'map-frozen-')), dir = join(parent, basename(map.dir))
  // The engine notes beside a map which version last compiled it; the note travels with the copy.
  const stamp = 'engine.json'
  try {
    mkdirSync(dir)
    writeFileSync(join(dir, 'map.json'), map.json)
    writeFileSync(join(dir, 'map.blood'), map.source)
    if (existsSync(join(map.dir, stamp))) copyFileSync(join(map.dir, stamp), join(dir, stamp))
    const out = await work(dir)
    if (existsSync(join(dir, stamp)) && existsSync(map.dir)) copyFileSync(join(dir, stamp), join(map.dir, stamp))
    return out
  } finally { rmSync(parent, { recursive: true, force: true }) }
}
