/** The parts of the list that decide something, asked without a browser. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Decision, WorkRow, WorkView } from '../../src/contract.ts'
import { decisionBox, type Decided } from '../../ui/src/decide.ts'
import { pressPlay } from '../../ui/src/moves.ts'
import { matrix, HOME } from '../../ui/src/storm/camera.ts'
import { litPoints } from '../../ui/src/storm/gl.ts'
import { asText, groupsOf, inOrder, nextOpen, rowOf } from '../../ui/src/work.ts'

const row = (id: string, more: Partial<WorkRow> = {}): WorkRow => ({ id, happens: `${id} happens.`, story: ['One.', 'Two.'], known: 'new', status: 'possible', advice: `Do ${id}.`, ...more })
const view = (rows: WorkRow[], more: Partial<WorkView['work']> = {}, draft = false): WorkView => ({
  id: 'x', work: { kind: 'scenarios', title: 'T', rows, notChecked: ['mail'], ...more }, checks: {}, dots: {}, decisions: {},
  runs: { main: { ...(draft ? { draft: true as const } : {}), title: 'M', before: null, after: null, binding: { state: 'UNBOUND', checked: 0, total: 0 }, notCovered: [], findings: { F1: { status: 'confirmed', ruleId: 'r', proof: 'red' } } } },
})
/** A server that answers when the test says so. */
function slow() {
  const asked: { row: string; d: Decision | null; ok(all: Decided): void; no(): void }[] = [], seen: Decided[] = []
  const box = decisionBox({}, (r, d) => new Promise((ok, fail) => { asked.push({ row: r, d, ok, no: () => fail(new Error('lost')) }) }), (now) => { seen.push(now) })
  return { asked, seen, box }
}
const settle = () => new Promise((done) => setImmediate(done))

test('decisions go out one after another, and a late answer takes nothing back', async () => {
  const { asked, box } = slow()
  void box.set('a', 'plan'); void box.set('a', 'no'); void box.set('b', 'known'); await settle()
  assert.deepEqual([asked.length, box.now()], [1, { a: 'no', b: 'known' }])
  asked[0]!.ok({ a: 'plan' }); await settle()
  assert.deepEqual([asked[1]!.d, box.now()], ['no', { a: 'no', b: 'known' }])
  asked[1]!.ok({ a: 'no' }); await settle(); asked[2]!.ok({ a: 'no', b: 'known' }); await settle()
  assert.deepEqual(box.now(), { a: 'no', b: 'known' })
})
test('a decision that was not written leaves the page, and the next one still goes out', async () => {
  const { asked, box } = slow(), first = box.set('a', 'plan'), failed = assert.rejects(first)
  void box.set('b', 'no'); await settle(); asked[0]!.no(); await failed; await settle()
  assert.deepEqual([box.now(), asked.length], [{ b: 'no' }, 2])
  asked[1]!.ok({ b: 'no' }); await settle(); assert.deepEqual(box.now(), { b: 'no' })
})
test('the next row is the next one without a decision, round to the front, and none at the end', () => {
  const w = view([row('a'), row('b'), row('c')]), rows = inOrder(w, 'main')
  assert.deepEqual([nextOpen(rows, { a: 'no' }, 'a'), nextOpen(rows, { b: 'no', c: 'plan' }, 'c'), nextOpen(rows, { a: 'no', b: 'no', c: 'no' }, 'b')], ['b', 'a', null])
})
test('an audit keeps proven and possible apart; what the tool proved counts, a draft never does', () => {
  const rows = [row('a', { section: 's' }), row('b', { section: 's', finding: 'F1' }), row('c')], more = { kind: 'audit' as const, sections: [{ id: 's', title: 'S' }] }
  const names = (w: WorkView) => groupsOf(w, 'main').map((g) => [g.id, g.proven.map((x) => x.row.id), g.open.map((x) => x.row.id)])
  assert.deepEqual(names(view(rows, more)), [['s', ['b'], ['a']], ['', [], ['c']]])
  assert.deepEqual(names(view(rows, more, true)), [['s', [], ['a', 'b']], ['', [], ['c']]])
  assert.deepEqual([rowOf(view(rows), 'main', rows[1]!).evidence, rowOf(view(rows), 'main', rows[0]!).evidence], ['proved', 'none'])
})
test('the copied list has what was planned with its advice, and what is still open', () => {
  const words = { draft: 'DRAFT', planned: 'Planned', waiting: 'Open', known: 'Known', no: 'No', advice: 'Advice', order: 'Order', test: 'Test', questions: 'Questions', notChecked: 'Not checked', tests: { red: 'red', green: 'green' } }
  const w = view([row('a', { test: { state: 'red', where: 'a.test.ts' } }), row('b'), row('c')], { questions: ['Q?'] })
  assert.equal(asText(w, 'main', { a: 'plan', b: 'no' }, words), 'T\n\nPlanned\n1. a happens.\n   Advice: Do a.\n   Order: One > Two\n   Test: red, a.test.ts\n\nOpen\n- c happens.\n\nNo\n- b happens.\n\nQuestions\n- Q?\n\nNot checked\n- mail')
  assert.match(asText(view([row('a')], {}, true), 'main', {}, words), /^T\nDRAFT\n/)
})
test('told backwards: play goes to the beginning, and the way is lit from the step to the end', () => {
  assert.deepEqual([pressPlay({ play: false, at: 5, n: 5, back: true }), pressPlay({ play: false, at: 0, n: 5, back: true })], [{ play: true, at: 5 }, { play: true, at: 5 }])
  const points = new Float32Array(Array.from({ length: 49 * 3 }, (_, i) => (i % 3 ? 0 : i / 200))), seen = new Float32Array(49).fill(1), m = matrix(HOME, { x: 0, y: 0, w: 100, h: 100 })
  const all = litPoints(points, seen, 2, m), end = litPoints(points, seen, 1, m, true)
  assert.deepEqual([all.length, end.length, end.at(-1), litPoints(points, seen, 0, m, true).length], [49, 25, all.at(-1), 49])
})
