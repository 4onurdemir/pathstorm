import assert from 'node:assert/strict'
import { test } from 'node:test'
import { agreed, join, project, readFileSync, writeFileSync } from './helpers.ts'

test('explore refuses without the user\'s ok, and the engine is not even asked', async () => {
  const b = project()
  assert.equal((await b.cli('explore', 'coupon')).code, 3)
  await b.cli('propose', 'coupon')
  assert.equal((await b.cli('explore', 'coupon')).code, 3, 'showing the message is not an ok')
  assert.deepEqual(b.engine.explored, [])
})

test('an ok needs a shown message for exactly this map and real words', async () => {
  const b = project()
  assert.equal((await b.cli('approve', 'coupon', '--reply', 'ok')).code, 3, 'nothing was shown')
  await b.cli('propose', 'coupon')
  assert.equal((await b.cli('approve', 'coupon')).code, 2)
  assert.equal((await b.cli('approve', 'coupon', '--reply', '  ')).code, 2)
  for (const no of ['hayır', 'No, wait', 'dur', 'bekle biraz']) assert.equal((await b.cli('approve', 'coupon', '--reply', no)).code, 3, no)
  b.edit((d) => { d.rules[0]!.text = 'something else' })
  assert.equal((await b.cli('approve', 'coupon', '--reply', 'ok')).code, 3, 'changed after it was shown')
  assert.equal((await b.cli('explore', 'coupon')).code, 3)
})

test('the words are kept, and longer replies are pointed out', async () => {
  const b = project()
  await b.cli('propose', 'coupon')
  const plain = await b.cli('approve', 'coupon', '--reply', 'tamam', '--json')
  assert.equal(plain.json.plainOk, true)
  assert.match((await b.cli('approve', 'coupon', '--reply', 'tamam', '--json')).json.error, /twice/)
  assert.equal(JSON.parse(readFileSync(join(b.map, 'approval.json'), 'utf8')).userReply, 'tamam')
  const c = project()
  await c.cli('propose', 'coupon')
  assert.equal((await c.cli('approve', 'coupon', '--reply', 'ok but also try refunds', '--json')).json.plainOk, false)
})

test('one ok covers corrections, additions and the planned fix; the report lists them', async () => {
  const b = project()
  await agreed(b)
  b.edit((d) => { d.steps.push({ id: 'late', label: 'A late answer', actor: 'staff', kind: 'fault', refs: [] }); d.bounds[0]!.value = 2; d.safeguards.push({ id: 'recheck', label: 'check again', refs: [], planned: true } as never) })
  b.blood('s.used = false\n    .Yes', 's.used = false\n    s.repeats = 0\n    .Yes')
  const r = await b.cli('explore', 'coupon', '--json')
  assert.equal(r.code, 0, r.out)
  assert.match(b.log.join('\n'), /changed since your ok \(\d changes\)/)
  assert.deepEqual(r.json.loosened, [])
  const list = r.json.changed.join('\n')
  for (const part of ['new step late', 'max_repeats went up from 1 to 2', 'planned fix: "check again"', 'step reset works differently']) assert.ok(list.includes(part), `${part}\n${list}`)
})

test('moved lines and comments change nothing: no new ok, one line of notice', async () => {
  const b = project()
  await agreed(b)
  await b.cli('explore', 'coupon')
  await b.cli('report', '--final')
  b.edit((d) => { for (const s of d.steps) for (const r of s.refs) r.line++ })
  b.blood('// ours', '// theirs')
  const p = await b.cli('propose', 'coupon', '--json')
  assert.equal(p.json.approvalNeeded, false)
  assert.equal((await b.cli('explore', 'coupon')).code, 0)
})

test('stale ok: new work, another goal, an open question or an altered baseline all need a new one', async () => {
  const closed = project()
  await agreed(closed)
  await closed.cli('explore', 'coupon')
  assert.equal((await closed.cli('report', '--final')).code, 0)
  assert.equal((await closed.cli('explore', 'coupon')).code, 0, 'the same map may run again')
  closed.edit((d) => { d.bounds[0]!.value = 3 })
  const stale = await closed.cli('explore', 'coupon')
  assert.equal(stale.code, 3)
  assert.match(stale.err, /ended with its final report/)

  const goal = project()
  await agreed(goal)
  goal.edit((d) => { d.goal = 'something new' })
  assert.match((await goal.cli('explore', 'coupon')).err, /another goal/)

  const wish = project()
  await agreed(wish)
  wish.edit((d) => { d.rules[0]!.text = 'If a coupon gives any discount, that is a bug.' })
  await new Promise((done) => setTimeout(done, 5))
  await wish.cli('propose', 'coupon')
  assert.match((await wish.cli('explore', 'coupon')).err, /answer is still out/)

  const altered = project()
  await agreed(altered)
  const { mapHash } = JSON.parse(readFileSync(join(altered.map, 'approval.json'), 'utf8'))
  writeFileSync(join(altered.map, 'approved', mapHash, 'map.json'), '{}')
  assert.match((await altered.cli('explore', 'coupon')).err, /missing or was altered/)
})

test('a planted approval file without a kept map is not an ok', async () => {
  const b = project()
  writeFileSync(join(b.map, 'approval.json'), JSON.stringify({ mapHash: 'x', userReply: 'ok', at: '2030' }))
  assert.equal((await b.cli('explore', 'coupon')).code, 3)
})
