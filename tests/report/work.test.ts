/** The agent's summary: what is refused, what is kept, and that the ways of the shipped examples are real. */
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import type { Result, Work, WorkRow } from '../../src/contract.ts'
import { drawWays, walkWays } from '../../src/engine/walk.ts'
import { readWork, wayOf, type Facts } from '../../src/report/work.ts'
import { agreed, project, root, writeFileSync, type Bench } from '../cli/helpers.ts'

const row = (more: Partial<WorkRow> = {}): WorkRow => ({ id: 'S1', happens: 'The code works twice.', story: ['Two requests come.'], known: 'new', status: 'possible', advice: 'Lock it.', ...more })
const work = (more: Partial<Work> = {}): Work => ({ kind: 'scenarios', title: 'Coupons', rows: [row()], recommendation: 'One.', notChecked: ['the mail'], ...more })
const broken = { outcome: (id: string) => (id === 'one_discount' ? 'broken' as const : 'held' as const) }
const hand = async (b: Bench, w: unknown, run = 'run-001') => { writeFileSync(join(b.dir, 'work.json'), JSON.stringify(w)); return b.cli('report', run, '--work', 'work.json', '--json') }
const file = (b: Bench, name: string, run = 'run-001') => join(b.dir, '.pathstorm/runs', run, name)

test('every mistake is named in one answer, and nothing is stored', async () => {
  const b = project({ ...broken, refuse: ['ok'] })
  await agreed(b); await b.cli('explore', 'coupon')
  const r = await hand(b, { kind: 'list', title: '', rows: [
    { ...row(), known: 'sure', often: '', extra: 1 }, row({ path: ['a_read', 'nowhere'] }), row({ id: 'S3', finding: 'F9' }), row({ id: 'S4', status: 'confirmed' }),
    row({ id: 'S5', known: 'has-test' }), row({ id: 'S6', test: { state: 'red' } }), row({ id: 'S7', section: 'none' }), row({ id: 'S8', run: 'run-777' }), row({ id: 'ok', path: ['a_read'] }),
  ] })
  assert.equal(r.code, 2)
  for (const part of [/kind must be one of/, /title is missing/, /notChecked must be/, /row S1: "extra" is not/, /S1: known must be/, /S1: often/, /S1: the id appears twice/, /no step "nowhere"/, /S3: the run has no finding "F9"; there are: F1/, /S4: "confirmed" needs/, /S5: known is "has-test"/, /S6: a red test needs "where"/, /S7: there is no section "none"/, /S8: there is no finished run "run-777"/, /row ok: the map does not take step 1 "a_read"/]) assert.match(r.json.error, part)
  assert.equal(existsSync(file(b, 'work.json')), false)
  assert.equal((await b.cli('report', 'run-001', '--json')).json.result.work, undefined)
})

test('a good summary is part of the result, its finding gives the way, and a row off the map stays', async () => {
  const b = project(broken)
  await agreed(b); await b.cli('explore', 'coupon')
  const r = await hand(b, work({ rows: [row({ finding: 'F1' }), row({ id: 'S2', status: 'idea' }), row({ id: 'S3', status: 'confirmed', test: { state: 'red', where: 'tests/a.test.ts' } })], questions: ['Which one wins?'] }))
  const { work: w } = r.json.result as Result
  assert.deepEqual(Object.keys(w!.checks), ['S1'])
  assert.deepEqual([w!.checks.S1!.path.map((p) => p.step), w!.runs['run-001']!.findings.F1!.status, w!.decisions], [['a_read'], 'possible', {}])
  assert.ok(b.log.some((l) => /not tried on the map: S2, S3/.test(l)))
  assert.match((await b.cli('report', 'run-001')).out, /What the user sees first: Coupons\n- S1 \[no decision yet\][^\n]*\n- S2 \[no decision yet; not tried on the map\]/)
})

test('a new summary keeps the decisions about sentences that stayed, and says which ones it took away', async () => {
  const b = project(broken)
  await agreed(b); await b.cli('explore', 'coupon')
  await hand(b, work({ rows: [row(), row({ id: 'S2' }), row({ id: 'S3' })] }))
  writeFileSync(file(b, 'decisions.json'), JSON.stringify({ S1: 'plan', S2: 'no', S3: 'known' }))
  const r = await hand(b, work({ rows: [row({ advice: 'Another advice.' }), row({ id: 'S2', happens: 'Something else happens.' })] }))
  assert.deepEqual([r.json.result.work.decisions, JSON.parse(readFileSync(file(b, 'decisions.json'), 'utf8'))], [{ S1: 'plan' }, { S1: 'plan' }])
  assert.ok(b.log.some((l) => /decided about S2, S3/.test(l)))
})

