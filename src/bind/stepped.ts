/**
 * Stepped replay: a request is one process, map steps are its parts. After each part the process is
 * held, so an interleaving of the map can be walked in the real code and compared after every step.
 */
import { Bench, type Lane } from './bench.ts'
import type { StepAnswer } from './driverProcess.ts'
import { whatDoes } from './mysqlLocks.ts'
import type { Point } from './mysqlProxy.ts'
import { OUTSIDE_WAIT_MS, start, type Running } from './race.ts'
import { meets, parseTransitions, type TransitionMap, type When } from './transitions.ts'
import { canonical, CannotCompare, messageOf, sleep, type DbTarget, type DriverCommand, type State } from './types.ts'

/** `until`: where the process is held once this part is done. The last part runs to the answer. */
export type Part = { step: string; until?: Point }
export type RequestSpec = {
  /** The driver's step that runs the whole request. Default: the name of the request. */
  call?: string
  parts: Part[]
  /** Map step that stands for this request's process dying while it is held. */
  dies?: string
  /** The request is only started in states with these values; see `CallSpec`. */
  when?: When
}

export type SteppedOptions = {
  driver: DriverCommand
  transitions: string | readonly string[]
  /** A step in no list is a request of its own with one part and the same name in the driver. */
  requests: Record<string, RequestSpec>
  /** Done by the driver by hand (time passes, a person edits a row); only tried where the map allows it. */
  byHand?: string[]
  /** Steps of the map with nothing to do in the code. Walked through, never counted as checked. */
  nothingToDo?: string[]
  skip?: string[]
  notObserved?: string[]
  /** The engine's shortest path for each possible bug, by rule id. Walked first. */
  bugPaths?: Record<string, string[]>
  db: DbTarget
  allowDatabase?: string
  /** Default 60000. */
  maxMs?: number
  patienceMs?: number
}

export type SteppedDifference = {
  /** Steps from the start, then the step that differs. */
  path: string[]
  step: string
  kind:
    | 'result'         // both did it, with another result
    | 'code-does-it'   // the map refuses, the code goes through
    | 'code-refuses'   // the map allows, the code answers no
    | 'code-waits'     // the map allows, the database makes the request wait
    | 'code-not-there' // the map allows, no request stands at this part any more
  expected: State[]
  actual: State | null
  differs: string[]
  detail?: string
  /** Transitions with the same step, kind and names. */
  times: number
}

export type BugWalk = { rule: string; steps: string[]; walked: number; reached: boolean; reason?: string; end?: State }

export type SteppedResult = {
  outcome: 'match' | 'difference' | 'invalid'
  reason?: string
  binding: { state: 'UNBOUND' | 'BOUND_SEQUENTIAL' | 'BOUND_RACE'; checked: number; total: number }
  /** What `checked` is made of. `waited`: refusals where the database confirmed a lock wait. */
  checkedBy: { accepted: number; refused: number; waited: number; crashes: number; whileAnotherWasHeld: number }
  /** Every other transition, by reason. */
  notDriven: { reason: string; transitions: number }[]
  /** Steps, and ordered pairs of neighbouring steps from different requests, that the map allows and the settings can drive. */
  steps: { covered: number; total: number; missing: string[] }
  pairs: { covered: number; total: number; missing: string[] }
  bugPaths: BugWalk[]
  differences: SteppedDifference[]
  tamperCheck?: 'caught' | 'missed' | 'not possible'
  notes: string[]
}

type Edge = { accepted: boolean; to: number[]; bound: boolean }
export type Role =
  | { kind: 'part'; request: string; index: number }
  | { kind: 'dies'; request: string }
  | { kind: 'hand' } | { kind: 'nothing' } | { kind: 'skip' }
type News = { event: 'held' | 'ended' | null; at?: string; any: Promise<void>; next: { release: () => void } | null }
type Standing = { lane: Lane; done: number; run: Running | null; release: (() => void) | null; spoiled: boolean; news?: News }
/** `at`: the statement or marker where the process stands now. */
export type Moved = { how: 'held' | 'ended' | 'waits'; answer?: StepAnswer; what?: string; at?: string }

