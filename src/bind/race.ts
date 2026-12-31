/**
 * Paused race: two separate processes, one held at a named point while the other goes on.
 * Whether somebody waits, is stuck in a deadlock or hangs is asked from the database, not guessed
 * from the clock.
 */
import { Bench, type Lane } from './bench.ts'
import type { StepAnswer } from './driverProcess.ts'
import { deadlocksSoFar, lockEdges, whatDoes } from './mysqlLocks.ts'
import type { Point } from './mysqlProxy.ts'
import { ruleHolds, type RuleCheck } from './rule.ts'
import { CannotCompare, messageOf, sleep, type DriverCommand, type State } from './types.ts'

export type RaceSpec = {
  /** Steps run one by one before the race. */
  setup?: string[]
  /** The step that is held, and the step that goes on meanwhile. */
  a: string
  b: string
  /** Where `a` is held. The first of these points it reaches counts. */
  holdA: Point
  /** Where `b` is held while `a` goes on again; needed to build a deadlock on purpose. */
  holdB?: Point
  rule: RuleCheck
  /** Default 10000. How long nothing may happen before the database is asked for the reason. */
  patienceMs?: number
}

export type Ending =
  | 'overlapped'              // b finished while a was held
  | 'waited-for-lock'         // b waited for a lock of a, and finished after a went on
  | 'waited-outside-database' // b waited for something else (file lock, cache lock) until a went on
  | 'deadlock'                // the database refused somebody, or a circle of waiting never ends
  | 'hang'                    // no answer, and the database knows no lock that explains it

export type RaceResult = {
  outcome: 'red' | 'green' | 'invalid'
  reason?: string
  ending?: Ending
  evidence?: string
  heldAt?: string
  start?: State
  end?: State
  a?: StepAnswer
  b?: StepAnswer
}

/** Long enough for ordinary requests; only decides when to stop looking on, never the verdict. */
export const OUTSIDE_WAIT_MS = 1500

export type Running = { answer: StepAnswer | null; error: Error | null; done: Promise<void> }

export function start(lane: Lane, step: string): Running {
  const run: Running = { answer: null, error: null, done: Promise.resolve() }
  run.done = lane.driver.step(step, null).then((a) => { run.answer = a }, (e) => { run.error = e as Error })
  return run
}

/** Everything both race kinds need: two fresh processes, a reset and the steps before the race. */
async function prepare(bench: Bench, driver: DriverCommand, spec: RaceSpec): Promise<{ a: Lane; b: Lane; start: State }> {
  const [a, b] = await Promise.all([bench.lane(driver), bench.lane(driver)])
  for (const step of [spec.a, spec.b, ...(spec.setup ?? [])]) if (!a.steps.includes(step)) throw new CannotCompare(`the driver has no call for "${step}"`)
  await a.reset()
  for (const step of spec.setup ?? []) {
    const answer = await a.driver.step(step)
    if ('error' in answer) throw new CannotCompare(`setup step "${step}" failed: ${answer.error}`)
    if (!answer.accepted) throw new CannotCompare(`setup step "${step}" was refused`)
  }
  return { a, b, start: await look(bench, driver) }
}

/** A new process looks, so it sees only what was committed. */
async function look(bench: Bench, driver: DriverCommand): Promise<State> {
  const lane = await bench.lane(driver)
  try { return await lane.driver.observe() } finally { await lane.close() }
}

function judge(result: RaceResult, spec: RaceSpec, a: StepAnswer, b: StepAnswer): RaceResult {
  Object.assign(result, { a, b })
  const answers = { 'accepted.a': 'accepted' in a && a.accepted, 'accepted.b': 'accepted' in b && b.accepted }
  const error = 'error' in a ? `"${spec.a}" failed: ${a.error}` : 'error' in b ? `"${spec.b}" failed: ${b.error}` : null
  const holds = ruleHolds(spec.rule, { ...result.end!, ...answers })
  if (error) return { ...result, outcome: 'invalid', reason: error }
  if (result.ending === 'deadlock') return { ...result, outcome: 'invalid', reason: 'the database ended a deadlock by refusing one request' }
  return { ...result, outcome: holds ? 'green' : 'red' }
}

