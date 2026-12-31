/**
 * What one run of the test showed. The test writes one line per event into a file, in the order in which things
 * happen, from every process that takes part. Whether the wanted disturbance really happened is read from the order
 * of these lines, never from a word like "overlapped" that a test could write in any case.
 */
import type { Finished } from '../tests-out/check.ts'
import type { Order } from './settings.ts'
import type { Why } from './words.ts'

export const LINES = `begin <name> <what>        a path of the code starts; every start gets a name of its own (a, b, a2); <what> is a writer id, or the job that comes twice
at <name> <write id>       it stands still right behind that write
killed <name> SIGKILL      it is gone, no cleanup ran; also: exit, abandoned. An exception does not count
expired <name>             its lock, lease or claim ran out while it still works
waited <name>              it was seen waiting for the other one
arrived <name>             the answer that was held back is delivered now
exhausted <name>           the last allowed try has failed
left old-code|by-hand <what>   a record as the old version leaves it, before anything begins
end <name> <answer>        the call came back
rule holds|broken <what you read>        once, at the end, read from the stored data
work finished|refused|handed-over|stuck <who has it now>   did the work get done, or is somebody told?`

type Line = { verb: string; name: string; rest: string; i: number }
export type RunKind = 'holds' | 'broken' | 'stuck' | 'empty' | 'other-reason' | 'hung' | 'no-verdict'
/** `brokenSeen`: the rule broke, but the run does not count. Never hidden. */
export type Run = { kind: RunKind; why?: Why; seen?: string; work?: string; brokenSeen?: boolean; lines: string[]; output: string }

const PLAIN = new Set(['begin', 'at', 'killed', 'expired', 'waited', 'arrived', 'exhausted', 'end', 'left', 'rule', 'work'])
const NEEDS_REST = new Set(['begin', 'at', 'killed', 'end', 'left', 'rule', 'work'])

function parse(raw: string[]): { lines: Line[]; bad?: string } {
  const lines: Line[] = []
  for (const text of raw) {
    const m = /^(\S+)\s+(\S+)(?:\s+(.+))?$/.exec(text)
    if (!m || !PLAIN.has(m[1]!) || (NEEDS_REST.has(m[1]!) && !m[3])) return { lines, bad: text }
    if (m[1] === 'rule' && !/^(holds|broken)$/.test(m[2]!)) return { lines, bad: text }
    if (m[1] === 'work' && !/^(finished|refused|handed-over|stuck)$/.test(m[2]!)) return { lines, bad: text }
    if (m[1] === 'left' && !/^(old-code|by-hand)$/.test(m[2]!)) return { lines, bad: text }
    if (m[1] === 'begin' && lines.some((l) => l.verb === 'begin' && l.name === m[2])) return { lines, bad: `${text} (this name began before)` }
    lines.push({ verb: m[1]!, name: m[2]!, rest: m[3] ?? '', i: lines.length })
  }
  return { lines }
}