const NOT_THERE = 'no request stands at this part (seen, nothing to drive)'
const PENDING = '', CHECKED = 'checked', AT_BOUND = 'bound'

export type StageOptions = Pick<SteppedOptions, 'driver' | 'patienceMs'>
type Settings = Pick<SteppedOptions, 'requests' | 'byHand' | 'nothingToDo' | 'skip'>

/** What a step of the map is in the real code. A step in no list is a request of its own. */
export function roleOf(step: string, o: Settings): Role {
  if (o.skip?.includes(step)) return { kind: 'skip' }
  if (o.byHand?.includes(step)) return { kind: 'hand' }
  if (o.nothingToDo?.includes(step)) return { kind: 'nothing' }
  for (const [request, spec] of Object.entries(o.requests)) {
    const index = spec.parts.findIndex((p) => p.step === step)
    if (index >= 0) return { kind: 'part', request, index }
    if (spec.dies === step) return { kind: 'dies', request }
  }
  return { kind: 'part', request: step, index: 0 }
}
export const specOf = (request: string, o: Settings): RequestSpec => o.requests[request] ?? { parts: [{ step: request }] }

/** Trouble with one transition only. The walk starts over and the transition stays unchecked. */
export class NotDrivable extends Error {}

export class Stage {
  private bench: Bench
  private options: StageOptions
  private standing = new Map<string, Standing>()
  private spare: Promise<Lane>[] = []
  private observer: Lane | null = null
  private hand: Lane | null = null
  constructor(bench: Bench, options: StageOptions) { this.bench = bench; this.options = options }

  private spawn(): Promise<Lane> { const lane = this.bench.lane(this.options.driver); lane.catch(() => {}); return lane }
  private take(): Promise<Lane> { this.spare.push(this.spawn()); return this.spare.shift()! }

  async open(): Promise<string[]> {
    this.spare = [this.spawn(), this.spawn()]
    this.observer = await this.take()
    this.hand = await this.take()
    return this.hand.steps
  }

  done(request: string) { return this.standing.get(request)?.done ?? 0 }

  observe(): Promise<State> { return this.observer!.driver.observe() }

  async byHand(step: string): Promise<void> {
    const answer = await this.hand!.driver.step(step)
    if ('error' in answer) throw new CannotCompare(`"${step}" by hand failed: ${answer.error}`)
    if (!answer.accepted) throw new CannotCompare(`"${step}" by hand answered no`)
  }

  /** Lets everybody finish, so that nothing of the last walk writes after the reset. */
  async restart(): Promise<void> {
    const open = [...this.standing.entries()].filter(([, s]) => s.run !== null)
    for (const [, s] of open) s.release?.()
    const rest = await Promise.race([Promise.all(open.map(([, s]) => s.run!.done)).then(() => true), sleep(1500).then(() => false)])
    for (const [name, s] of open) {
      if (!rest || s.run!.error || s.spoiled) await this.drop(name)
      else { s.done = 0; s.run = null; s.release = null; s.news = undefined }
    }
    await this.hand!.reset()
  }

  private async drop(request: string): Promise<void> {
    const s = this.standing.get(request)!
    this.standing.delete(request)
    await s.lane.driver.kill()
    await s.lane.close()
  }

  /** The process is killed where it is held; the database has let go of it when this returns. */
  async kill(request: string): Promise<void> { await this.drop(request) }

  async advance(request: string, spec: RequestSpec): Promise<Moved> {
    let s = this.standing.get(request)
    if (!s) { s = { lane: await this.take(), done: 0, run: null, release: null, spoiled: false }; this.standing.set(request, s) }
    const part = spec.parts[s.done]!
    const next = part.until ? s.lane.hold(part.until) : null
    if (s.done === 0) s.run = start(s.lane, spec.call ?? request)
    else s.release!()
    const run = s.run!
    s.release = next?.release ?? null
    const news: News = { event: null, any: Promise.resolve(), next }
    news.any = Promise.race([run.done.then(() => { news.event ??= 'ended' }), ...(next ? [next.reached.then((at) => { if (!news.event) { news.event = 'held'; news.at = at } })] : [])])
    s.news = news
    return this.settle(request)
  }

