/** Open decisions as questions. The harm of an assumption is checked against the engine's own table of assumptions. */
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { before, test } from 'node:test'
import { parseTransitions, type TransitionMap } from '../../src/bind/transitions.ts'
import type { MapDoc, Result } from '../../src/contract.ts'
import { exportTransitions, loadMap } from '../../src/engine/index.ts'
import { makeQuestions, questionsNote, questionsText, questionWords, SHOWN } from '../../src/questions/index.ts'
import type { Variant } from '../../src/scenarios/index.ts'
import { agreed, project, root } from '../cli/helpers.ts'

const maps = new Map<string, { doc: MapDoc; map: TransitionMap; without: Variant[] }>(), w = questionWords.en
before(async () => {
  for (const name of ['file-upload', 'double-charge']) {
    const dir = join(root, 'examples', name), { doc } = await loadMap(dir), without: Variant[] = []
    for (const a of doc.assumptions) without.push({ id: a.id, map: parseTransitions(await exportTransitions(dir, { off: [a.id] })) })
    maps.set(name, { doc, map: parseTransitions(await exportTransitions(dir)), without })
  }
})

test('every assumption that breaks a further rule is asked, with the rules the engine names and their harm', () => {
  for (const [name, { doc, map, without }] of maps) {
    const { questions } = makeQuestions(map, doc, w, without, 100), result = JSON.parse(readFileSync(join(root, 'examples', name, 'result.json'), 'utf8')) as Result
    const today = result.explorations[0]!.rules.filter((r) => r.outcome === 'broken').map((r) => r.id)
    const asked = questions.filter((q) => q.kind === 'assumption')
    assert.ok(asked.length > 0)
    for (const row of result.assumptionTable) {
      const q = asked.find((x) => x.about === row.assumption), further = row.brokenRules.filter((r) => !today.includes(r))
      for (const r of further) assert.ok(q?.rules.includes(r), `${name}: ${row.assumption} breaks ${r}`)
      // A rule that breaks today anyway is not laid at the door of the assumption.
      for (const r of q?.rules ?? []) assert.ok(r === 'stuck' || row.brokenRules.includes(r), `${name}: ${row.assumption} does not break ${r}`)
    }
    for (const q of asked) { assert.equal(q.harm.length, q.rules.length); assert.equal(q.options.length, 2); assert.ok(q.order.length > 0) }
  }
})

test('most harm first, moments without a rule last and without invented harm or options', () => {
  for (const { doc, map, without } of maps.values()) {
    const { questions } = makeQuestions(map, doc, w, without, 100), sizes = questions.map((q) => q.rules.length)
    assert.deepEqual(sizes, sizes.toSorted((a, b) => b - a))
    for (const q of questions.filter((x) => x.kind === 'no-rule')) assert.deepEqual([q.rules, q.harm, q.options], [[], [], []])
    assert.equal(new Set(questions.map((q) => q.question)).size, questions.length)
  }
})

test('only what people or an outside service do is asked; the rest is listed, not dropped', () => {
  const { doc, map, without } = maps.get('file-upload')!, set = makeQuestions(map, doc, w, without, 100)
  const kind = (step: string) => doc.actors.find((a) => a.id === doc.steps.find((s) => s.id === step)!.actor)!.kind
  for (const q of set.questions.filter((x) => x.kind === 'no-rule')) assert.ok(['person', 'external'].includes(kind(q.about)))
  assert.ok(set.technical.some((t) => t.step === 'job_removes'))
  // Two uploads that differ only in their letter are one question.
  assert.equal(set.questions.filter((q) => q.about.endsWith('_cancel')).length, 1)
})

test('a short list says how many are left, and the agent hears what no question was made from', () => {
  const { doc, map, without } = maps.get('double-charge')!, all = makeQuestions(map, doc, w, without, 100), few = makeQuestions(map, doc, w, without, 2)
  assert.deepEqual([few.questions, few.left, few.total], [all.questions.slice(0, 2), all.total - 2, all.total])
  assert.match(questionsText(few, w), new RegExp(`${all.total - 2} more questions`))
  assert.ok(makeQuestions(map, doc, w, without).questions.length <= SHOWN)
  assert.match(questionsNote(all, doc, w).join('\n'), /notCovered/)
  const blind = makeQuestions(map, doc, w, [{ id: doc.assumptions[0]!.id, reason: 'too large' }], 100)
  assert.ok(!blind.questions.some((q) => q.kind === 'assumption'))
  assert.match(questionsNote(blind, doc, w).join('\n'), /too large/)
  assert.match(questionsText(all, questionWords.tr), /En kısa sıra: \(1\)/)
})

test('the command waits for the ok like every result', async () => {
  const b = project({}, true)
  assert.equal((await b.cli('questions', 'coupon')).code, 3)
  await agreed(b)
  const r = await b.cli('questions', 'coupon', '--json')
  assert.equal(r.code, 0)
  assert.equal(r.json.questions[0].about, 'no_reset')
  b.edit((d) => { d.goal = 'something else' })
  assert.equal((await b.cli('questions', 'coupon')).code, 3)
  for (const n of ['0', 'x', '1.5']) assert.equal((await b.cli('questions', 'coupon', '--count', n)).code, 2)
})

test('steps, safeguards and rules may point at a line of a design instead of code', async () => {
  const b = project()
  b.edit((d) => { for (const x of [...d.steps, ...d.safeguards]) x.refs = [{ file: '.pathstorm/design/coupon.md', line: 1 }]; for (const r of d.rules) for (const s of r.source) delete s.ref })
  assert.equal((await b.cli('check', 'coupon')).code, 5)
  mkdirSync(join(b.dir, '.pathstorm/design'))
  writeFileSync(join(b.dir, '.pathstorm/design/coupon.md'), '1. A coupon is used once.\n')
  assert.equal((await b.cli('check', 'coupon')).code, 0)
  await agreed(b)
  // The code is written: only the places move, so the ok still stands.
  b.edit((d) => { for (const x of [...d.steps, ...d.safeguards]) x.refs = [{ file: 'CouponController.php', line: 2 }] })
  assert.equal((await b.cli('propose', 'coupon', '--json')).json.approvalNeeded, false)
  assert.equal((await b.cli('explore', 'coupon')).code, 0)
})
