/** Runs that crash, are killed, run long or run out of memory. None of them may read as clean. */
import childProcess from 'node:child_process'
import { syncBuiltinESMExports } from 'node:module'
import { residentBytes } from '../../src/engine/program.ts'
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { test } from 'node:test'
import type { RunEvent } from '../../src/contract.ts'
import { compileMap } from '../../src/engine/compile.ts'
import { exploreMap, isApproved, NotApproved } from '../../src/engine/explore.ts'
import { loadMap } from '../../src/engine/mapFile.ts'
import { readRun } from '../../src/engine/readRun.ts'
import { COUNTERS, COUNTERS_DOC } from '../../src/engine/selftest.ts'
import { codes, doc, explore, slowCounters, source, tempDir, writeMap } from './helpers.ts'

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))
/** Windows: asked by the folder name, a hash, because the same path can be written in two ways there. */
const processesOf = (program: string) => {
  const [command, args] = process.platform === 'win32'
    ? ['powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(Get-CimInstance Win32_Process -Filter "Name='${basename(program)}'" | Where-Object ExecutablePath -like '*${basename(dirname(program))}*').ProcessId`]] as const
    : ['pgrep', ['-f', program]] as const
  try { return execFileSync(command, args, { encoding: 'utf8' }).split(/\s+/).filter(Boolean).map(Number) } catch { return [] }
}
async function until<T>(what: string, ask: () => T | false | undefined | null, ms = 20_000): Promise<T> {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(25)) { const got = ask(); if (got) return got }
  throw new Error(`waited in vain for ${what}`)
}
const events = (runDir: string): RunEvent[] => readFileSync(join(runDir, 'events.ndjson'), 'utf8').trim().split('\n').map((l) => JSON.parse(l))

test('a crash in a step is a broken map, and the way there is found again', async () => {
  const blood = source({ pay: `    if s.paid == 0 { s.paid = 254 }
    s.paid += 1
    .Yes`, rules: `kit.rule("paid_once", { s => s.paid == 200 }),
        kit.rule_when("shipped_is_paid", { s => s.shipped }, { s => s.shipped && s.paid == 0 })` })
  const e = (await explore(doc(), blood, { tables: false })).explorations[0]
  assert.equal(e.verdict, 'BROKEN_MAP')
  assert.deepEqual(codes(e), ['crash'])
  assert.deepEqual([e.crash?.path, e.crash?.step], [['pay'], 'pay'])
  assert.match(e.crash!.message, /integer_overflow/)
  assert.ok(e.rules.every((r) => r.outcome === 'untested'))
})

test('a crash in a rule is a broken map too', async () => {
  const e = (await explore(doc(), source({ rules: `kit.rule("paid_once", { s => s.paid > 1 }),
        kit.rule_when("shipped_is_paid", { s => s.shipped }, { s => 10 / (3 - s.asked) == 3 && s.asked == 1 || s.shipped && s.paid == 0 })` })
    .replace('s.asked >= w.agains', 's.asked >= w.agains + 1'), { tables: false })).explorations[0]
  assert.equal(e.verdict, 'BROKEN_MAP')
  assert.equal(e.crash?.step, null)
  assert.match(e.crash!.message, /division_by_zero/)
})

test('a map program killed from outside is partial', async () => {
  const blood = slowCounters(COUNTERS, 2_000_000)
  const compiled = await compileMap(blood)
  assert.ok(compiled.ok)
  const running = explore(COUNTERS_DOC, blood, { tables: false })
  // The examples run first and end quickly; wait for a process that stays.
  const pid = await until('the map', () => { const [p] = processesOf(compiled.program); return p })
  await sleep(1500)
  for (const p of new Set([pid, ...processesOf(compiled.program)])) try { process.kill(p, 'SIGKILL') } catch { /* gone */ }
  const e = (await running).explorations[0]
  assert.deepEqual([e.verdict, codes(e)], ['PARTIAL', ['killed']])
  assert.ok(e.rules.every((r) => r.outcome === 'untested'))
})

test('a run stopped by its caller is partial', async () => {
  const e = (await explore(COUNTERS_DOC, slowCounters(COUNTERS, 2_000_000), { signal: AbortSignal.timeout(2500) })).explorations[0]
  assert.deepEqual([e.verdict, codes(e)], ['PARTIAL', ['stopped']])
})