test('one summary over several runs; a run that is gone does not take the page with it', async () => {
  const b = project(broken)
  await agreed(b); await b.cli('explore', 'coupon'); await b.cli('explore', 'coupon')
  const r = await hand(b, work({ kind: 'audit', sections: [{ id: 'a', title: 'A' }, { id: 'b', title: 'B', run: 'run-002' }], rows: [row({ section: 'a' }), row({ id: 'S2', section: 'b', finding: 'F1' })] }))
  assert.deepEqual([Object.keys(r.json.result.work.runs), Object.keys(r.json.result.work.checks)], [['run-001', 'run-002'], ['S2']])
  const { rmSync } = await import('node:fs')
  rmSync(join(b.dir, '.pathstorm/runs/run-002'), { recursive: true })
  assert.equal((await b.cli('report', 'run-001', '--json')).json.result.work.runs['run-002'], null)
})

test('nothing from a draft can be called confirmed', async () => {
  const b = project(broken)
  b.edit((d) => { d.stakes = 'low' })
  await b.cli('explore', 'coupon', '--draft')
  assert.match((await hand(b, work({ rows: [row({ finding: 'F1', status: 'confirmed', test: { state: 'red', where: 'x' } })] }))).json.error, /its run is a draft/)
  assert.equal((await hand(b, work({ rows: [row({ finding: 'F1' })] }))).json.result.work.runs['run-001'].draft, true)
})

test('something that is no summary at all is refused without a crash', () => {
  for (const x of [null, 3, [], 'x', { rows: 3, sections: 'x' }, { rows: [null, 3, { id: 5 }], sections: [null, { id: 'a' }] }]) assert.ok(readWork(x, 'r', new Map()).problems.length > 0)
})

for (const name of ['file-upload', 'double-charge', 'update-script', 'file-upload-large']) test(`the summary of the example ${name} fits its map in both languages`, async () => {
  const dir = join(root, 'examples', name), result = JSON.parse(readFileSync(join(dir, 'result.json'), 'utf8')) as Result, facts: Facts = { doc: result.map, findings: result.findings }
  const [en, tr] = ['work.json', 'work.tr.json'].map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')) as Work) as [Work, Work]
  for (const w of [en, tr]) assert.deepEqual(readWork(w, 'x', new Map([['x', facts]])).problems, [])
  const bones = (w: Work) => [w.kind, w.notChecked.length, w.questions?.length, w.rows.map(({ happens: _h, story, advice: _a, ...r }) => ({ ...r, story: story.length }))]
  assert.deepEqual(bones(en), bones(tr))
  const ways = en.rows.map((r) => ({ key: r.id, steps: wayOf(r, facts) })).filter((w) => w.steps.length), walks = await walkWays(dir, ways, result.explorations[1]!.fixes)
  for (const w of walks) {
    assert.equal(w.stop, undefined, w.key)
    const r = en.rows.find((x) => x.id === w.key)!, rule = facts.findings.find((f) => f.id === r.finding)?.ruleId
    assert.equal(r.story.length, w.path.length, `${w.key}: one sentence for each step`)
    if (rule && rule !== 'stuck') assert.ok(w.breaks.includes(rule), w.key)
  }
})

test('a way the map does not take is stopped where it stops, and a known one is drawn among the same situations', async () => {
  const dir = join(root, 'examples/file-upload'), result = JSON.parse(readFileSync(join(dir, 'result.json'), 'utf8')) as Result, before = result.explorations[0]!
  const [bad, good] = await walkWays(dir, [{ key: 'bad', steps: ['a_begin', 'a_finish'] }, { key: 'good', steps: ['a_begin', 'a_write', 'a_cancel'] }], ['job_claims'])
  assert.deepEqual([bad!.stop, good!.stop, good!.breaks, good!.afterFix?.refused], [{ at: 2, step: 'a_finish' }, undefined, [], null])
  const drawn = (await drawWays(dir, [good!], { states: before.states }))!, nodes = drawn.nodes.get('good')!
  assert.deepEqual(nodes.map((id) => drawn.sample.find((n) => n.id === id)!.step), [null, 'a_begin', 'a_write', 'a_cancel'])
  const old = new Map(before.sample.nodes.map((n) => [n.id, n]))
  for (const n of drawn.sample) if (old.has(n.id)) assert.deepEqual(n, old.get(n.id))
  assert.equal(await drawWays(dir, [good!], { states: before.states - 1 }), null, 'another size, another map')
})
