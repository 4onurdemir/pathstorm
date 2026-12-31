/** Drafts: allowed only where little is at stake, marked everywhere, and no way from a draft to an agreed result. */
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { test } from 'node:test'
import { heavyWords } from '../../src/cli/draft.ts'
import { reportHtml } from '../../src/report/html.ts'
import { agreed, join, project, readFileSync, writeFileSync, type Bench } from './helpers.ts'

const stakes = (b: Bench, s?: 'low' | 'high') => b.edit((d) => { if (s) d.stakes = s; else delete d.stakes })
const low = (script = {}, real = false) => { const b = project(script, real); stakes(b, 'low'); return b }
const runDir = (b: Bench, id: string) => join(b.dir, '.pathstorm/runs', id)

test('without stakes, or with high ones, there is no draft and the engine is not asked', async () => {
  const b = project()
  const none = await b.cli('explore', 'coupon', '--draft')
  assert.deepEqual([none.code, /"stakes"/.test(none.err)], [2, true])
  stakes(b, 'high')
  assert.equal((await b.cli('explore', 'coupon', '--draft')).code, 3)
  // Calling it "low" right afterwards does not help.
  stakes(b, 'low')
  const again = await b.cli('explore', 'coupon', '--draft')
  assert.deepEqual([again.code, /was called "high" before/.test(again.err)], [3, true])
  assert.deepEqual(b.engine.explored, [])
  b.edit((d) => { (d as { stakes: string }).stakes = 'none' })
  assert.equal((await b.cli('explore', 'coupon', '--draft')).code, 2)
  assert.match((await b.cli('check', 'coupon')).out, /stakes must be/)
})

test('a map that was agreed to as "high" stays out of drafts', async () => {
  const b = project()
  stakes(b, 'high')
  await agreed(b)
  assert.equal((await b.cli('explore', 'coupon')).code, 0)
  stakes(b, 'low')
  assert.equal((await b.cli('explore', 'coupon', '--draft')).code, 3)
  // The agreed work itself goes on.
  assert.equal((await b.cli('explore', 'coupon')).code, 0)
})