export async function race(bench: Bench, driver: DriverCommand, spec: RaceSpec): Promise<RaceResult> {
  const result: RaceResult = { outcome: 'invalid' }
  const lanes: Lane[] = []
  try {
    const admin = bench.admin
    if (!admin) throw new CannotCompare('a race needs a real database')
    const ready = await prepare(bench, driver, spec)
    const { a, b } = ready
    lanes.push(a, b)
    result.start = ready.start
    if (!ruleHolds(spec.rule, { ...ready.start, 'accepted.a': false, 'accepted.b': false })) throw new CannotCompare('the rule is already broken before the race')
    const patience = spec.patienceMs ?? 10_000
    const deadlocks = await deadlocksSoFar(admin)
    await lockEdges(admin) // fails now, not in the middle, when the lock tables cannot be read

    const holdA = a.hold(spec.holdA)
    const runA = start(a, spec.a)
    const first = await Promise.race([holdA.reached, runA.done.then(() => null), sleep(patience).then(() => undefined)])
    if (typeof first !== 'string') {
      if (runA.error) throw runA.error
      if (runA.answer && 'error' in runA.answer) throw new CannotCompare(`"${spec.a}" failed before the point: ${runA.answer.error}`)
      throw new CannotCompare(first === null ? `"${spec.a}" finished without reaching the point ${JSON.stringify(spec.holdA)}`
        : `"${spec.a}" did not reach the point in ${patience} ms; the database says: ${(await whatDoes(admin, a.proxy!.connections)).what}`)
    }
    result.heldAt = first

    const holdB = spec.holdB ? b.hold(spec.holdB) : null
    const runB = start(b, spec.b)
    let bHeld = false
    void holdB?.reached.then(() => { bHeld = true })

    let ending: Ending = 'overlapped'
    for (const from = Date.now(); !runB.answer && !runB.error && !bHeld;) {
      const doing = await whatDoes(admin, b.proxy!.connections)
      if (doing.kind === 'waits-for-lock' && doing.holders.some((id) => a.proxy!.connections.includes(id))) {
        ending = 'waited-for-lock'
        result.evidence = doing.what
        break
      }
      if (doing.kind === 'idle' && Date.now() - from > OUTSIDE_WAIT_MS) { ending = 'waited-outside-database'; result.evidence = doing.what; break }
      if (Date.now() - from > patience) { result.evidence = `${doing.kind}: ${doing.what}`; break }
      await sleep(15)
    }

    holdA.release()
    if (holdB) {
      // Let a run until it waits for b or is done, then let b go on.
      for (const from = Date.now(); !runA.answer && !runA.error && Date.now() - from < patience;) {
        if ((await whatDoes(admin, a.proxy!.connections)).kind === 'waits-for-lock') break
        await sleep(15)
      }
      holdB.release()
    }

    const both = Promise.all([runA.done, runB.done]).then(() => true)
    const until = Date.now() + patience
    let finished = false
    while (!finished && Date.now() < until) {
      finished = await Promise.race([both, sleep(100).then(() => false)])
      if (finished) break
      const doing = await whatDoes(admin, [...a.proxy!.connections, ...b.proxy!.connections])
      if (doing.kind === 'lock-cycle') {
        return { ...result, ending: 'deadlock', evidence: doing.what, reason: 'both requests wait for each other and the database does not end it' }
      }
    }
    if (!finished) {
      const who = runA.answer || runA.error ? b : a
      const doing = await whatDoes(admin, who.proxy!.connections)
      const step = who === a ? spec.a : spec.b
      if (doing.kind === 'waits-for-lock') return { ...result, evidence: doing.what, ending: 'waited-for-lock', reason: `"${step}" still waits for a lock (${doing.what}) held by connection ${doing.holders.join(', ')}` }
      if (doing.kind === 'runs-query') return { ...result, evidence: doing.what, reason: `"${step}" still runs a query, not a lock wait: ${doing.what}` }
      return { ...result, ending: 'hang', evidence: doing.what, reason: `"${step}" hangs in the code: ${doing.what}` }
    }
    if (runA.error ?? runB.error) throw runA.error ?? runB.error
    if (await deadlocksSoFar(admin) > deadlocks) { ending = 'deadlock'; result.evidence = 'the database counted a deadlock' }
    result.ending = ending
    result.end = await look(bench, driver)
    return judge(result, spec, runA.answer!, runB.answer!)
  } catch (e) {
    return { ...result, outcome: 'invalid', reason: messageOf(e) }
  } finally {
    for (const lane of lanes) { await lane.driver.kill(); await lane.close() }
  }
}

/** The same two requests, one after the other, each still in its own process. */
export async function oneAtATime(bench: Bench, driver: DriverCommand, spec: RaceSpec, order: 'ab' | 'ba' = 'ab'): Promise<RaceResult> {
  const result: RaceResult = { outcome: 'invalid' }
  const lanes: Lane[] = []
  try {
    const ready = await prepare(bench, driver, spec)
    lanes.push(ready.a, ready.b)
    result.start = ready.start
    const answers: Record<string, StepAnswer> = {}
    for (const who of order) answers[who] = await ready[who as 'a' | 'b'].driver.step(who === 'a' ? spec.a : spec.b)
    result.end = await look(bench, driver)
    return judge(result, spec, answers.a!, answers.b!)
  } catch (e) {
    return { ...result, outcome: 'invalid', reason: messageOf(e) }
  } finally {
    for (const lane of lanes) await lane.close()
  }
}

/** Holds `a` before each of its statements in turn: does the fix only move the window? */
export async function everyStatement(bench: Bench, driver: DriverCommand, spec: RaceSpec, limit = 40): Promise<{ at: string; result: RaceResult }[]> {
  const out: { at: string; result: RaceResult }[] = []
  for (let n = 1; n <= limit; n++) {
    const result = await race(bench, driver, { ...spec, holdA: { statement: n }, holdB: undefined })
    if (!result.heldAt && /finished without reaching/.test(result.reason ?? '')) break
    out.push({ at: `${n}: ${result.heldAt ?? '?'}`, result })
  }
  return out
}