  /** Follows a request that was sent on until it is held, has ended or waits for another one. After "waits" it can be asked again. */
  async settle(request: string): Promise<Moved> {
    const s = this.standing.get(request)!, news = s.news!, run = s.run!, patience = this.options.patienceMs ?? 10_000
    const from = Date.now()
    for (let confirmed = 0; ;) {
      await Promise.race([news.any, sleep(15)])
      if (news.event) break
      const doing = await whatDoes(this.bench.admin!, s.lane.proxy!.connections)
      if (news.event) break
      if (doing.kind === 'lock-cycle') { s.spoiled = true; throw new NotDrivable('the requests wait for each other in a circle') }
      // Everybody else stands still, so a wait for one of them cannot end by itself.
      const others = [...this.standing.values()].filter((o) => o !== s).flatMap((o) => o.lane.proxy!.connections)
      confirmed = doing.kind === 'waits-for-lock' && doing.holders.some((id) => others.includes(id)) ? confirmed + 1 : 0
      if (confirmed === 2) return { how: 'waits', what: doing.what }
      const waited = Date.now() - from
      if (doing.kind === 'idle' && waited > OUTSIDE_WAIT_MS) { s.spoiled = true; throw new NotDrivable('the request stands still and the database knows no reason') }
      if (waited > patience) { s.spoiled = true; throw new NotDrivable(`no end after ${patience} ms: ${doing.kind}`) }
    }
    if (news.event === 'held') { s.done++; return { how: 'held', at: news.at } }
    news.next?.release()
    s.done = 0; s.run = null; s.release = null
    if (run.error) throw run.error
    const answer = run.answer!
    if ('error' in answer) {
      if (/deadlock found/i.test(answer.error)) throw new NotDrivable('the database ended a deadlock by refusing a request')
      throw new CannotCompare(`"${request}" failed: ${answer.error}`)
    }
    return { how: 'ended', answer }
  }
}

const AFTER_DIFFERENCE_MS = 10_000

class Walker {
  private stage: Stage
  private o: SteppedOptions
  private map: TransitionMap
  private keys: string[]
  private steps: string[]
  private edges: Edge[][]
  private shown: string[]
  private status: string[][]
  private tries = new Map<string, { left: number; seen: Set<number> }>()
  private blocked = new Set<string>()
  private roles: Role[]
  private pairsLeft = new Map<string, { from: number; x: number; to: number; y: number }>()
  private stepsSeen = new Set<number>()
  private allSteps = new Set<number>()
  private pairTotal = 0
  private until: number
  at = 0
  path: string[] = []
  private last: { step: number; request: string } | null = null
  result: SteppedResult

  constructor(stage: Stage, options: SteppedOptions, map: TransitionMap, result: SteppedResult) {
    this.stage = stage; this.o = options; this.map = map; this.result = result
    this.until = Date.now() + (options.maxMs ?? 60_000)
    this.steps = map.head.steps
    this.keys = [map.start, ...[...map.states.keys()].filter((k) => k !== map.start)]
    const index = new Map(this.keys.map((k, i) => [k, i]))
    this.edges = this.keys.map((k) => this.steps.map((step) => {
      const results = map.next.get(k)!.get(step)!
      return { accepted: results[0]!.accepted, to: results.map((r) => index.get(r.to)!), bound: results.some((r) => r.bound !== undefined) }
    }))
    const hidden = new Set(map.head.hidden)
    this.shown = this.keys.map((k) => canonical(Object.fromEntries(Object.entries(map.states.get(k)!).filter(([n]) => !hidden.has(n)))))
    this.roles = this.steps.map((step) => roleOf(step, options))
    this.status = this.edges.map((row, s) => row.map((e, i) => this.known(s, i, e)))
    this.plan()
  }