/** Null when the disturbance of this order really took place, else what is missing. */
export function missing(o: Order, lines: Line[]): Why | null {
  const of = (verb: string, name?: string) => lines.filter((l) => l.verb === verb && (name === undefined || l.name === name))
  const begins = of('begin'), end = (name: string) => of('end', name)[0]?.i ?? Infinity, stands = of('at').filter((l) => l.rest === o.at)
  if (!begins.length) return ['nothingBegan']
  const needStand: Why = ['neverAt', o.at ?? '']
  /** Something of `name` was seen between two moments: it came back, reached a write, or stood waiting. */
  const moved = (name: string, from: number, to: number) => lines.some((l) => l.name === name && ['end', 'at', 'waited'].includes(l.verb) && l.i > from && l.i < to)
  const openEnds = begins.filter((b) => end(b.name) === Infinity && !of('killed', b.name).length)
  if (o.kind !== 'dies' && openEnds.length) return ['neverEnded', openEnds.map((b) => b.name).join(', ')]
  switch (o.kind) {
    case 'second-writer': {
      if (!stands.length) return needStand
      if (!begins.some((b) => b.rest.split(/\s+/)[0] === o.writer)) return ['writerNeverBegan', o.writer!]
      return stands.some((a) => begins.some((b) => b.name !== a.name && b.rest.split(/\s+/)[0] === o.writer && b.i < end(a.name) && end(a.name) !== Infinity && moved(b.name, a.i, end(a.name)))) ? null : ['noOverlap']
    }
    case 'dies': {
      if (!stands.length) return needStand
      const kills = of('killed')
      if (!kills.length) return ['notKilled']
      if (kills.some((k) => end(k.name) !== Infinity)) return ['endedAnyway']
      const cut = kills.filter((k) => stands.some((a) => a.name === k.name && a.i < k.i))
      if (!cut.length) return needStand
      const real = cut.filter((k) => /^(SIGKILL|exit|abandoned)\b/.test(k.rest))
      if (!real.length) return ['notADeath', cut[0]!.rest]
      return real.some((k) => begins.some((b) => b.i > k.i && end(b.name) !== Infinity)) ? null : ['noRestart']
    }
    case 'expires':
      if (!stands.length) return needStand
      if (!of('expired').length) return ['notExpired']
      return of('expired').some((x) => stands.some((a) => a.name === x.name && a.i < x.i) && begins.some((b) => b.name !== x.name && b.i > x.i && moved(b.name, x.i, end(x.name)))) ? null : ['nobodyAfterExpiry']
    case 'late':
      if (!stands.length) return needStand
      if (!of('arrived').length) return ['neverArrived']
      return of('arrived').some((x) => end(x.name) > x.i && stands.some((a) => a.name === x.name && of('end').some((e) => e.name !== x.name && e.i > a.i && e.i < x.i))) ? null : ['notLate']
    case 'twice':
      return begins.some((a) => begins.some((b) => b.i > a.i && b.rest === a.rest)) ? null : ['onceOnly']
    case 'exhausted': {
      const x = of('exhausted')[0]
      if (!x) return ['notExhausted']
      const tries = begins.filter((b) => b.i < x.i).length
      return tries >= o.attempts! ? null : ['tooFewTries', String(tries), String(o.attempts)]
    }
    case 'leftover': {
      const left = of('left')[0]
      return left && left.i < begins[0]!.i ? null : ['nothingLeft']
    }
  }
}

/** `calm`: the control run, the same work without the disturbance. */
export function judge(o: Order, ran: Finished, raw: string[], calm: boolean): Run {
  const { lines, bad } = parse(raw), rules = lines.filter((l) => l.verb === 'rule'), rule = rules[0], work = lines.find((l) => l.verb === 'work')
  const red = ran.code !== 0, base = { lines: raw, output: ran.text, brokenSeen: rules.some((r) => r.name === 'broken') }
  const run = (kind: RunKind, why?: Why): Run => ({ ...base, kind, ...(why ? { why } : {}), ...(rule ? { seen: rule.rest } : {}), ...(work ? { work: `${work.name}: ${work.rest}` } : {}) })
  const exit = ran.signal ?? `exit ${ran.code}`
  if (ran.late) return run('hung', raw.length ? ['hungAfter', raw.at(-1)!] : ['hung'])
  if (bad !== undefined) return run('no-verdict', ['badLine', bad])
  if (!rules.length && red) return run('other-reason', ['failedBeforeRule', exit])
  const lacks = missing(o, lines)
  if (calm) {
    const begun = lines.filter((l) => l.verb === 'begin')
    if (!begun.length) return run('empty', ['nothingBegan'])
    if (lacks === null || lines.some((l) => ['killed', 'expired', 'exhausted', 'left'].includes(l.verb))) return run('empty', ['notCalm'])
    const open = begun.filter((b) => !lines.some((l) => l.verb === 'end' && l.name === b.name))
    if (open.length) return run('empty', ['neverEnded', open.map((b) => b.name).join(', ')])
  } else if (lacks) return run('empty', lacks)
  if (rules.length !== 1) return run('no-verdict', [rules.length ? 'manyRules' : 'noRule'])
  if (lines.some((l) => l.i > rule!.i && l.verb !== 'work')) return run('no-verdict', ['ruleTooEarly'])
  if (rule!.name === 'broken') return red ? run('broken') : run('no-verdict', ['brokenButGreen'])
  if (!work) return run('no-verdict', ['noWork'])
  if (work.name === 'stuck') return run('stuck')
  return red ? run('other-reason', ['holdsButRed', exit]) : run('holds')
}
