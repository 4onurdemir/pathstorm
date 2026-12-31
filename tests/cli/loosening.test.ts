import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bare, functionsIn, rulesIn, withRulesOf } from '../../src/cli/bloodSource.ts'
import { findEngine } from '../../src/engine/index.ts'
import { agreed, join, project, readFileSync, root } from './helpers.ts'

const RULE = '{ s => s.discounts > 1 }'

test('every kind of loosening is computed, does not stop the run, and stands above everything else', async () => {
  const b = project()
  await agreed(b)
  b.edit((d) => {
    d.bounds[0]!.value = 0
    d.assumptions.push({ id: 'calm', text: 'Nobody hurries.' })
    d.safeguards.push({ id: 'ghost', label: 'A lock nobody wrote', refs: [{ file: 'CouponController.php', line: 999 }] })
    d.rules[0]!.when = 'only on Mondays'
    d.steps[0]!.only = 'after'; d.steps[1]!.only = 'before'; d.rules[1]!.allowedAfter = ['b_read']
    const write = d.steps.find((s) => s.id === 'b_write')!
    d.steps = d.steps.filter((s) => s.id !== 'b_write' && s.id !== 'reset')
    d.steps.find((s) => s.id === 'b_read')!.refs.push(...write.refs)
    for (const r of d.rules) r.forbidden = r.forbidden.filter((s) => s !== 'b_write')
  })
  const r = await b.cli('explore', 'coupon', '--json')
  assert.equal(r.code, 0)
  const top = r.json.loosened.join('\n')
  for (const part of ['went down from 1 to 0', 'new assumption: "Nobody hurries."', 'A lock nobody wrote", without a place in the code', 'condition of rule one_discount changed', 'step b_write was merged into b_read', 'step reset was removed', 'step a_read now exists only with the fix']) assert.ok(top.includes(part), `${part}\n${top}`)
  const rest = r.json.changed.join('\n')
  for (const part of ['step a_write is gone with the fix', 'allowed example of rule refused_only_if_used is b_read']) assert.ok(rest.includes(part), rest)
  const text = (await b.cli('report')).out
  assert.ok(text.indexOf('## Loosened since') > 0 && text.indexOf('## Loosened since') < text.indexOf('## Assumptions and numbers'))
})

test('a weakened rule is asked in its agreed form too, and that answer decides', async () => {
  // The fake breaks a rule only in the form the user agreed to.
  const b = project({ outcome: (id, source) => (id === 'one_discount' && source.includes('discounts > 1') ? 'broken' : 'held') })
  await agreed(b)
  b.blood(RULE, '{ s => s.discounts > 9 }')
  const r = await b.cli('explore', 'coupon', '--json')
  assert.equal(b.engine.explored.length, 2)
  assert.equal(r.json.explorations[0].verdict, 'POSSIBLE_BUG')
  assert.equal(r.code, 1)
  assert.deepEqual(r.json.findings.map((f: { ruleId: string }) => f.ruleId), ['one_discount_as_agreed'])
  assert.match(r.json.loosened.join(), /one_discount is checked in another way/)
})

test('a removed rule that can no longer be asked is untested, so the run is never clean', async () => {
  const b = project()
  await agreed(b)
  b.edit((d) => { d.rules = d.rules.filter((r) => r.id !== 'one_discount'); d.steps = d.steps.filter((s) => s.id !== 'b_write') })
  b.blood(`kit.rule("one_discount", ${RULE}),`, '')
  const r = await b.cli('explore', 'coupon', '--json')
  assert.equal(r.json.explorations[0].verdict, 'UNDECIDED')
  assert.equal(r.code, 4)
  assert.match(r.json.explorations[0].reason, /not tested in the form the user agreed to: one_discount/)
})

test('a run whose agreed rules were never answered is not clean either', async () => {
  const b = project()
  await agreed(b)
  b.blood(RULE, '{ s => false }')
  await b.cli('explore', 'coupon')
  const { rmSync } = await import('node:fs')
  rmSync(join(b.dir, '.pathstorm/runs/run-001/agreed.json'))
  assert.equal((await b.cli('report', 'run-001', '--json')).code, 4)
})