  private spec(request: string): RequestSpec { return specOf(request, this.o) }

  /** Reasons that need no run. */
  private known(state: number, step: number, e: Edge): string {
    const role = this.roles[step]!
    if (e.bound) return AT_BOUND
    if (role.kind === 'skip') return 'step is skipped by the settings'
    if (role.kind === 'nothing') return 'step has nothing to do in the code'
    if (role.kind === 'hand' && !e.accepted) return 'step is done by hand, so the code cannot refuse it'
    if (role.kind === 'part' && role.index === 0 && !meets(this.map.states.get(this.keys[state]!)!, this.spec(role.request).when ?? {})) return 'request is not started here ("when" in the settings)'
    return PENDING
  }

  private canWalk(state: number, step: number): boolean {
    const e = this.edges[state]![step]!, status = this.status[state]![step]!
    return e.accepted && !(this.blocked.size && this.blocked.has(`${state} ${step}`)) && (status === PENDING || status === CHECKED || this.roles[step]!.kind === 'nothing')
  }

  private requestOf(step: number): string | null { const r = this.roles[step]!; return r.kind === 'part' || r.kind === 'dies' ? r.request : null }

  /** The nearest place for every pair of neighbouring steps from different requests. */
  private plan() {
    const { distance } = this.search(0, () => false)
    for (const from of distance.keys()) {
      this.steps.forEach((_, x) => {
        if (!this.canWalk(from, x)) return
        if (this.roles[x]!.kind !== 'nothing') this.allSteps.add(x)
        const a = this.requestOf(x)
        if (a === null) return
        for (const to of this.edges[from]![x]!.to) this.steps.forEach((_, y) => {
          const b = this.requestOf(y)
          if (b === null || b === a || !this.canWalk(to, y)) return
          const id = `${x} ${y}`
          if (!this.pairsLeft.has(id)) this.pairsLeft.set(id, { from, x, to, y }) // `distance` is in order, so the first is nearest
        })
      })
    }
    this.pairTotal = this.pairsLeft.size
  }

  private search(from: number, goal: (state: number) => boolean) {
    const back = new Map<number, { from: number; step: number } | null>([[from, null]]), distance = new Map<number, number>([[from, 0]])
    let found: number | null = null
    for (const s of distance.keys()) {
      if (goal(s)) { found = s; break }
      for (let i = 0; i < this.steps.length; i++) if (this.canWalk(s, i)) for (const t of this.edges[s]![i]!.to) {
        if (!distance.has(t)) { distance.set(t, distance.get(s)! + 1); back.set(t, { from: s, step: i }) }
      }
    }
    const route: { step: number; to: number }[] = []
    if (found !== null) for (let t = found, b = back.get(t); b; t = b.from, b = back.get(t)) route.unshift({ step: b.step, to: t })
    return { distance, found, route }
  }

  async restart() {
    await this.stage.restart()
    this.at = 0; this.path = []; this.last = null
    const seen = await this.observe()
    if (canonical(seen) !== this.shown[0]) throw new CannotCompare(`after reset the code is at ${JSON.stringify(seen)}, the map starts at ${this.shown[0]}`)
  }

  private async observe(): Promise<State> {
    const state = await this.stage.observe(), want = Object.keys(JSON.parse(this.shown[0]!)), got = Object.keys(state).sort()
    if (canonical(want) !== canonical(got)) throw new CannotCompare(`observe returned [${got.join(', ')}], the map holds [${want.join(', ')}]`)
    return state
  }

  private differ(step: number, kind: SteppedDifference['kind'], actual: State | null, detail?: string) {
    const e = this.edges[this.at]![step]!, expected = e.to.map((t) => JSON.parse(this.shown[t]!) as State)
    const differs = actual ? Object.keys(actual).filter((k) => expected.every((x) => canonical(x[k]) !== canonical(actual[k]))) : []
    const same = this.result.differences.find((d) => d.step === this.steps[step] && d.kind === kind && canonical(d.differs) === canonical(differs))
    this.status[this.at]![step] = 'the code and the map differ here'
    this.blocked.add(`${this.at} ${step}`)
    if (!same) this.result.differences.push({ path: [...this.path], step: this.steps[step]!, kind, expected, actual, differs, ...(detail ? { detail } : {}), times: 1 })
    else {
      same.times++
      if (this.path.length < same.path.length) Object.assign(same, { path: [...this.path], expected, actual, detail })
    }
  }

