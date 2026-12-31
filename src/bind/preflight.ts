/** Slips in the settings that only the driver can show, found in one short start instead of after minutes of walking. */
import { Bench } from './bench.ts'
import { neededCalls, type SteppedOptions } from './stepped.ts'
import { parseTransitions } from './transitions.ts'
import { canonical, type DbTarget, type DriverCommand } from './types.ts'

export type PreflightInput = {
  driver: DriverCommand; transitions: string | readonly string[]; db: DbTarget; allowDatabase?: string
  stepped: Pick<SteppedOptions, 'requests' | 'byHand' | 'nothingToDo' | 'skip' | 'notObserved'>
}

/**
 * Names what would end the stepped replay before its first step. Everything else, also a driver that does
 * not start, is left to the comparison itself: it reports that as it always did.
 */
export async function driverProblems({ driver, transitions, db, allowDatabase, stepped }: PreflightInput): Promise<string[]> {
  let bench: Bench | null = null
  try {
    const { head } = parseTransitions(transitions), wrong: string[] = []
    bench = await Bench.open(db, allowDatabase)
    const lane = await bench.lane(driver)
    const missing = neededCalls(head.steps, stepped).filter((c) => !lane.steps.includes(c))
    if (missing.length) wrong.push(`the driver has no call for: ${missing.join(', ')}`)
    await lane.reset()
    const hidden = new Set([...head.hidden ?? [], ...stepped.notObserved ?? []])
    const got = Object.keys(await lane.driver.observe()).sort(), want = Object.keys(head.start).filter((k) => !hidden.has(k)).sort()
    if (canonical(got) !== canonical(want)) wrong.push(`observe returned [${got.join(', ')}], the map holds [${want.join(', ')}] without the names in "notObserved"`)
    return wrong
  } catch { return [] } finally { await bench?.close() }
}
