/** Sequential replay: every whole call in every state the map reaches, refused ones too. */
import { Bench, type Lane } from './bench.ts'
import { parseTransitions, wholeCalls, type Call, type CallSpec, type Expected, type TransitionMap } from './transitions.ts'
import { canonical, CannotCompare, messageOf, type DbTarget, type DriverCommand, type State } from './types.ts'
import { WriteLog, type KnownWrites, type WriteReport } from './writeLog.ts'

export type ReplayOptions = {
  driver: DriverCommand
  /** Text of the exported transitions file. */
  transitions: string | readonly string[]
  /** Requests that are several steps of the map: {"buy": ["check", "write"]}. */
  calls?: Record<string, CallSpec>
  /** Steps of the map that are not driven: crashes, people, other systems. */
  skip?: string[]
  /** Names in the state that nobody can read from the real system, such as where a request stands. */
  notObserved?: string[]
  db?: DbTarget
  allowDatabase?: string
  /** Turns the write log on. */
  writes?: KnownWrites
  maxMs?: number
}

export type PathItem = { step: string; accepted: boolean }
export type Difference = {
  path: PathItem[]
  step: string
  expected: { accepted: boolean; state: State }[]
  actual: { accepted: boolean; state: State }
  /** Names whose value the map does not allow here. */
  differs: string[]
  /** True when the shortest path does not show it: earlier calls left something the map does not hold. */
  needsHistory: boolean
}

export type ReplayResult = {
  outcome: 'match' | 'difference' | 'incomplete' | 'invalid'
  reason?: string
  binding: { state: 'UNBOUND' | 'BOUND_SEQUENTIAL'; checked: number; total: number }
  callsTried: number
  difference?: Difference
  /** After a match, a deliberately wrong record must be noticed. */
  tamperCheck?: 'caught' | 'missed' | 'not possible'
  writeLog?: WriteReport
  notes: string[]
}

type Actual = { accepted: boolean; state: State }

const visible = (state: State, hidden: Set<string>) => Object.fromEntries(Object.entries(state).filter(([k]) => !hidden.has(k)))

class Replay {
  private map: TransitionMap
  private hidden: Set<string>
  private calls: Map<string, Call>
  private actor: Lane
  private observer: Lane
  private log: WriteLog | null
  private history: PathItem[] = []

  constructor(map: TransitionMap, calls: Call[], actor: Lane, observer: Lane, log: WriteLog | null) {
    this.map = map; this.actor = actor; this.observer = observer; this.log = log
    this.calls = new Map(calls.map((c) => [c.name, c]))
    this.hidden = new Set(map.head.hidden ?? [])
  }

  private show(state: State) { return canonical(visible(state, this.hidden)) }

  private async observe(): Promise<State> {
    const state = await this.observer.driver.observe()
    const want = Object.keys(visible(this.map.head.start, this.hidden)).sort(), got = Object.keys(state).sort()
    if (canonical(want) !== canonical(got)) throw new CannotCompare(`observe returned [${got.join(', ')}], the map holds [${want.join(', ')}]`)
    return state
  }

  async restart(): Promise<void> {
    await this.actor.reset()
    this.history = []
    const state = await this.observe()
    if (canonical(state) !== this.show(this.map.head.start)) {
      throw new CannotCompare(`after reset the code is at ${JSON.stringify(state)}, the map starts at ${JSON.stringify(visible(this.map.head.start, this.hidden))}`)
    }
    await this.log?.skip(this.actor.proxy!)
  }

  async call(step: string): Promise<Actual> {
    const answer = await this.actor.driver.step(step)
    const path = [...this.history.filter((h) => h.accepted).map((h) => h.step), step]
    if ('error' in answer) throw new CannotCompare(`"${step}" failed after [${this.history.map((h) => h.step).join(', ')}]: ${answer.error}`)
    const state = await this.observe()
    this.history.push({ step, accepted: answer.accepted })
    await this.log?.after(step, this.calls.get(step)!.steps, path, this.actor.proxy!)
    return { accepted: answer.accepted, state }
  }

  /** The results the map allows that agree with what the code did. */
  agree(expected: Expected[], actual: Actual): Expected[] {
    return expected.filter((e) => e.accepted === actual.accepted && this.show(this.map.states.get(e.to)!) === canonical(actual.state))
  }