  /** Marks what the present place of the requests rules out, and says whether the step can be tried now. */
  private triable(step: number): boolean {
    const role = this.roles[step]!, e = this.edges[this.at]![step]!
    if (this.status[this.at]![step] !== PENDING || this.blocked.has(`${this.at} ${step}`)) return false
    if (role.kind !== 'part' && role.kind !== 'dies') return true
    const done = this.stage.done(role.request)
    if (role.kind === 'dies') {
      if (done > 0 && e.accepted) return true
      if (done > 0) { this.status[this.at]![step] = 'the map assumes that this death does not happen'; return false }
    } else if (role.index === done) return true
    if (!e.accepted) this.status[this.at]![step] = NOT_THERE
    else if (role.kind === 'part' && role.index === 0) { this.status[this.at]![step] = 'needs a second copy of a request that is still under way'; this.blocked.add(`${this.at} ${step}`) }
    else this.differ(step, 'code-not-there', null, `"${role.request}" has ${done === 0 ? 'ended or was never started' : `done ${done} of its parts`}`)
    return false
  }

  /** Does one step in the code and compares. False: this walk is over. */
  async take(step: number): Promise<boolean> {
    const role = this.roles[step]!, e = this.edges[this.at]![step]!, name = this.steps[step]!
    if (role.kind === 'nothing') { this.at = e.to[0]!; this.path.push(name); this.last = null; return e.to.length === 1 }
    if (this.status[this.at]![step] !== CHECKED && !this.triable(step)) return false
    const overlap = [...new Set(this.roles.flatMap((r) => (r.kind === 'part' ? [r.request] : [])))].some((r) => r !== this.requestOf(step) && this.stage.done(r) > 0)
    let moved: Moved
    try {
      if (role.kind === 'hand') { await this.stage.byHand(name); moved = { how: 'held' } }
      else if (role.kind === 'dies') {
        if (this.stage.done(role.request) === 0) return false
        await this.stage.kill(role.request)
        moved = { how: 'held' }
      } else if (role.kind === 'part') {
        if (this.stage.done(role.request) !== role.index) return false
        moved = await this.stage.advance(role.request, this.spec(role.request))
      } else return false
    } catch (error) {
      if (!(error instanceof NotDrivable)) throw new CannotCompare(`after [${this.path.join(', ')}], step "${name}": ${messageOf(error)}`)
      this.status[this.at]![step] = error.message
      this.blocked.add(`${this.at} ${step}`)
      return false
    }
    const seen = await this.observe(), now = canonical(seen)
    const parts = role.kind === 'part' ? this.spec(role.request).parts : []
    // One part: the answer decides. More parts: a part with an `until` happened if the request got there.
    const refused = moved.how === 'ended' && (parts.length === 1 ? 'accepted' in moved.answer! && !moved.answer.accepted : role.kind === 'part' && parts[role.index]!.until !== undefined)
    const fits = e.to.filter((t) => this.shown[t] === now)

    if (moved.how === 'waits') {
      if (e.accepted) this.differ(step, 'code-waits', seen, moved.what)
      else if (fits.length === 0) this.differ(step, 'result', seen)
      else this.check(step, fits[0]!, 'waited', overlap)
      return false
    }
    if (!e.accepted) {
      if (!refused) { this.differ(step, 'code-does-it', seen); return false }
      if (fits.length === 0) { this.differ(step, 'result', seen); return false }
      this.check(step, fits[0]!, 'refused', overlap)
      return true
    }
    // A request of several parts may end early; the map can call that a step too. A single call may not.
    if (refused && parts.length === 1) { this.differ(step, 'code-refuses', seen); return false }
    if (fits.length === 0) { this.differ(step, 'result', seen); return false }
    this.check(step, fits[0]!, role.kind === 'dies' ? 'crashes' : 'accepted', overlap)
    this.stepsSeen.add(step)
    const request = this.requestOf(step)
    if (this.last && request) this.pairsLeft.delete(`${this.last.step} ${step}`)
    this.last = request ? { step, request } : null
    this.path.push(name)
    this.at = fits[0]!
    return fits.length === 1
  }

