// The engine's own maps against real code: explored, exported and walked without a hand in between.
import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { bindingOf, startTempMysql, steppedReplay, type RequestSpec, type SteppedOptions, type TempMysql } from '../../src/bind/index.ts'
import { exploreMap, exportTransitions, findEngine } from '../../src/engine/index.ts'
import { cleanUp, drivers, languages, work } from './setup.ts'

const engine = await findEngine() ? false : 'the engine is not installed (node src/engine/cli.ts setup)'
const php = languages.php.skip || engine, ts = php || languages.ts.skip
let my: TempMysql
before(async () => { if (!php) my = await startTempMysql({ parent: process.env.PATHSTORM_TEST_DIR }) })
after(async () => { await my?.stop(); cleanUp() })
const root = join(import.meta.dirname, '../..')
/** Longer runs drive more transitions: PATHSTORM_TEST_STEPPED_MS=300000. */
const maxMs = Number(process.env.PATHSTORM_TEST_STEPPED_MS ?? 12_000)

function folder(kind: 'upload' | 'coupon', loop: string): string {
  const cwd = mkdtempSync(join(work, `${kind}-`))
  cpSync(kind === 'upload' ? join(root, 'examples/file-upload/story/bound') : join(import.meta.dirname, kind), cwd, { recursive: true })
  cpSync(join(drivers, loop), join(cwd, loop))
  return cwd
}
function change(file: string, find: string, put: string) {
  const text = readFileSync(file, 'utf8')
  assert.ok(text.includes(find), `change does not apply: ${find}`)
  writeFileSync(file, text.replace(find, () => put))
}

const upload = (slot: 'a' | 'b', S: 'A' | 'B', other: 'A' | 'B'): RequestSpec => ({
  dies: `${slot}_dies`,
  // The map uses a place again only when the old upload is over and the job has let go of it.
  when: { [S]: { anyOf: ['None', 'Cancelled', 'Expired'] }, 'job is removing': { anyOf: ['nothing', other] } },
  parts: [
    { step: `${slot}_begin`, until: { marker: 'disk.write' } },
    { step: `${slot}_write`, until: { before: "set status = 'ready'" } },
    { step: `${slot}_finish` },
  ],
})
const uploads = async (fixes: string[], cwd: string): Promise<SteppedOptions> => ({
  driver: { command: languages.ts.command, env: languages.ts.env, cwd }, db: my.db,
  // The corrected map has 139 pairs of neighbouring steps; 12 seconds covered 107 of them.
  maxMs: Math.max(maxMs, 45_000),
  transitions: await exportTransitions(join(root, 'examples/file-upload'), { fixes }),
  requests: {
    upload_a: upload('a', 'A', 'B'), upload_b: upload('b', 'B', 'A'),
    // Changed because the map changed: the job reads its whole list once, then removes upload by upload, and can die between two.
    cleanup: {
      dies: 'job_dies',
      parts: [{ step: 'job_reads', until: { before: "set status = 'expired'" } }, { step: 'job_removes', until: { before: "set status = 'expired'" } }, { step: 'job_removes_next' }],
    },
  },
  skip: ['job_dies_half_way'],
  byHand: ['a_ages', 'b_ages'], notObserved: ['request A', 'request B', 'job is removing', 'job has removed one'],
})

test('file-upload: the engine\'s shortest path to every possible bug happens in the real code', { skip: ts }, async (t) => {
  const cwd = folder('upload', 'pathstorm.ts')
  cpSync(join(root, 'examples/file-upload/code/upload.ts'), join(cwd, 'upload.ts'))
  const explored = await exploreMap(join(root, 'examples/file-upload'), { withoutApproval: true, runDir: null, tables: false })
  const bugPaths = Object.fromEntries(explored.explorations[0]!.rules.flatMap((r) => (r.path?.length ? [[r.id, r.path.map((p) => p.step)]] : [])))
  assert.ok(Object.keys(bugPaths).length >= 2)
  const options = { ...await uploads([], cwd), bugPaths }, r = await steppedReplay(options)
  t.diagnostic(`checked ${r.binding.checked} of ${r.binding.total}; ${JSON.stringify(r.checkedBy)}; pairs ${r.pairs.covered} of ${r.pairs.total}`)
  for (const b of r.bugPaths) assert.equal(b.reached, true, JSON.stringify(b))
  assert.deepEqual([r.steps.missing, r.pairs.missing], [[], []])
  assert.equal(r.outcome, 'match', JSON.stringify(r.differences) + r.reason)
  assert.equal(bindingOf({ stepped: { options, result: r } }).state, 'BOUND_RACE')
})

