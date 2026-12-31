/** Reads a run folder. A run without its last line, or with a result for another map, is partial, whatever result.json says. */
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Result, RunEvent } from '../contract.ts'

export type RunOnDisk = {
  state: 'finished' | 'running' | 'partial'
  runId: string | null; mapHash: string | null
  result: Result | null
  progress: Extract<RunEvent, { t: 'progress' }> | null
  /** Rules seen broken in the code as it is; these stand even when the run was cut. */
  found: { ruleId: string; length: number }[]
  /** Rules seen broken only on the map with the planned fix. They say nothing about the code as it is. */
  foundWithFix: { ruleId: string; length: number }[]
}

async function readFiles(runDir: string) {
  const events: RunEvent[] = []
  if (existsSync(join(runDir, 'events.ndjson'))) {
    for (const line of (await readFile(join(runDir, 'events.ndjson'), 'utf8')).split('\n')) {
      try { if (line.trim()) events.push(JSON.parse(line)) } catch { /* a line cut in half by a crash */ }
    }
  }
  const started = events.find((e) => e.t === 'started'), last = events[events.length - 1]
  let result: Result | null = null
  try { result = JSON.parse(await readFile(join(runDir, 'result.json'), 'utf8')) } catch { /* none */ }
  const whole = started !== undefined && last?.t === 'finished' && last.mapHash === started.mapHash && result?.mapHash === started.mapHash
  return { events, started, result, whole }
}

export async function readRun(runDir: string): Promise<RunOnDisk> {
  let files = await readFiles(runDir), alive = false
  if (!files.whole) {
    alive = files.started?.pid !== undefined && isAlive(files.started.pid)
    // The run may have ended between the reading and this question. What a dead process left is final, so read again.
    if (!alive) files = await readFiles(runDir)
  }
  const { events, started, result, whole } = files
  const state = whole ? 'finished' : alive ? 'running' : 'partial'
  // From this line on the map holds the planned fix.
  const fixFrom = events.findIndex((e) => e.t === 'phase' && e.name === 'recheck')
  const asItIs = fixFrom < 0 ? events : events.slice(0, fixFrom), withFix = fixFrom < 0 ? [] : events.slice(fixFrom)
  const foundIn = (list: RunEvent[]) => list.filter((e) => e.t === 'found').map(({ ruleId, length }) => ({ ruleId, length }))
  return {
    state,
    runId: started?.runId ?? null, mapHash: started?.mapHash ?? null, result: whole ? result : null,
    // A cut run is reported as a run on the code as it is, so its numbers must come from there too.
    progress: (state === 'partial' ? asItIs : events).findLast((e) => e.t === 'progress') ?? null,
    found: foundIn(asItIs), foundWithFix: foundIn(withFix),
  }
}

function isAlive(pid: number): boolean {
  try { process.kill(pid, 0); return true } catch (error) { return (error as NodeJS.ErrnoException).code === 'EPERM' }
}