  private check(step: number, to: number, how: 'accepted' | 'refused' | 'waited' | 'crashes', overlap: boolean) {
    if (this.status[this.at]![step] === CHECKED) return
    // Several allowed results: stay pending for a few more tries, so the others get a chance.
    const id = `${this.at} ${step}`, tries = this.tries.get(id) ?? { left: 5, seen: new Set<number>() }
    this.tries.set(id, tries)
    tries.left--
    if (!tries.seen.has(to)) {
      tries.seen.add(to)
      this.result.binding.checked++
      if (how === 'crashes') this.result.checkedBy.accepted++
      this.result.checkedBy[how]++
      if (overlap) this.result.checkedBy.whileAnotherWasHeld++
    }
    if (tries.left === 0 || tries.seen.size === this.edges[this.at]![step]!.to.length) this.status[this.at]![step] = CHECKED
  }

  private get late() { return Date.now() > this.until }

  private async follow(route: { step: number; to: number }[]): Promise<boolean> {
    for (const hop of route) if (!await this.take(hop.step) || this.at !== hop.to) return false
    return true
  }

  async bugPath(rule: string, names: string[]): Promise<void> {
    await this.restart()
    const walk: BugWalk = { rule, steps: names, walked: 0, reached: false }
    this.result.bugPaths.push(walk)
    for (const name of names) {
      const step = this.steps.indexOf(name)
      if (step < 0) throw new CannotCompare(`bug path "${rule}" names the unknown step "${name}"`)
      const at = this.at, before = this.path.length, e = this.edges[at]![step]!
      if (!e.accepted) { walk.reason = `the map does not allow "${name}" here`; break }
      await this.take(step)
      if (this.path.length === before) {
        const d = this.result.differences.find((x) => x.step === name)
        walk.reason = `"${name}": ${this.status[at]![step] || 'could not be driven'}${d ? ` (${d.kind})` : ''}`
        break
      }
      walk.walked++
    }
    walk.reached = walk.walked === names.length
    walk.end = await this.observe()
  }

  async pairs(): Promise<void> {
    for (const [id, p] of [...this.pairsLeft]) {
      if (this.late) return
      if (!this.pairsLeft.has(id)) continue
      const { found, route } = this.search(0, (s) => s === p.from)
      if (found === null) continue
      await this.restart()
      if (await this.follow(route) && await this.take(p.x) && this.at === p.to) await this.take(p.y)
    }
  }

  hurry(ms: number): void { this.until = Math.min(this.until, Date.now() + ms) }

  async rest(): Promise<void> {
    await this.restart()
    let going = true
    const visits = new Map<number, number>()
    for (;;) {
      if (this.late) return
      if (!going) { await this.restart(); going = true }
      const open = this.steps.map((_, i) => i).filter((i) => this.triable(i))
      if (open.length) {
        const rank = (i: number) => {
          const role = this.roles[i]!
          if (this.edges[this.at]![i]!.accepted) return role.kind === 'dies' ? 2 : 1
          return role.kind === 'part' && role.index === 0 ? 0 : 3 // a held request that goes on by mistake ends the walk
        }
        going = await this.take(open.reduce((a, b) => (rank(b) < rank(a) ? b : a)))
        continue
      }
      const usable = (s: number) => (visits.get(s) ?? 0) < 5
      const wants = (accepted: boolean) => (s: number) => usable(s) && this.status[s]!.some((x, i) => x === PENDING && (!accepted || this.edges[s]![i]!.accepted) && !this.blocked.has(`${s} ${i}`))
      let route = null, fresh = false
      for (const accepted of [true, false]) {
        const near = this.search(this.at, wants(accepted))
        if (near.found !== null && near.route.length <= 4) { route = near.route; break }
        const again = this.search(0, wants(accepted))
        if (again.found !== null && (near.found === null || again.route.length + 2 < near.route.length)) { route = again.route; fresh = true; break }
        if (near.found !== null) { route = near.route; break }
      }
      if (!route) return
      const goal = route.at(-1)?.to ?? 0
      visits.set(goal, (visits.get(goal) ?? 0) + 1)
      if (fresh) await this.restart()
      going = await this.follow(route)
    }
  }

