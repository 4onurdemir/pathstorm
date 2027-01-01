/** The page of `pathstorm open`: is the one in the program made from the sources of today, and what does it make of a result? Asked without a browser. */
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { pageOf } from '../../ui/src/result/data.ts'
import { groups, holdsOf } from '../../ui/src/result/holds.ts'

const root = join(import.meta.dirname, '../..')
const record = (name: string): unknown => JSON.parse(readFileSync(join(root, 'app/tests/page', `${name}.json`), 'utf8'))
/** What `open` puts into the page: a kept result without its envelope, a record of `holds` whole. */
const inner = (name: string) => { const r = record(name) as Record<string, unknown>; return r.settings ? r : r.result ?? r }

test('the page in the program is made from the files of today', async () => {
  const { stampOf, TARGET } = await import('../../ui/result.mjs')
  const made = readFileSync(TARGET, 'utf8').replaceAll('\r\n', '\n'), inputs = [...made.matchAll(/^\/\/ ([0-9a-f]{16}) (\S+)$/gm)]
  assert.ok(inputs.length > 20)
  assert.deepEqual(inputs.filter(([, stamp, file]) => stamp !== stampOf(join(root, file!))).map(([, , file]) => file), [], 'changed since then; run: npm run result --prefix ui')
})
test('and the same sources give the same page', { skip: !existsSync(join(root, 'ui/node_modules/esbuild')) && 'npm ci --prefix ui' }, async () => {
  const { make, TARGET } = await import('../../ui/result.mjs')
  assert.ok(await make() === readFileSync(TARGET, 'utf8').replaceAll('\r\n', '\n'), 'run: npm run result --prefix ui')
})

test('only what the program wrote is a page', () => {
  for (const x of [null, '', 'null', '{', '[]', '{"kind":"map"}']) assert.equal(pageOf(x), null)
  assert.deepEqual(pageOf('{"kind":"holds","lang":"xx","reasons":[1,"a"],"untried":{}}'), { kind: 'holds', lang: 'en', id: '', name: '', at: '', reasons: ['1', 'a'], untried: [], assumed: [], limits: '', data: undefined })
})

test('holds: every encounter is one door of the table, and the worst order counts', () => {
  const h = holdsOf(inner('holds-table')), state = (who: string, at: string) => h.table!.cells.find((c) => c.who === who && c.at === at)!
  assert.deepEqual([h.verdict, h.closed, h.table!.tried, h.table!.of], ['not-held', true, 2, 3])
  assert.deepEqual([h.table!.columns.map((c) => c.id), h.table!.rows.map((r) => r.id)], [['charged', 'delivered'], ['editor-save', 'cancel', 'dies']])
  assert.deepEqual(h.table!.cells.map((c) => `${c.who}@${c.at} ${c.state}`).sort(), ['cancel@charged not-counted', 'cancel@delivered ruled-out', 'dies@charged ruled-out', 'dies@delivered ruled-out', 'editor-save@charged lost', 'editor-save@delivered held'])
  assert.match(state('cancel', 'delivered').doors[0]!.reason!, /the page is closed by then/)
  // What is in the table does not stand in the other list again, and the worst is the first to look at.
  const g = groups(h)
  assert.equal(h.first!.id, state('editor-save', 'charged').doors[0]!.id)
  assert.deepEqual(g.top.map((d) => d.state), ['held', 'lost'])
  assert.ok(g.others.every((d) => !d.what.includes('@')))
  assert.equal(new Set(h.doors.map((d) => d.id)).size, h.doors.length)
})

test('holds: a loss that the author of the test allows is a question, also when everything holds', () => {
  const order = (id: string, more = {}) => ({ id, kind: 'second-writer', at: 'paid', writer: 'editor', steps: ['a', 'b'], ...more }), side = (kind: string, more = {}) => ({ kind, runs: 2, brokenSeen: false, lines: ['begin a pay', `rule ${kind}`], output: '', ...more })
  const data = (theirs: string) => ({ settings: { writes: [{ id: 'paid', at: 'a:1', what: 'the order is paid' }], writers: [{ id: 'editor', at: 'a:2', what: 'the editor' }], notPossible: {} }, result: { verdict: 'held', letGo: ['x'], breaking: { order: { id: 'twice', kind: 'twice', steps: ['a'] }, old: side('broken'), new: side('holds') }, neighbours: [{ order: order('e', { mayLose: 'it is replaced' }), new: side('holds', { theirs }) }], encounters: { tried: 1, of: 1, table: [{ who: 'editor', at: 'paid', state: 'holds', order: 'e' }] } } })
  const lost = holdsOf(data('lost: the page is old'))
  assert.deepEqual(lost.losses, [{ who: 'the editor', why: 'it is replaced', at: [{ door: 'e', what: 'the order is paid' }] }])
  assert.deepEqual([lost.verdict, lost.first!.id, lost.table!.cells[0]!.state, lost.lossTexts], ['held', 'e', 'asks', []])
  // Allowed, but not lost: nothing to decide. The sentence of the program stands there if the page finds no order for it.
  const kept = holdsOf(data('kept: the page is new'))
  assert.deepEqual([kept.losses, kept.table!.cells[0]!.state, kept.lossTexts], [[], 'held', ['x']])
})

test('holds: records of 0.4.0 have no table and keep their doors', () => {
  const h = holdsOf(inner('holds-not-held')), g = groups(h)
  assert.equal(h.table, null)
  assert.deepEqual([h.verdict, h.doors.find((d) => d.reported)!.state, h.first!.id], ['not-held', 'broken', 'dies-charged'])
  assert.ok(h.doors.some((d) => d.state === 'not-tried' && d.points?.length) && h.doors.some((d) => d.state === 'ruled-out'))
  assert.equal(g.top.length + g.others.length, h.doors.length)
  assert.equal(holdsOf(inner('holds-lost')).doors.filter((d) => d.state === 'lost').length > 0, true)
})

test('strange results give less, never an error', () => {
  const strange = [null, 7, 'x', [], {}, { settings: 3, result: [] }, { breaking: { order: [], new: { kind: 'holds', lines: [3, null] }, old: [] }, neighbours: [null, { new: { kind: 'broken' } }, { order: { kind: 'dies' }, new: { kind: 'lost', why: 5, calm: 3 } }], reasons: [null], gaps: [{}, 4, { what: 'dies:x', points: 'y' }], encounters: { table: [{}, 1, { who: 'a', at: 'b', state: 9 }] }, notPossible: ['x'], letGo: {} }]
  for (const x of strange) { const h = holdsOf(x); groups(h); assert.ok(Array.isArray(h.doors)) }
})
