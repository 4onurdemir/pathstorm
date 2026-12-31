/** Small command line for the engine alone: `node src/engine/cli.ts <command>`. The product's CLI sits on top of the same functions. */
import { cp, mkdir } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import type { Exploration, PathStep, Result, StateView } from '../contract.ts'
import { kitRoot } from './compile.ts'
import { checkMap, exploreMap, exportTransitions, NotApproved } from './explore.ts'
import { selftest } from './selftest.ts'
import { ensureEngine } from './toolchain.ts'

const USAGE = `usage:
  setup                          find or install the engine
  selftest                       run maps with known answers
  new <dir>                      copy the template to <dir>
  check <dir>                    compile, compare ids, play the examples
  explore <dir> [--out DIR]      explore every order of steps
      --unapproved               run without the user's approval (drafts, tests)
      --fix a,b                  planned safeguards that make up the fix (default: all)
      --max-states N
      --engine VERSION           use an older engine listed in engine/engine.json
  export <dir> [--fix a,b]       print every transition
  --json                         full output as JSON`

const { values: flags, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    json: { type: 'boolean' }, unapproved: { type: 'boolean' }, out: { type: 'string' }, fix: { type: 'string' }, engine: { type: 'string' }, 'max-states': { type: 'string' }, help: { type: 'boolean' },
  },
})
const [command, target] = positionals
const list = (text: string | undefined) => text === undefined ? undefined : text.split(',').filter(Boolean)

const showState = (s: StateView | undefined) => s ? Object.entries(s).map(([k, v]) => `${k}=${v}`).join('  ') : ''
function showPath(path: PathStep[] | undefined, start: StateView | undefined): string {
  if (!path) return ''
  return [`       start: ${showState(start)}`, ...path.map((p, i) => `    ${String(i + 1).padStart(3)}. ${p.label} [${p.step}]  ->  ${p.changed.map((k) => `${k}=${p.state[k]}`).join('  ') || 'nothing visible'}`)].join('\n')
}
function showExploration(e: Exploration): string {
  const out = [`${e.variant.toUpperCase()}${e.fixes ? ` (with ${e.fixes.join(', ')})` : ''}: ${e.verdict}`, `  ${e.states} states, ${e.edges} transitions, longest shortest way ${e.depth}, ${e.elapsedMs} ms`]
  if (e.reason) out.push(`  why: ${e.reason}`)
  for (const r of e.rules) out.push(r.cannotBreak ? `  rule ${r.id}: cannot be broken on this map, so it says nothing (${r.cannotBreak})` : `  rule ${r.id}: ${r.outcome}`, ...(r.path ? [showPath(r.path, r.start)] : []))
  if (e.stuck.count > 0) out.push(`  stuck: ${e.stuck.count} states`, showPath(e.stuck.path, e.stuck.start))
  else if (e.recovery?.hopeless) out.push(`  can never finish: ${e.recovery.hopeless} states`, showPath(e.recovery.path, e.recovery.start))
  else if (e.stuck.atBound) out.push(`  stuck at a full bound: ${e.stuck.atBound} states`, showPath(e.stuck.path, e.stuck.start))
  out.push(`  steps that changed something: ${e.steps.map((s) => `${s.id} ${s.changedState}`).join(', ')}`)
  if (e.boundsHit.length > 0) out.push(`  bounds that were full: ${e.boundsHit.map((b) => `${b.id} ${b.times}x`).join(', ')}`)
  return out.join('\n')
}
function showResult(r: Result): string {
  const out = r.explorations.map(showExploration)
  for (const id of new Set(r.safeguardTable.map((s) => s.safeguard))) {
    const rows = r.safeguardTable.filter((s) => s.safeguard === id), alarms = rows.filter((s) => s.alarm && !s.alreadyBroken).map((s) => s.rule)
    out.push(`without safeguard ${id}: ${alarms.length > 0 ? `breaks ${alarms.join(', ')}` : rows[0].noEffect ? 'nothing changes at all, is the switch used?' : 'no further rule breaks'}`)
  }
  for (const a of r.assumptionTable) out.push(`without assumption ${a.assumption}: ${a.withoutIt}${a.brokenRules.length > 0 ? `, breaks ${a.brokenRules.join(', ')}` : ''}${a.noEffect ? ', nothing changes at all, is the switch used?' : ''}`)
  for (const b of r.boundTable ?? []) out.push(`with ${b.bound} = ${b.tried}: ${b.verdict}, ${b.states} states${b.brokenRules.length > 0 ? `, breaks ${b.brokenRules.join(', ')}` : ''}${b.silent ? ', the bound cuts silently' : ''}`)
  for (const line of r.fixDiff?.newlyAllowed ?? []) out.push(`the fix now allows ${line}`)
  for (const line of r.fixDiff?.newlyRefused ?? []) out.push(`the fix now refuses ${line}`)
  return out.join('\n')
}