  /** Lies about one step and checks that the comparison notices. */
  async tamper(): Promise<'caught' | 'missed' | 'not possible'> {
    const changes = (s: number, i: number) => this.status[s]![i] === CHECKED && this.canWalk(s, i) && this.edges[s]![i]!.to.every((t) => this.shown[t] !== this.shown[s])
    const { found: at, route } = this.search(0, (s) => this.steps.some((_, i) => changes(s, i)))
    if (at === null) return 'not possible'
    const step = this.steps.findIndex((_, i) => changes(at, i)), real = this.edges[at]![step]!
    const kept = this.result.differences, checked = this.result.binding.checked, by = { ...this.result.checkedBy }
    const lies: Edge[] = [{ ...real, to: [at] }, { ...real, accepted: false, to: [at] }]
    this.result.differences = []
    for (const lie of lies) {
      await this.restart()
      if (!await this.follow(route)) break
      this.edges[at]![step] = lie
      this.status[at]![step] = PENDING
      await this.take(step)
      this.edges[at]![step] = real; this.status[at]![step] = CHECKED; this.blocked.delete(`${at} ${step}`)
    }
    const caught = this.result.differences.length
    this.result.differences = kept; this.result.binding.checked = checked; this.result.checkedBy = by
    return caught === lies.length ? 'caught' : 'missed'
  }

  finish() {
    const { distance } = this.search(0, () => false), counts = new Map<string, number>()
    this.status.forEach((row, s) => row.forEach((status, i) => {
      if (status === AT_BOUND) return
      const unseen = this.edges[s]![i]!.to.length - (this.tries.get(`${s} ${i}`)?.seen.size ?? 0)
      if (unseen === 0) return
      const reason = status === CHECKED ? 'another result that the map allows as well did not show up' : status !== PENDING ? status : distance.has(s) ? 'not reached in the time given' : 'only reachable through a step that is not driven'
      counts.set(reason, (counts.get(reason) ?? 0) + unseen)
    }))
    const r = this.result, name = (i: number) => this.steps[i]!
    r.notDriven = [...counts].map(([reason, transitions]) => ({ reason, transitions })).sort((a, b) => b.transitions - a.transitions)
    r.steps = { covered: this.stepsSeen.size, total: this.allSteps.size, missing: [...this.allSteps].filter((i) => !this.stepsSeen.has(i)).map(name) }
    r.pairs = { covered: this.pairTotal - this.pairsLeft.size, total: this.pairTotal, missing: [...this.pairsLeft.keys()].map((id) => id.split(' ').map((i) => name(Number(i))).join(' then ')) }
  }
}

const namedSteps = (o: Settings): string[] => [...o.skip ?? [], ...o.byHand ?? [], ...o.nothingToDo ?? [], ...Object.values(o.requests).flatMap((r) => [...r.parts.map((p) => p.step), ...(r.dies ? [r.dies] : [])])]

