/**
 * The whole story of this example, every part a real run:
 * possible bug on the map, confirmed in the real code, fixed, explored again, fixed code compared with the map.
 *
 *   PATHSTORM_TEST_CLIENTS=<folder with node/node_modules/mysql2> node examples/file-upload/story/run.ts [out.json]
 *
 * Needs mysqld (a throwaway server is started) and the mysql2 package, as the tests in tests/bind do.
 */
import { execFileSync } from 'node:child_process'
import { cpSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { bindingOf, prove, startTempMysql, steppedReplay, type RaceSpec, type SteppedOptions } from '../../../src/bind/index.ts'
import { exploreMap, exportTransitions } from '../../../src/engine/index.ts'

const example = join(import.meta.dirname, '..'), root = join(example, '../..'), out = process.argv[2] ?? join(example, 'result-story.json')
const clients = process.env.PATHSTORM_TEST_CLIENTS
if (!clients) throw new Error('PATHSTORM_TEST_CLIENTS must name a folder with node/node_modules/mysql2')
const env = { TEST_NODE_CLIENT: join(clients, 'node') }, command = ['node', '--disable-warning=ExperimentalWarning', 'driver.ts']
const say = (text: string) => console.log(text)
const zero = (name: string) => [{ left: { name }, op: '==' as const, right: { value: 0 } }]

/** The engine's shortest way to each broken rule, as two overlapping calls of the real code. */
const RACES: Record<string, RaceSpec> = {
  finished_stays: {
    setup: ['slow_upload'], a: 'cleanup', b: 'upload_ends', holdA: { before: "set status = 'expired'" },
    rule: { id: 'finished_stays', text: 'an upload the user saw as finished is still there', holds: zero('finished uploads lost') },
  },
  quota_is_right: {
    setup: ['slow_upload'], a: 'cleanup', b: 'cancel', holdA: { before: "set status = 'expired'" },
    rule: { id: 'quota_is_right', text: 'the quota is the number of uploads kept', holds: [{ left: { name: 'quota used' }, op: '==', right: { name: 'uploads kept' } }] },
  },
}

const result = await exploreMap(example, { withoutApproval: true, runDir: null })
const [before, after] = result.explorations
say(`map before: ${before.verdict}; map after: ${after.verdict}`)
let my = await startTempMysql({})
const work = realpathSync(mkdtempSync(join(tmpdir(), 'story-')))
try {
  const loop = join(root, 'src/bind/drivers/pathstorm.ts'), platform = join(root, 'tests/bind/upload/platform.ts')
  const diff = (() => {
    try { return execFileSync('diff', ['-u', '-L', 'a/upload.ts', '-L', 'b/upload.ts', join(example, 'code/upload.ts'), join(example, 'code-fixed/upload.ts')], { encoding: 'utf8' }) } catch (e) { return (e as { stdout: string }).stdout }
  })()
  for (const finding of result.findings) {
    const race = RACES[finding.ruleId]
    if (!race) continue
    const r = await prove({
      old: { folder: join(example, 'code') }, fixed: { folder: join(example, 'code-fixed') }, race, db: my.db, repeats: 5, workDir: work,
      carry: { 'driver.ts': join(example, 'story/driver.ts'), 'pathstorm.ts': loop, 'platform.ts': platform }, driver: { command, env },
    })
    say(`${finding.ruleId}: ${r.verdict}; overlapped old ${r.overlappedOld.colour}, one at a time ${r.serialOld.colour}, overlapped fixed ${r.overlappedFixed.colour}; held before each of ${r.sweepFixed.length} statements`)
    finding.status = r.verdict === 'proven' ? 'confirmed' : 'unknown'
    finding.proof = {
      overlappedOld: r.overlappedOld.colour, serialOld: r.serialOld.colour, overlappedFixed: r.overlappedFixed.colour, verdict: r.verdict,
      holds: r.sweepFixed.map((s) => ({ before: s.at, colour: s.result.outcome })), output: `${r.why}\n${JSON.stringify(r.overlappedOld.example, null, 1)}`,
    }
    finding.fix = { summary: "The cleanup job repeats the condition status = 'uploading' in its UPDATE and goes on only if a row changed.", diff, newlyAllowed: result.fixDiff?.newlyAllowed ?? [], testedOnMapFirst: true }
  }

  // A second empty server: the two drivers lay out their tables differently.
  await my.stop()
  my = await startTempMysql({})
  // The fixed code against the "after" map, with requests held at every step.
  const cwd = join(work, 'bound')
  cpSync(join(example, 'code-fixed'), cwd, { recursive: true })
  for (const [to, from] of [['driver.ts', join(root, 'tests/bind/upload/driver.ts')], ['pathstorm.ts', loop], ['platform.ts', platform]]) cpSync(from, join(cwd, to))
  const upload = (slot: string, S: string, other: string) => ({
    dies: `${slot}_dies`, when: { [S]: { anyOf: ['None', 'Cancelled', 'Expired'] }, 'job is removing': { anyOf: ['nothing', other] } },
    parts: [{ step: `${slot}_begin`, until: { marker: 'disk.write' } }, { step: `${slot}_write`, until: { before: "set status = 'ready'" } }, { step: `${slot}_finish` }],
  })
  const expire = { before: "set status = 'expired'" }
  const options: SteppedOptions = {
    driver: { command, env, cwd }, db: my.db, maxMs: 60_000, transitions: await exportTransitions(example, { fixes: ['job_claims'] }),
    requests: {
      upload_a: upload('a', 'A', 'B'), upload_b: upload('b', 'B', 'A'),
      cleanup: { dies: 'job_dies', parts: [{ step: 'job_reads', until: expire }, { step: 'job_removes', until: expire }, { step: 'job_removes_next' }] },
    },
    byHand: ['a_ages', 'b_ages'], skip: ['job_dies_half_way'], notObserved: ['request A', 'request B', 'job is removing', 'job has removed one'],
  }
  const stepped = await steppedReplay(options)
  result.binding = bindingOf({ stepped: { options, result: stepped } })
  say(`fixed code and map: ${stepped.outcome}, ${result.binding.state}, ${result.binding.checked} of ${result.binding.total} transitions, ${stepped.pairs.covered} of ${stepped.pairs.total} pairs of steps`)
  if (stepped.reason) say(stepped.reason)
  if (stepped.differences.length) say(JSON.stringify(stepped.differences, null, 1))
  result.finishedAt = new Date().toISOString()
  writeFileSync(out, `${JSON.stringify(result, null, 1).replaceAll(work, '<temporary folder>')}\n`)
  say(`written: ${out}`)
} finally {
  await my.stop()
  rmSync(work, { recursive: true, force: true })
}
