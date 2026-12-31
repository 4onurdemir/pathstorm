/** The seam between the commands and the engine and binding modules. Tests put a fake engine here. */
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Drawn, RunOnDisk, Walk } from '../engine/index.ts'
import type { ReadMap } from '../bind/transitions.ts'
import type { MapDoc, Result, RunEvent } from '../contract.ts'

/** One reading of a map; `json` and `source` are the texts the hash was made of. */
export type LoadedMap = { dir: string; json: string; doc: MapDoc; hash: string; source: string; problems: string[] }
export type ExploreCall = { runDir: string | null; runId: string; after?: string[]; maxStates?: number; tables?: boolean; notTried?: string[]; sample?: number; signal?: AbortSignal; onEvent?: (e: RunEvent) => void }
export type SelfCheck = { name: string; got: string; ok: boolean }

export type EnginePart = {
  checkMap(dir: string): Promise<{ ok: boolean; mapHash: string; problems: string[]; notes: string[]; /** Names and values without words in map.json. */ wordless?: string[]; /** Repairs that no fault cuts. Advice only. */ uncut?: { uncut: string[]; unmarked: string[] } }>
  exploreMap(dir: string, opts: ExploreCall): Promise<Result>
  exportTransitions(dir: string, opts?: { fixes?: string[]; off?: string[] }): Promise<string | readonly string[]>
  /** The same for reading, not for replaying: many times smaller. */
  exportMap(dir: string, opts?: { fixes?: string[]; off?: string[] }): Promise<ReadMap>
  /** Walks written ways on the map, without exploring it. */
  walkWays(dir: string, ways: { key: string; steps: string[] }[], fixes?: string[]): Promise<Walk[]>
  /** The sample of an exploration once more, with these ways among its dots. */
  drawWays(dir: string, ways: Walk[], o: { fixes?: string[]; states: number; signal?: AbortSignal }): Promise<Drawn | null>
  readRun(dir: string): Promise<RunOnDisk>
  newRunId(): string
  selftest(): Promise<{ ok: boolean; checks: SelfCheck[] }>
  /** The installed engine, or null. Never downloads. */
  findEngine(): Promise<{ blood: string; env: NodeJS.ProcessEnv } | null>
  ensureEngine(opts?: { log?: (line: string) => void }): Promise<{ blood: string; env: NodeJS.ProcessEnv }>
}
export type BindPart = typeof import('../bind/index.ts')
export type Tools = { engine(): Promise<EnginePart>; bind(): Promise<BindPart> }

export const realTools: Tools = {
  engine: async () => {
    const [e, s] = await Promise.all([import('../engine/index.ts'), import('./twins.ts')])
    // The approval is checked here, against the map the user agreed to; the engine only knows one hash.
    return { ...e, selftest: s.selftest, exploreMap: (dir, opts) => e.exploreMap(dir, { ...opts, withoutApproval: true }) }
  },
  bind: () => import('../bind/index.ts'),
}

/** The package folder; `src/cli` and `dist/cli` sit at the same depth. */
export const packageRoot = fileURLToPath(new URL('../../', import.meta.url))
/** A guide of the skill, as a path that can be opened from anywhere: the reader works in another project. */
export const guideTo = (name: 'authoring' | 'binding') => join(packageRoot, 'skills/pathstorm/docs', `${name}.md`)
export const holdsGuide = join(packageRoot, 'skills/pathstorm/orders.md')