const cutLines = (u: Awaited<ReturnType<typeof checkMap>>['uncut']) => [
  ...(u?.uncut ?? []).map((id) => `  warning: "${id}" repairs something, and no fault cuts it`),
  ...(u?.unmarked ?? []).map((id) => `  warning: "${id}" sounds like a repair; say repairs: true or false`),
]

async function main(): Promise<number> {
  const print = (value: unknown, text: string) => console.log(flags.json ? JSON.stringify(value) : text)
  if (command === 'setup') { const e = await ensureEngine({ version: flags.engine, log: (l) => console.error(l) }); print({ ok: true, blood: e.blood }, `ready: ${e.blood}`); return 0 }
  if (command === 'selftest') { const r = await selftest(); print(r, r.checks.map((c) => `${c.ok ? 'ok  ' : 'FAIL'} ${c.name}: ${c.got}`).join('\n')); return r.ok ? 0 : 1 }
  if (!target || flags.help) { console.log(USAGE); return flags.help ? 0 : 2 }
  const dir = resolve(target)
  if (command === 'new') {
    if (existsSync(join(dir, 'map.blood'))) throw new Error(`${dir} already holds a map`)
    await mkdir(dir, { recursive: true })
    await cp(join(kitRoot, 'template'), dir, { recursive: true })
    print({ ok: true, dir }, `template copied to ${dir}`)
    return 0
  }
  if (command === 'check') {
    const r = await checkMap(dir, flags.engine)
    print(r, [r.ok ? 'the map compiles and its examples hold' : 'the map is not ready:', ...r.problems.map((p) => `  - ${p}`), ...r.notes.map((n) => `  note: ${n}`), ...cutLines(r.uncut)].join('\n'))
    return r.ok ? 0 : 1
  }
  if (command === 'explore') {
    const stop = new AbortController()
    process.once('SIGINT', () => stop.abort())
    process.once('SIGTERM', () => stop.abort())
    const r = await exploreMap(dir, {
      withoutApproval: flags.unapproved, runDir: flags.out ? resolve(flags.out) : flags.unapproved ? null : undefined, after: list(flags.fix), engine: flags.engine,
      maxStates: flags['max-states'] ? Number(flags['max-states']) : undefined, signal: stop.signal,
      onEvent: (e) => { if (!flags.json && e.t === 'progress' && e.elapsedMs > 3000) console.error(`  ... ${e.states} states, depth ${e.depth}, ${Math.round(e.elapsedMs / 1000)} s`) },
    })
    print(r, showResult(r))
    return 0
  }
  if (command === 'export') { for (const line of await exportTransitions(dir, { fixes: list(flags.fix), engine: flags.engine })) process.stdout.write(`${line}\n`); return 0 }
  console.log(USAGE)
  return 2
}

main().then((code) => { process.exitCode = code }, (error) => {
  console.error(error instanceof NotApproved ? `not started: ${error.message}` : error instanceof Error ? error.message : String(error))
  process.exitCode = 1
})
