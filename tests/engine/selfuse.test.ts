/** Faults found by using the tool on its own code. */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import type { MapDoc } from '../../src/contract.ts'
import { problemsOf } from '../../src/engine/mapFile.ts'
import { readRun } from '../../src/engine/readRun.ts'
import { sweepTemp, tempFolder } from '../../src/engine/temp.ts'
import { findEngine } from '../../src/engine/toolchain.ts'
import { currentEngine } from '../../src/engine/version.ts'
import { codes, doc, explore, source, tempDir, writeMap, type Pieces } from './helpers.ts'

const root = join(import.meta.dirname, '../..')
const lines = (...events: object[]) => events.map((e) => `${JSON.stringify(e)}\n`).join('')
const started = (pid: number) => ({ t: 'started', runId: 'r', mapHash: 'h', at: '', pid })
/** A process number nobody has: of a process that has ended. */
const gonePid = async () => { const p = spawn(process.execPath, ['-e', '']); await new Promise((done) => p.on('close', done)); return p.pid! }

test('a bug that only the planned fix brings is not blamed on the code as it is', async () => {
  const dir = tempDir()
  writeFileSync(join(dir, 'events.ndjson'), lines(started(await gonePid()), { t: 'phase', name: 'explore' }, { t: 'progress', states: 5, edges: 6, depth: 2, elapsedMs: 1 },
    { t: 'phase', name: 'recheck' }, { t: 'progress', states: 99, edges: 99, depth: 9, elapsedMs: 1 }, { t: 'found', ruleId: 'only_with_fix', length: 3 }))
  const run = await readRun(dir)
  assert.deepEqual([run.state, run.found, run.foundWithFix, run.progress?.states], ['partial', [], [{ ruleId: 'only_with_fix', length: 3 }], 5])
})

test('a run that ends while it is being read is finished, not interrupted', async (t) => {
  const dir = tempDir(), file = join(dir, 'events.ndjson'), pid = await gonePid()
  writeFileSync(file, lines(started(pid), { t: 'phase', name: 'explore' }))
  // The run writes its end and exits exactly between the reading and the question whether it is alive.
  t.mock.method(process, 'kill', () => {
    writeFileSync(join(dir, 'result.json'), JSON.stringify({ mapHash: 'h' }))
    writeFileSync(file, lines(started(pid), { t: 'finished', mapHash: 'h', at: '' }))
    throw Object.assign(new Error('gone'), { code: 'ESRCH' })
  })
  assert.equal((await readRun(dir)).state, 'finished')
})

test('Ctrl-C while compiling is an interrupted run and says nothing about the map', { skip: process.platform === 'win32' && 'Windows cannot send Ctrl-C to one group of processes' }, async () => {
  const dir = writeMap(doc(), `${source()}\n// ${Date.now()} ${Math.random()}\n`), runDir = join(tempDir(), 'run'), engine = (await findEngine())!
  // An own process group, so that the signal reaches the tool and the compiler together, as a terminal does it.
  const tool = spawn(process.execPath, ['src/engine/cli.ts', 'explore', dir, '--unapproved', '--out', runDir], { cwd: root, stdio: 'ignore', detached: true })
  const closed = new Promise((done) => tool.on('close', done))
  const { execFileSync } = await import('node:child_process')
  for (const end = Date.now() + 20_000; Date.now() < end; await new Promise((r) => setTimeout(r, 10))) {
    const list = execFileSync('ps', ['-axo', 'pgid=,command='], { encoding: 'utf8' }).split('\n')
    if (list.some((l) => l.trim().startsWith(`${tool.pid} `) && l.includes(`${engine.blood} `))) break
  }
  process.kill(-tool.pid!, 'SIGINT')
  await closed
  const result = JSON.parse(readFileSync(join(runDir, 'result.json'), 'utf8'))
  assert.deepEqual([result.explorations[0].verdict, codes(result.explorations[0])], ['PARTIAL', ['stopped']], result.explorations[0].reason)
})

test('folders of killed processes are removed, folders in use and foreign folders stay', async () => {
  const cache = tempDir(), before = process.env.PATHSTORM_CACHE
  process.env.PATHSTORM_CACHE = cache
  try {
    const mine = await tempFolder('engine', '.install-'), engine = join(cache, 'engine'), build = join(cache, 'build')
    const owned = (pid: number, name: string) => mine.replace(`-${process.pid}-`, `-${pid}-`).replace(/.{6}$/, name)
    const killed = owned(await gonePid(), 'aaaaaa'), elsewhere = join(engine, '.install-00000000-1-bbbbbb'), unnamed = join(engine, '.install-cccccc')
    for (const dir of [killed, elsewhere, unnamed, join(engine, currentEngine), join(engine, 'my notes'), join(build, 'm-dddddd')]) mkdirSync(join(dir, 'inside'), { recursive: true })
    writeFileSync(join(killed, 'inside/file'), 'x')
    chmodSync(join(killed, 'inside'), 0o555)   // as in an unpacked engine
    assert.deepEqual(await sweepTemp(), [killed])
    assert.deepEqual(readdirSync(engine).length, 5)
    // Owners nobody can ask about: only after a day without any change.
    assert.deepEqual((await sweepTemp(Date.now() + 23 * 3600_000)), [])
    assert.deepEqual((await sweepTemp(Date.now() + 25 * 3600_000)).sort(), [elsewhere, unnamed, join(build, 'm-dddddd')].sort())
    assert.ok(statSync(mine).isDirectory(), 'a living owner keeps its folder however old it is')
    assert.ok(existsSync(join(engine, currentEngine)) && existsSync(join(engine, 'my notes')))
  } finally { if (before === undefined) delete process.env.PATHSTORM_CACHE; else process.env.PATHSTORM_CACHE = before }
})