/** Everything that is wrong with the settings and can be seen without running code, all at once. */
export function settingsProblems(steps: string[], o: Settings): string[] {
  const known = new Set(steps), named = namedSteps(o), wrong: string[] = []
  for (const step of new Set(named)) {
    if (!known.has(step)) wrong.push(`the settings name an unknown step "${step}"`)
    else if (named.filter((n) => n === step).length > 1) wrong.push(`step "${step}" is named more than once. A step belongs to one request: if two requests do it, or one does it twice, the map needs a step of its own for each`)
  }
  for (const [name, r] of Object.entries(o.requests)) {
    if (r.parts.length === 0) wrong.push(`request "${name}" has no parts`)
    if (r.parts.some((p, i) => (p.until === undefined) !== (i === r.parts.length - 1))) wrong.push(`request "${name}": every part but the last needs "until"`)
  }
  return wrong
}

export async function steppedReplay(options: SteppedOptions): Promise<SteppedResult> {
  const result: SteppedResult = {
    outcome: 'invalid', binding: { state: 'UNBOUND', checked: 0, total: 0 },
    checkedBy: { accepted: 0, refused: 0, waited: 0, crashes: 0, whileAnotherWasHeld: 0 },
    notDriven: [], steps: { covered: 0, total: 0, missing: [] }, pairs: { covered: 0, total: 0, missing: [] }, bugPaths: [], differences: [], notes: [],
  }
  let bench: Bench | null = null, walker: Walker | null = null
  try {
    const map = parseTransitions(options.transitions)
    result.binding.total = map.transitions
    if (map.atBound) result.notes.push(`${map.atBound} step(s) lie past the edge of the map and were not tried`)
    const wrong = settingsProblems(map.head.steps, options), named = namedSteps(options)
    if (wrong.length) throw new CannotCompare(wrong.join('; '))
    for (const key of options.notObserved ?? []) if (!(key in map.head.start)) throw new CannotCompare(`notObserved names "${key}", which is not in the state`)
    map.head.hidden = [...new Set([...map.head.hidden ?? [], ...options.notObserved ?? []])]
    if (map.head.hidden.length >= Object.keys(map.head.start).length) throw new CannotCompare('nothing is left to compare')
    if (map.head.hidden.length) result.notes.push(`not compared: ${map.head.hidden.join(', ')}`)

    bench = await Bench.open(options.db, options.allowDatabase)
    const stage = new Stage(bench, options), calls = await stage.open()
    walker = new Walker(stage, options, map, result)
    const inRequests = new Set(named)
    const needed = [...Object.entries(options.requests).map(([name, r]) => r.call ?? name), ...options.byHand ?? [], ...map.head.steps.filter((s) => !inRequests.has(s))]
    const missing = needed.filter((c) => !calls.includes(c))
    if (missing.length) throw new CannotCompare(`the driver has no call for: ${missing.join(', ')}`)

    for (const [rule, path] of Object.entries(options.bugPaths ?? {})) await walker.bugPath(rule, path)
    await walker.pairs()
    // It does not match already. A little more of the walk collects other differences; all of it would only make the repair wait.
    if (result.differences.length) walker.hurry(AFTER_DIFFERENCE_MS)
    await walker.rest()
    result.tamperCheck = await walker.tamper()
    walker.finish()
    if (result.differences.length) { result.outcome = 'difference'; return result }
    if (result.tamperCheck === 'missed') { result.reason = 'a deliberately wrong record was not noticed'; return result }
    if (result.binding.checked === 0) { result.reason = 'nothing could be driven'; return result }
    result.outcome = 'match'
    // Overlap counts as bound only if every step, every pair and every bug path was really walked.
    const race = result.tamperCheck === 'caught' && result.checkedBy.whileAnotherWasHeld > 0 && result.pairs.total > 0 && !result.pairs.missing.length && !result.steps.missing.length && result.bugPaths.every((b) => b.reached)
    result.binding.state = race ? 'BOUND_RACE' : result.steps.missing.length === 0 && result.tamperCheck === 'caught' ? 'BOUND_SEQUENTIAL' : 'UNBOUND'
    if (!race) result.notes.push('not bound for overlap: some step, pair or bug path was not walked')
    return result
  } catch (e) {
    result.outcome = 'invalid'
    result.reason = messageOf(e)
    walker?.finish()
    return result
  } finally { await bench?.close() }
}