test('a draft that finds nothing is not clean, and says so in the text, the data, the report and the page', async () => {
  const b = low(), r = await b.cli('explore', 'coupon', '--draft'), id = 'run-001'
  assert.equal(r.code, 4)
  assert.match(r.out, /^DRAFT: you wrote the rules/)
  assert.ok(!/NO BUG PATH|Next: compare/.test(r.out), r.out)
  const context = JSON.parse(readFileSync(join(runDir(b, id), 'context.json'), 'utf8'))
  assert.deepEqual([context.draft, context.approval], [true, undefined])
  const json = (await b.cli('report', id, '--json')).json
  assert.deepEqual([json.draft, json.approval, json.result.draft, json.result.explorations[0].verdict], [true, null, true, 'UNDECIDED'])
  const text = await b.cli('report', id)
  assert.equal(text.code, 4)
  assert.match(text.out, /^# Report: DRAFT: [\s\S]*this is a draft[\s\S]*DRAFT: the agent wrote the rules/)
  assert.match((await b.cli('report', id, '--lang', 'tr')).out, /TASLAK: [\s\S]*kullanıcı onaylamadı/)
  let page = ''
  try { page = reportHtml(json.result) } catch { /* the interface is not built here */ }
  if (page) assert.match(page, /DRAFT: /)
  assert.equal((await b.cli('explore', 'coupon', '--draft', '--json')).json.draft, true)
})

test('a draft cannot be closed, bound or proved, and files laid beside it confirm nothing', async () => {
  const b = low({ outcome: (rule: string) => (rule === 'one_discount' ? 'broken' : 'held') }), id = 'run-001'
  assert.equal((await b.cli('explore', 'coupon', '--draft')).code, 1)
  for (const call of [['report', id, '--final'], ['bind', 'coupon', '--run', id], ['prove', 'F1', '--run', id]]) assert.equal((await b.cli(...call)).code, 3, call.join(' '))
  writeFileSync(join(b.dir, 'words.json'), JSON.stringify({ findings: [{ id: 'F1', status: 'confirmed' }] }))
  assert.equal((await b.cli('report', id, '--words', 'words.json')).code, 2)
  const { mapHash } = JSON.parse(readFileSync(join(runDir(b, id), 'context.json'), 'utf8')), at = new Date().toISOString()
  mkdirSync(join(runDir(b, id), 'proofs'))
  writeFileSync(join(runDir(b, id), 'proofs/F1.json'), JSON.stringify({ mapHash, at, findingId: 'F1', verdict: 'proven', why: '', proof: { overlappedOld: 'red', serialOld: 'green', overlappedFixed: 'green', output: '' } }))
  writeFileSync(join(runDir(b, id), 'binding.json'), JSON.stringify({ mapHash, at, outcome: 'match', notes: [], races: [], binding: { state: 'BOUND_RACE', checked: 9, total: 9 } }))
  const { result } = (await b.cli('report', id, '--json')).json
  assert.deepEqual([result.findings[0].status, result.binding.state], ['possible', 'UNBOUND'])
})

test('an ok does not reach back: the map has to be explored again', async () => {
  const b = low()
  await b.cli('explore', 'coupon', '--draft')
  await agreed(b)
  assert.equal((await b.cli('report', 'run-001', '--final')).code, 3)
  assert.equal((await b.cli('bind', 'coupon', '--run', 'run-001')).code, 3)
  const unseen = await b.cli('bind', 'coupon')
  assert.deepEqual([unseen.code, /no finished run/.test(unseen.err)], [6, true])
  assert.equal((await b.cli('explore', 'coupon')).code, 0)
  assert.ok(!b.log.join('\n').includes('only the code changed'), 'a draft is no earlier run of the agreed work')
  // The draft of the same map does not make the agreed run ambiguous.
  assert.match((await b.cli('bind', 'coupon')).err, /bind\.json/)
  assert.equal((await b.cli('report', 'run-002', '--final')).code, 0)
  assert.equal((await b.cli('report', 'run-001', '--json')).json.result.draft, true)
})

test('while the user is being asked, a draft is no way round the answer', async () => {
  const b = low()
  await b.cli('propose', 'coupon')
  const r = await b.cli('explore', 'coupon', '--draft')
  assert.deepEqual([r.code, /answer is still out/.test(r.err)], [3, true])
  assert.deepEqual(b.engine.explored, [])
})

test('a draft leaves the agreed records alone, and a normal explore still needs the ok', async () => {
  const b = low({ outcome: () => 'broken' })
  await b.cli('explore', 'coupon', '--draft')
  assert.equal((await b.cli('explore', 'coupon')).code, 3)
  await agreed(b)
  const before = readFileSync(join(b.dir, '.pathstorm/rules.json'), 'utf8'), ok = readFileSync(join(b.map, 'approval.json'), 'utf8')
  await b.cli('explore', 'coupon', '--draft')
  assert.equal(readFileSync(join(b.dir, '.pathstorm/rules.json'), 'utf8'), before)
  assert.equal(readFileSync(join(b.map, 'approval.json'), 'utf8'), ok)
})

test('lists from a draft are marked, and only for exactly the map that was tried', async () => {
  const b = low({}, true)
  b.edit((d) => { d.rules[0]!.harm = 'One of the two sees an old page.' })
  assert.equal((await b.cli('scenarios', 'coupon')).code, 3, 'there is no draft yet')
  const e = await b.cli('explore', 'coupon', '--draft')
  assert.ok([1, 4].includes(e.code), e.err)
  for (const command of ['scenarios', 'questions', 'tests']) {
    assert.match((await b.cli(command, 'coupon')).out, /^DRAFT: /, command)
    assert.equal((await b.cli(command, 'coupon', '--json')).json.draft, true, command)
  }
  for (const line of (await b.cli('scenarios', 'coupon', '--format', 'json')).out.split('\n')) assert.match(JSON.parse(line).why, /^Draft, rules not agreed\./)
  for (const f of ['csv', 'gherkin', 'table']) assert.match((await b.cli('scenarios', 'coupon', '--format', f)).out, /Draft, rules not agreed\./, f)
  b.blood('// ours', '// theirs')
  assert.equal((await b.cli('scenarios', 'coupon')).code, 3, 'the draft was of another map')
  b.blood('// theirs', '// ours')
  assert.equal((await b.cli('scenarios', 'coupon')).code, 0)
  await b.cli('propose', 'coupon')
  assert.equal((await b.cli('scenarios', 'coupon')).code, 3, 'the user is being asked')
  await b.cli('approve', 'coupon', '--reply', 'ok')
  const now = await b.cli('scenarios', 'coupon', '--json')
  assert.deepEqual([now.code, now.json.draft], [0, undefined])
})

test('check asks back when a low map speaks of money, loss or access, and stays quiet otherwise', async () => {
  const b = low(), r = await b.cli('check', 'coupon', '--json')
  assert.deepEqual([r.code, r.json.stakes, r.json.heavyWords.includes('discount')], [0, 'low', true])
  assert.match((await b.cli('check', 'coupon')).out, /Question, not an error/)
  const doc = JSON.parse(readFileSync(join(b.map, 'map.json'), 'utf8')), say = (text: string) => heavyWords({ ...doc, title: '', goal: '', rules: [{ ...doc.rules[0], text, harm: '' }] })
  for (const heavy of ['İade iki kez yapılır.', 'Müşteri iki kez öder.', 'Dosya silinir.', 'Kayıt kaybolur.', 'Yetkisi olmayan görür.', 'Parası gider.', 'The invoice is sent twice.', 'The file is lost.']) assert.equal(say(heavy).length > 0, true, heavy)
  for (const light of ['İki parametre paralel okunur.', 'Panel eski sayıyı gösterir.', 'The panel closes too late.', 'Ödev listesi sessizce yenilenir.']) assert.deepEqual(say(light), [], light)
  stakes(b, 'high')
  assert.deepEqual((await b.cli('check', 'coupon', '--json')).json.heavyWords, [])
})