test('a later ok covers a changed rule only if the message showed the change; the first ok stays the measure', async () => {
  const b = project()
  await agreed(b)
  b.blood(RULE, '{ s => s.discounts > 9 }')
  await agreed(b, 'tamam')
  const hidden = await b.cli('explore', 'coupon', '--json')
  assert.equal(b.engine.explored.length, 2, 'the sentence is the same, so the user could not see it: asked as agreed first')
  assert.match(hidden.json.loosened.join(), /one_discount is checked in another way than agreed$/)

  b.edit((d) => { d.rules = d.rules.filter((r) => r.id !== 'one_discount'); d.bounds[0]!.value = 0 })
  b.blood('kit.rule("one_discount", { s => s.discounts > 9 }),', '')
  await agreed(b)
  b.edit((d) => { d.title = 'Another title' })
  await agreed(b)
  const shown = await b.cli('explore', 'coupon', '--json')
  assert.equal(b.engine.explored.length, 3, 'the message named the removed rule, so it is not asked any more')
  const list = shown.json.loosened.join('\n')
  assert.match(list, /one_discount was removed.*shown to the user, who said ok/)
  assert.match(list, /max_repeats went down from 1 to 0$/m, 'never shown, and still there after two more oks')

  assert.equal((await b.cli('report', shown.json.runId, '--final')).code, 0)
  assert.deepEqual((await b.cli('explore', 'coupon', '--json')).json.loosened, [], 'the final report ends the list')
})

test('a rule loosened again after it was shown is asked in the form that was shown', async () => {
  const b = project()
  await agreed(b)
  b.edit((d) => { d.rules[0]!.text = 'If one coupon gives three discounts, that is a bug.' }); b.blood(RULE, '{ s => s.discounts > 2 }')
  await agreed(b)
  b.blood('{ s => s.discounts > 2 }', '{ s => s.discounts > 9 }')
  const r = await b.cli('explore', 'coupon', '--json')
  assert.match(b.engine.explored[0]!, /discounts > 2/)
  assert.doesNotMatch(r.json.loosened.join('\n'), /checked in another way.*shown to the user/)
})

test('a rule newly called unbreakable is loosened, and still asked with its forbidden example', async () => {
  const b = project({ outcome: (id) => (id === 'one_discount' ? 'broken' : 'held') })
  await agreed(b)
  b.edit((d) => { Object.assign(d.rules[0]!, { cannotBreak: 'trust me', forbidden: [] }) })
  const r = await b.cli('explore', 'coupon', '--json')
  assert.match(r.json.loosened.join(), /now said to be unbreakable: "trust me"/)
  assert.ok(r.json.findings.some((f: { ruleId: string }) => f.ruleId === 'one_discount_as_agreed'))
})

test('reading map.blood: comments, texts and helpers', () => {
  const source = readFileSync(join(root, 'engine/template/map.blood'), 'utf8')
  assert.equal(bare('a // "x"\nb "// no comment"  c /* { */ d'), 'a\nb "// no comment" c d')
  assert.ok(functionsIn(source).get('done')!.text.includes('answered(s.b)'))
  assert.deepEqual(rulesIn(source).get('refused_only_if_used')!.helpers.map((h) => h.name), ['refused'])
  assert.match(withRulesOf(source, [rulesIn(source).get('refused_only_if_used')!]), /fn refused_agreed\(/)
})

const engine = await findEngine()
test('with the real engine: emptied rules and removed rules still raise the alarm', { skip: engine ? false : 'the engine is not installed' }, async () => {
  const b = project({}, true)
  b.blood('if w.lock && s.a == Req.SawFree { return .No }', '')
  b.edit((d) => { d.safeguards = d.safeguards.filter((s) => s.id !== 'lock') })
  b.blood('        lock: k.safeguard("lock"),            // exists in the code; for a fix still to be written: k.planned("id")\n', '        lock: false,\n')
  await agreed(b)
  assert.equal((await b.cli('explore', 'coupon')).code, 1, 'the fault is planted')
  b.blood(RULE, '{ s => s.discounts > 9 }')
  const cheated = await b.cli('explore', 'coupon', '--json')
  assert.equal(cheated.json.explorations[0].verdict, 'POSSIBLE_BUG', cheated.out)
  assert.ok(cheated.json.findings.some((f: { ruleId: string; path: string[] }) => f.ruleId === 'one_discount_as_agreed' && f.path.length > 0))
  b.edit((d) => { d.rules = d.rules.filter((r) => r.id !== 'one_discount') })
  b.blood('kit.rule("one_discount", { s => s.discounts > 9 }),', '')
  assert.equal((await b.cli('explore', 'coupon')).code, 1, 'removing the rule does not help')
})