test('file-upload: the fixed code follows the fixed map', { skip: ts }, async (t) => {
  const cwd = folder('upload', 'pathstorm.ts'), file = join(cwd, 'upload.ts')
  cpSync(join(root, 'examples/file-upload/code/upload.ts'), file)
  change(file, "SET status = 'expired' WHERE id = ?\", id)", "SET status = 'expired' WHERE id = ? AND status = 'uploading'\", id)")
  const unfixed = await steppedReplay({ ...await uploads(['job_claims'], cwd), bugPaths: { half_a_fix: ['a_begin', 'a_ages', 'job_reads', 'a_cancel', 'job_removes'] }, maxMs: 1 })
  assert.equal(unfixed.bugPaths[0]!.reached, false, 'the UPDATE alone is not the fix: the quota is still given back twice')
  change(file, '    await tx(async (t) => {\n      await t.run("UPDATE uploads SET status = \'expired\'', '    const mine = await tx(async (t) => {\n      const done = await t.run("UPDATE uploads SET status = \'expired\'')
  change(file, "      await t.run('UPDATE quota SET used = used - 1 WHERE user = ?', user)\n    })\n    await disk.remove(id)\n  }", "      if (done.changed === 1) await t.run('UPDATE quota SET used = used - 1 WHERE user = ?', user)\n      return done.changed === 1\n    })\n    if (mine) await disk.remove(id)\n  }")
  const r = await steppedReplay(await uploads(['job_claims'], cwd))
  t.diagnostic(`checked ${r.binding.checked} of ${r.binding.total}; ${JSON.stringify(r.checkedBy)}; pairs ${r.pairs.covered} of ${r.pairs.total}`)
  assert.equal(r.outcome, 'match', JSON.stringify(r.differences) + r.reason)
  assert.equal(r.binding.state, 'BOUND_RACE')
})

const redeem = (slot: string, S: string): RequestSpec => ({ when: { [`request ${S}`]: 'Idle' }, parts: [{ step: `${slot}_read`, until: { before: 'update coupons' } }, { step: `${slot}_write` }] })

test('template map: everything that can be driven is driven, and a missing lock is found', { skip: php }, async (t) => {
  const cwd = folder('coupon', 'pathstorm.php')
  const options: SteppedOptions = {
    driver: { command: languages.php.command, cwd }, db: my.db, maxMs: 30_000,
    transitions: await exportTransitions(join(root, 'engine/template')),
    requests: { redeem_a: { ...redeem('a', 'A'), dies: 'a_dies' }, redeem_b: redeem('b', 'B') },
    nothingToDo: ['a_again'], skip: ['reset'], notObserved: ['request A', 'request B', 'A sent again'],
  }
  const good = await steppedReplay(options)
  t.diagnostic(`checked ${good.binding.checked} of ${good.binding.total}; ${JSON.stringify(good.checkedBy)}; not driven ${JSON.stringify(good.notDriven)}`)
  assert.deepEqual([good.outcome, good.binding.state], ['match', 'BOUND_RACE'], JSON.stringify(good))
  assert.ok(good.checkedBy.waited > 0)
  assert.ok(!good.notDriven.some((n) => /time given/.test(n.reason)))
  change(join(cwd, 'coupon.php'), ' FOR UPDATE', '')
  const bad = await steppedReplay(options)
  assert.deepEqual([...new Set(bad.differences.map((d) => d.kind))], ['code-does-it'])
})