  describe(step: string, expected: Expected[], actual: Actual, path: PathItem[], needsHistory: boolean): Difference {
    const states = expected.map((e) => ({ accepted: e.accepted, state: visible(this.map.states.get(e.to)!, this.hidden) }))
    const differs = Object.keys(actual.state).filter((k) => states.every((s) => canonical(s.state[k]) !== canonical(actual.state[k])))
    if (states.every((s) => s.accepted !== actual.accepted)) differs.unshift('accepted')
    return { path, step, expected: states, actual, differs, needsHistory }
  }

  /** Shortest way from a state to one that satisfies `goal`, as steps. */
  route(from: string, goal: (key: string) => boolean): { steps: { step: string; to: string }[]; to: string } | null {
    const back = new Map<string, { from: string; step: string } | null>([[from, null]])
    for (const key of back.keys()) {
      if (goal(key)) {
        const steps: { step: string; to: string }[] = []
        for (let at = key, b = back.get(at); b; at = b.from, b = back.get(at)) steps.unshift({ step: b.step, to: at })
        return { steps, to: key }
      }
      for (const [step, results] of this.map.next.get(key)!) for (const r of results) if (!back.has(r.to)) back.set(r.to, { from: key, step })
    }
    return null
  }

  get past() { return this.history }

  /** Same step after the shortest path only. Null when the code behaves there. */
  async again(state: string, step: string): Promise<Difference | null> {
    const route = this.route(this.map.start, (k) => k === state)!
    await this.restart()
    for (const r of route.steps) {
      const actual = await this.call(r.step)
      if (canonical(actual.state) !== this.show(this.map.states.get(r.to)!)) return null
    }
    const path = [...this.history], expected = this.map.next.get(state)!.get(step)!
    const actual = await this.call(step)
    return this.agree(expected, actual).length ? null : this.describe(step, expected, actual, path, false)
  }

  /** Lies about one step and checks that the comparison notices. */
  async tamper(): Promise<'caught' | 'missed' | 'not possible'> {
    for (const [step, results] of this.map.next.get(this.map.start)!) {
      const [only] = results
      if (results.length !== 1 || !only!.accepted || this.show(this.map.states.get(only!.to)!) === this.show(this.map.head.start)) continue
      await this.restart()
      const actual = await this.call(step)
      const lies: Expected[] = [{ accepted: true, to: this.map.start }, { accepted: false, to: only!.to }]
      return this.agree(results, actual).length === 1 && this.agree(lies, actual).length === 0 ? 'caught' : 'missed'
    }
    return 'not possible'
  }
}