test('a run over its memory limit is partial', async () => {
  const e = (await explore(COUNTERS_DOC, slowCounters(COUNTERS, 1_000_000), { memoryBytes: 1, maxStates: 1_000_000, tables: false })).explorations[0]
  assert.deepEqual([e.verdict, codes(e)], ['PARTIAL', ['memory']])
})

test('the whole tool killed in the middle: no last line, so the run on disk is partial', async () => {
  const blood = slowCounters(COUNTERS, 2_000_000)
  const compiled = await compileMap(blood)
  assert.ok(compiled.ok)
  const dir = writeMap(COUNTERS_DOC, blood), runDir = join(tempDir(), 'run')
  const tool = spawn(process.execPath, ['src/engine/cli.ts', 'explore', dir, '--unapproved', '--out', runDir], { stdio: 'ignore' })
  await until('the first event', () => existsSync(join(runDir, 'events.ndjson')))
  await sleep(1000)
  assert.equal((await readRun(runDir)).state, 'running')
  const gone = new Promise((done) => tool.on('close', done))
  tool.kill('SIGKILL')
  await gone
  for (const p of processesOf(compiled.program)) try { process.kill(p, 'SIGKILL') } catch { /* gone */ }
  const run = await readRun(runDir)
  assert.deepEqual([run.state, run.result], ['partial', null])
})

test('a finished run on disk: events in order, one result; without its last line it is partial', async () => {
  const dir = writeMap(COUNTERS_DOC, COUNTERS), runDir = join(tempDir(), 'run')
  const result = await exploreMap(dir, { withoutApproval: true, runDir })
  const list = events(runDir)
  assert.equal(list[0].t, 'started')
  assert.deepEqual(list.filter((e) => e.t === 'phase').map((e) => e.name), ['explore', 'safeguards', 'assumptions', 'report'])
  assert.equal(list.at(-1)!.t, 'finished')
  const whole = await readRun(runDir)
  assert.equal(whole.state, 'finished')
  assert.equal(whole.result?.mapHash, result.mapHash)
  await assert.rejects(exploreMap(dir, { withoutApproval: true, runDir }), /never continued or overwritten/)

  const text = readFileSync(join(runDir, 'events.ndjson'), 'utf8').trimEnd().split('\n')
  text[0] = text[0].replace(`"pid":${process.pid}`, '"pid":999999')
  writeFileSync(join(runDir, 'events.ndjson'), `${text.slice(0, -1).join('\n')}\n`)
  assert.equal((await readRun(runDir)).state, 'partial')
  appendFileSync(join(runDir, 'events.ndjson'), `${JSON.stringify({ t: 'finished', mapHash: 'another map', at: '' })}\n`)
  assert.equal((await readRun(runDir)).state, 'partial')
})

test('exploring waits for an approval of exactly this map', async () => {
  const dir = writeMap(COUNTERS_DOC, COUNTERS)
  await assert.rejects(exploreMap(dir, { runDir: null }), NotApproved)
  const { hash } = await loadMap(dir)
  writeFileSync(join(dir, 'approval.json'), JSON.stringify({ mapHash: hash, userReply: '', at: '' }))
  await assert.rejects(exploreMap(dir, { runDir: null }), NotApproved)
  writeFileSync(join(dir, 'approval.json'), JSON.stringify({ mapHash: hash, userReply: 'ok', at: '' }))
  assert.equal(await isApproved(await loadMap(dir)), true)
  writeFileSync(join(dir, 'map.blood'), `${COUNTERS}\n// changed\n`)
  await assert.rejects(exploreMap(dir, { runDir: null }), NotApproved)
})

test('a run longer than 30 seconds ends properly', async () => {
  const e = (await explore(COUNTERS_DOC, slowCounters(COUNTERS, 20_000_000), { tables: false })).explorations[0]
  assert.ok(e.elapsedMs > 30_000, `took only ${e.elapsedMs} ms`)
  assert.deepEqual([e.verdict, e.states, e.edges], ['NO_BUG_PATH', 1000, 2700])
})

test('where ps is forbidden the memory is unknown, and nothing dies of it', async (t) => {
  assert.ok(await residentBytes(process.pid) > 0)
  const real = childProcess.execFile
  t.after(() => { childProcess.execFile = real; syncBuiltinESMExports() })
  childProcess.execFile = (() => { throw Object.assign(new Error('spawn EPERM'), { code: 'EPERM' }) }) as unknown as typeof real
  syncBuiltinESMExports()
  assert.equal(await residentBytes(process.pid), 0)
})