/** Today the shop ships and then writes the receipt; the fix writes the receipt first, in a step of its own. */
const reordered = (): [MapDoc, Partial<Pieces>] => {
  const map = doc({}, ['receipt', 'receipt_first'])
  map.steps[3].only = 'before'
  map.steps[4].only = 'after'
  map.safeguards.push({ id: 'first', label: 'receipt before shipping', refs: [], planned: true })
  map.rules[1].allowed = ['pay', 'ship', 'receipt']
  map.rules[1].allowedAfter = ['pay', 'receipt_first', 'ship']
  return [map, {
    fields: ', pub receipt: bool', startFields: ', receipt: false',
    world: 'pub once: bool, pub honest: bool, pub agains: u8, pub first: bool',
    switches: 'once: k.safeguard("once"), honest: k.assumption("honest"), agains: k.bound("agains"), first: k.planned("first")',
    ship: '    if s.shipped || (w.honest && s.paid == 0) || (w.first && !s.receipt) { return .No }\n    s.shipped = true\n    .Yes',
    extraSteps: ['receipt', 'receipt_first'],
    extra: `fn receipt(mut s: State, w: World) -> kit.Did {
    if w.first || !s.shipped || s.receipt { return .No }
    s.receipt = true
    .Yes
}
fn receipt_first(mut s: State, w: World) -> kit.Did {
    if !w.first || s.paid == 0 || s.receipt { return .No }
    s.receipt = true
    .Yes
}`,
  }]
}

test('a fix that changes the order of steps can be written down and judged', async () => {
  const [map, pieces] = reordered(), r = await explore(map, source(pieces), { tables: false })
  assert.deepEqual(r.explorations.map((e) => [e.variant, e.verdict, e.reason]), [['before', 'NO_BUG_PATH', undefined], ['after', 'NO_BUG_PATH', undefined]])
})

test('without allowedAfter the fix still counts as refusing normal use, and the message names the way out', async () => {
  const [map, pieces] = reordered()
  delete map.rules[1].allowedAfter
  const [, after] = (await explore(map, source(pieces), { tables: false })).explorations
  assert.deepEqual([after.verdict, codes(after)], ['UNDECIDED', ['fix-refuses-allowed']])
  assert.match(after.reason!, /allowedAfter/)
})

test('"only" and allowedAfter cannot hide anything', async () => {
  const [map, pieces] = reordered()
  map.rules[1].allowedAfter = ['pay', 'receipt_first']   // shipping quietly left out
  assert.match(problemsOf(map).join(), /must be the same use as allowed in another order/)
  const [wrong] = reordered()
  wrong.steps[2].only = 'after'                          // "again" exists today as well
  const e = (await explore(wrong, source(pieces), { tables: false })).explorations
  assert.ok(codes(e[0]).includes('step-wrong-variant'), e[0].reason)
})

test('the guide says when ";" is needed, and the compiler agrees', async () => {
  const line = 'if s.paid >= 3 { return .No }; s.paid += 1'
  const guide = readFileSync(join(root, 'skills/pathstorm/docs/authoring.md'), 'utf8')
  assert.match(guide, /need `;` between them/)
  const pay = (body: string) => source({ pay: `    if s.paid >= 1 && w.once { return .No }\n    ${body}\n    .Yes` })
  assert.equal((await explore(doc(), pay(line), { tables: false })).explorations[0].verdict, 'NO_BUG_PATH')
  assert.deepEqual(codes((await explore(doc(), pay(line.replace(';', '')), { tables: false })).explorations[0]), ['compile'])
})

test('no page for authors names a fixed engine version', () => {
  const pages = [join(root, 'skills/pathstorm/docs/authoring.md'), ...readdirSync(join(root, 'skills/pathstorm')).filter((f) => f.endsWith('.md')).map((f) => join(root, 'skills/pathstorm', f))]
  for (const page of pages) assert.doesNotMatch(readFileSync(page, 'utf8'), /\bv?0\.0\.\d+\b/, page)
})