export async function replay(options: ReplayOptions): Promise<ReplayResult> {
  const result: ReplayResult = { outcome: 'invalid', binding: { state: 'UNBOUND', checked: 0, total: 0 }, callsTried: 0, notes: [] }
  let bench: Bench | null = null, log: WriteLog | null = null
  try {
    const full = parseTransitions(options.transitions)
    result.binding.total = full.transitions
    for (const key of options.notObserved ?? []) if (!(key in full.head.start)) throw new CannotCompare(`notObserved names "${key}", which is not in the state`)
    full.head.hidden = [...new Set([...full.head.hidden ?? [], ...options.notObserved ?? []])]
    if (full.head.hidden.length >= Object.keys(full.head.start).length) throw new CannotCompare('nothing is left to compare')
    const { map, calls, shows, leftOut } = wholeCalls(full, options.calls, options.skip)
    if (full.head.hidden.length) result.notes.push(`not compared: ${full.head.hidden.join(', ')}`)
    if (options.skip?.length) result.notes.push(`not driven: ${options.skip.join(', ')}`)
    for (const [call, n] of leftOut) result.notes.push(`"${call}" was not made in ${n} state(s), because its "when" does not hold there`)
    if (options.writes && !options.db) throw new CannotCompare('the write log needs a database')
    bench = await Bench.open(options.db, options.allowDatabase)
    const actor = await bench.lane(options.driver)
    // With a database, another process looks at the result, so a forgotten commit is not missed.
    const observer = options.db ? await bench.lane(options.driver) : actor
    const missing = calls.filter((c) => !actor.steps.includes(c.name)).map((c) => c.name)
    if (missing.length) throw new CannotCompare(`the driver has no call for: ${missing.join(', ')}`)
    if (options.writes) {
      for (const s of Object.keys(options.writes)) if (!full.head.steps.includes(s)) throw new CannotCompare(`writes name an unknown step "${s}"`)
      log = new WriteLog(bench.admin!, options.writes)
      await log.start(bench.temporaryServer)
    }
    const run = new Replay(map, calls, actor, observer, log)
    const pending = new Map([...map.next].map(([key, steps]) => [key, new Map([...steps].map(([s, r]) => [s, { left: r.length > 1 ? 5 : 1, unseen: new Set(r.map((e) => e.to)) }]))]))
    const shown = new Set<string>()
    const trips = new Map<string, number>()
    const until = Date.now() + (options.maxMs ?? 600_000)
    const open = (key: string) => pending.get(key)!.size > 0 && (trips.get(key) ?? 0) < 10

    /** Runs one step, returns the new state or null when the walk must start over. */
    const go = async (at: string, step: string): Promise<string | null> => {
      const expected = map.next.get(at)!.get(step)!
      const before = [...run.past]
      const actual = await run.call(step)
      result.callsTried++
      const fits = run.agree(expected, actual)
      if (fits.length === 0) {
        const first = run.describe(step, expected, actual, before, true)
        const short = await run.again(at, step).catch(() => null)
        result.difference = short ?? first
        return null
      }
      for (const t of shows.get(`${at}\n${step}`)!) shown.add(t)
      const todo = pending.get(at)!.get(step)
      if (todo) {
        todo.left--
        for (const f of fits) todo.unseen.delete(f.to)
        if (todo.left === 0 || todo.unseen.size === 0) pending.get(at)!.delete(step)
      }
      return fits.length === 1 ? fits[0]!.to : null
    }

    await run.restart()
    let at: string | null = map.start
    while (!result.difference) {
      if (Date.now() > until) { result.outcome = 'incomplete'; result.reason = 'time limit reached'; break }
      if (at === null) { await run.restart(); at = map.start }
      const todo = [...pending.get(at)!.keys()]
      if (todo.length) {
        // Refused steps first: they must leave the state alone, so the walk can go on from here.
        const step: string = todo.find((s) => !map.next.get(at!)!.get(s)![0]!.accepted) ?? todo[0]!
        at = await go(at, step)
        continue
      }
      let route = run.route(at, open)
      if (!route) {
        route = run.route(map.start, open)
        if (!route) break
        await run.restart()
        at = map.start
      }
      trips.set(route.to, (trips.get(route.to) ?? 0) + 1)
      for (const hop of route.steps) {
        at = await go(at!, hop.step)
        if (at !== hop.to) break
      }
    }

    result.binding.checked = shown.size
    if (log) result.writeLog = log.report(calls)
    if (result.difference) { result.outcome = 'difference'; return result }
    if (result.outcome === 'incomplete') return result
    const untried = [...pending.values()].reduce((n, steps) => n + [...steps].filter(([, t]) => t.left > 0).length, 0)
    const unseen = [...pending.values()].reduce((n, steps) => n + [...steps].filter(([, t]) => t.left === 0).length, 0)
    if (unseen) result.notes.push(`${unseen} step(s) with several allowed results did not show all of them`)
    if (shown.size < full.transitions) result.notes.push(`${full.transitions - shown.size} transition(s) of the map did not occur with one request at a time`)
    if (full.atBound) result.notes.push(`${full.atBound} step(s) lie past the edge of the map and were not tried`)
    if (untried) { result.outcome = 'incomplete'; result.reason = `${untried} step(s) could not be reached in the code`; return result }
    result.tamperCheck = await run.tamper()
    if (result.tamperCheck === 'missed') { result.reason = 'a deliberately wrong record was not noticed'; return result }
    result.outcome = 'match'
    result.binding.state = 'BOUND_SEQUENTIAL'
    return result
  } catch (e) {
    result.outcome = 'invalid'
    result.reason = messageOf(e)
    return result
  } finally {
    await log?.stop().catch(() => {})
    await bench?.close()
  }
}
