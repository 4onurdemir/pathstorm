/** The page of `pathstorm open`: is the one in the program made from the sources of today, and what does it make of a result? Asked without a browser. */
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { pageOf } from '../../ui/src/result/data.ts'
import { followOf } from '../../ui/src/result/follow.ts'
import { groups, holdsOf } from '../../ui/src/result/holds.ts'
import { namesOf, plain } from '../../ui/src/result/names.ts'
import { planOf } from '../../ui/src/result/plan.ts'
import { partingOf, pathOf, plateWords, stormOf } from '../../ui/src/result/storm.ts'
import en from '../../ui/src/i18n/en.ts'
import tr from '../../ui/src/i18n/tr.ts'
import { layout, named, trace } from '../../ui/src/storm/layout.ts'

const root = join(import.meta.dirname, '../..')
const record = (name: string): unknown => JSON.parse(readFileSync(join(root, 'app/tests/page', `${name}.json`), 'utf8'))
/** What `open` puts into the page: a kept result without its envelope, a record of `holds` whole. */
const inner = (name: string) => { const r = record(name) as Record<string, unknown>; return r.settings || typeof r.result !== 'object' ? r : r.result }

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
  assert.deepEqual(pageOf('{"kind":"holds","lang":"xx","reasons":[1,"a"],"untried":{}}'), { kind: 'holds', lang: 'en', id: '', name: '', at: '', said: '', reasons: ['1', 'a'], untried: [], assumed: [], limits: '', data: undefined })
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

// ---------- plan

test('plan: names are written as the program writes them', () => {
  // The examples of the program itself.
  const line = readFileSync(join(root, 'app/tests/plan/words_tests.blood'), 'utf8').split('\n').find((l) => l.includes('assert plain(name) == shown'))!, cases = [...line.matchAll(/\("([^"]+)", "([^"]+)"\)/g)].map((m) => [m[1]!, m[2]!] as const)
  assert.ok(cases.length >= 8)
  for (const [raw, words] of cases) assert.equal(plain(raw), words)
  const n = namesOf([{ name: 'Asked', words: 'bankaya soruldu' }, { name: 'with_key', words: 'anahtarla' }, { name: 'Open', words: 'açık' }], 'tr')
  assert.deepEqual([n.value('Open'), n.value('Other'), n.value(true), n.value(3), n.value(null), n.name('OnItsWay')], ['açık', 'Other', 'evet', '3', 'hiçbir şey', 'On its way'])
  // The parts of an answer come as a list from the plan and as an object from a driver.
  assert.equal(n.answer({ name: 'Asked', parts: [{ name: 'with_key', value: true }] }), 'bankaya soruldu (anahtarla: evet)')
  assert.equal(n.answer({ name: 'Asked', parts: { with_key: false } }), 'bankaya soruldu (anahtarla: hayır)')
  assert.equal(n.what('Asked.with_key'), 'anahtarla (bankaya soruldu)')
})

const has = (o: Record<string, unknown>) => Object.entries(o).map(([name, value]) => ({ name, value }))
const at = (facts: Record<string, unknown>, notes: Record<string, unknown> = {}) => ({ facts: has(facts), notes: has(notes) })
const turn = (step: string, from: object, to: object, number: string, more = {}) => ({ move_: { step, stop: null }, from, to, answer: { name: 'Nothing', parts: [] }, sources: [{ number, line: 3 }], ...more })
const plan = (word: string, findings: unknown[], more = {}) => ({
  name: 'p', silence: 'Nothing', word, findings, doubts: [], assumed: [], situations: 4, unforbidden: [], words: [{ name: 'Pays', words: 'müşteri öder' }],
  sentences: [{ number: 'AC1', line: 3, text: 'one' }, { number: 'AC10', line: 4, text: 'ten' }, { number: 'P1', line: 7, text: 'never twice' }],
  tried: [{ number: 'AC1', line: 3, says: [{ en: 'a', tr: 'b' }], steps: ['Pays'] }, { number: 'P1', line: 7, says: [{ en: 'never', tr: 'asla' }] }], ...more,
})

test('plan: a broken promise has its own sentence, a way with only what changes, and the values it forbids', () => {
  const before = at({ order: 'Open', bank: 'None' }, { taken: 0 }), after = at({ order: 'Paid', bank: 'None' }, { taken: 2 })
  const p = planOf(plan('Breaks', [{ Hole: { move_: { step: 'Cancels' }, way: [], at: before, places: 3 } }, { Breaks: { promise: { promise: 'P1', when: 'Always', never: [{ name: 'taken' }], source: { number: 'P1', line: 7 } }, way: [turn('Pays', before, after, 'AC1', { move_: { step: 'Pays', stop: 'AfterWrite' } })] } }]), 'tr')
  // The finding that gave the verdict stands first, whatever its way is long.
  const [f, hole] = p.findings
  assert.ok(f?.kind === 'breaks' && hole?.kind === 'hole' && p.first === f)
  assert.deepEqual([f.sentences[0]!.text, f.sentences[0]!.look, f.broken], ['never twice', 'broken', [{ name: 'taken', value: '2' }]])
  assert.deepEqual(f.steps, [{ text: 'müşteri öder', dies: false, stop: 'after-write', answer: '', changes: [{ name: 'order', from: 'Open', to: 'Paid' }, { name: 'taken', from: '0', to: '2' }], sources: ['AC1'], raw: 'Pays, order: Open → Paid, taken: 0 → 2' }])
  assert.deepEqual([hole.step, hole.places, hole.now.length, hole.near], ['Cancels', 3, 2, []])
  assert.deepEqual(p.sentences.map((s) => s.look), ['held', 'held', 'broken'])
})

test('plan: no sentence looks kept that the program has doubts about or that nobody tried', () => {
  const p = planOf(plan('Unsure', [], { doubts: [{ en: 'AC10 is named nowhere', tr: 'AC10 hiçbir yerde yok' }, { en: 'AC2 (line 9): nobody tried this', tr: 'x' }], untried: [{ number: 'AC2', line: 9, text: 'two' }] }), 'tr')
  // "AC10" does not speak of AC1.
  assert.deepEqual(p.sentences.map((s) => [s.id, s.look]), [['AC1', 'held'], ['AC10', 'not-counted'], ['P1', 'held'], ['AC2', 'not-tried']])
  assert.equal((p.first as { id: string }).id, 'AC10')
  assert.ok(planOf(plan('Unsure', [], { stopped: true }), 'en').sentences.every((s) => s.look === 'not-counted'))
  assert.ok(planOf(plan('Holds', []), 'en').sentences.every((s) => s.look === 'held'))
})

test('plan: a question knows the sentences that speak of its step, and an old result does not pretend to', () => {
  const hole = { Hole: { move_: { step: 'Pays' }, way: [], at: at({ order: 'Open' }), places: 1 } }
  const [f] = planOf(plan('Hole', [hole]), 'en').findings, [old] = planOf(plan('Hole', [hole], { tried: [] }), 'en').findings
  assert.deepEqual(f?.kind === 'hole' && f.near?.map((s) => s.number), ['AC1'])
  assert.equal(old?.kind === 'hole' && old.near, null)
})

test('plan: two sentences that contradict each other, and work that goes round', () => {
  const a = at({ order: 'Open' }), b = at({ order: 'Paid' })
  const p = planOf(plan('Disagree', [{ NeverEnds: { way: [turn('Pays', a, b, 'AC1')], circle: [turn('Pays', b, a, 'AC1'), turn('Pays', a, b, 'AC1')] } }, { Disagree: { move_: { step: 'Pays' }, way: [], at: a, first: { number: 'AC1', line: 3 }, second: { number: 'AC10', line: 4 }, about: { en: 'one says yes (flows[1].entries[0] and others[0])', tr: 'biri evet diyor (flows[1].entries[0] ve others[0])' } } }]), 'tr')
  const [d, c] = p.findings
  assert.deepEqual(d?.kind === 'disagree' && [d.about, d.places, d.sentences.map((s) => s.number)], ['Biri evet diyor', 'flows[1].entries[0] ve others[0]', ['AC1', 'AC10']])
  assert.deepEqual(c?.kind === 'never-ends' && [c.back, c.steps.length], [1, 3])
})

test('plan: the result that the program keeps for its own tests', () => {
  const p = planOf(inner('plan-breaks'), 'en')
  assert.deepEqual([p.word, p.findings.map((f) => f.kind), p.findings[0]!.sentences[0]!.number], ['breaks', ['breaks', 'breaks'], 'P1'])
  assert.ok(p.findings.every((f) => f.steps.length > 0 && f.steps.every((s) => s.changes.every((c) => c.from !== c.to))))
})
test('plan: strange results give less, never an error', () => {
  for (const x of [null, 4, [], {}, { word: 'Later', findings: [null, {}, { New: 1 }, { Breaks: 3 }, { Hole: {} }, { Disagree: { first: 1 } }, { NeverEnds: { way: [1], circle: 2 } }], sentences: [1, {}, { number: 'AC1' }], tried: [{}], doubts: [5, null], words: [0], unforbidden: [1, { answer: {} }] }]) assert.ok(planOf(x, 'tr').word === 'unsure')
})

// ---------- follow

const followed = (more = {}) => ({
  word: 'DIFFERS', played: 7, moves: 10, kills: 2, canTurnRed: true, redBy: { what: 'answer', expected: 'A', got: 'B' }, withoutCode: [{ file: 'a.mjs', shown: 'not tried' }], doubts: [], words: [{ name: 'Pays', words: 'müşteri öder' }],
  sentences: [{ number: 'AC1', line: 3, text: 'one' }, { number: 'AC2', line: 4, text: 'two' }, { number: 'P1', line: 9, text: 'never' }],
  differences: [
    { route: 'r1', moves: [{ step: 'Pays' }, { step: 'Pays', stop: 'AfterWrite' }], what: 'paid', expected: true, got: false, sources: [{ number: 'AC2', line: 4 }], way: [{ next: [{ name: 'paid', from: false, to: true }], sources: [{ number: 'AC1', line: 3 }] }, { answer: { name: 'Ok', parts: [] }, next: [], sources: [{ number: 'AC2', line: 4 }] }] },
    { route: 'r1', moves: [{ step: 'Pays' }, { step: 'Pays', stop: 'AfterWrite' }], what: 'count', expected: 1, got: '1', sources: [{ number: 'AC2', line: 4 }] },
    { route: 'r2', moves: [{ step: 'Dies' }], what: 'paid', expected: true, got: false, sources: [] },
  ],
  tally: [{ number: 'AC1', line: 3, move_: { step: 'Pays', stop: null }, moves: 4, played: 4, parted: 0 }, { number: 'AC2', line: 4, move_: { step: 'Pays', stop: 'AfterWrite' }, moves: 3, played: 2, parted: 1 }, { number: '', line: 0, move_: { step: 'Dies', stop: null }, moves: 3, played: 1, parted: 1 }], ...more,
})
test('follow: what differs at the end of the same moves is one place, and each group has the moves of its sentence', () => {
  const f = followOf(followed(), 'tr')
  assert.deepEqual([f.word, f.places.map((p) => p.offs.length), f.groups.map((g) => `${g.id} ${g.look} ${g.moves}/${g.played}/${g.parted}`)], ['differs', [2, 1], ['AC1 held 4/4/0', 'AC2 broken 3/2/1', 'dies broken 3/1/1']])
  const [p] = f.places
  assert.deepEqual(p!.moves.map((m) => [m.text, m.stop, m.changes, m.answer]), [['müşteri öder', undefined, [{ name: 'paid', from: 'hayır', to: 'evet' }], ''], ['müşteri öder', 'after-write', [], 'Ok']])
  // 1 and "1" are not the same, and must not look the same.
  assert.deepEqual(p!.offs.map((o) => [o.plan, o.code]), [['evet', 'hayır'], ['1', '"1"']])
  assert.deepEqual([f.exam.finds, f.exam.needsCode, f.exam.found?.isAnswer, f.unproved], ['yes', 'not-tried', true, false])
})
test('follow: a move that went another way only once is no difference and no agreement', () => {
  const f = followOf(followed({ word: 'UNKNOWN', differences: [] }), 'en')
  assert.deepEqual(f.groups.map((g) => g.look), ['held', 'not-counted', 'not-counted'])
  const some = followOf(followed({ word: 'UNKNOWN', differences: [], tally: [{ number: 'AC1', line: 3, move_: { step: 'Pays' }, moves: 4, played: 3, parted: 0 }] }), 'en')
  assert.equal(some.groups[0]!.look, 'not-tried')
})
test('follow: older results have no groups, and only the sentences where they part', () => {
  const f = followOf(inner('follow-differs'), 'en')
  assert.deepEqual([f.word, f.grouped, f.played, f.moves], ['differs', false, 9, 11])
  assert.ok(f.places.length > 0 && f.groups.every((g) => g.look === 'broken') && f.places[0]!.moves.every((m) => !m.changes.length))
  // Its files have changed: nothing is said about the exam.
  assert.equal(followOf({ word: 'UNKNOWN', played: 3, moves: 3, differences: [], withoutCode: [] }, 'en').exam.known, false)
  assert.equal(followOf({ word: 'SAME', withoutCode: [{ file: 'a', shown: 'noticed' }], lineOut: { shown: 'noticed', file: 'a', line: 3 } }, 'en').unproved, true)
})
test('follow: strange results give less, never an error', () => {
  for (const x of [null, [], 3, {}, { differences: [null, 4, { moves: 7 }, {}], tally: [null, {}], withoutCode: [1], lineOut: 3, redBy: 'x', sentences: {}, words: 7, word: 5 }]) assert.equal(followOf(x, 'tr').word, 'unknown')
})

// ---------- the storm

const SAY = { dies: 'süreç ölür', inside: 'ölüm', silent: 'plan susuyor', clash: 'plan çelişiyor', parted: 'kod ayrılıyor', broken: (x: string) => `bozulan: ${x}` }, short = (x: { text: string; dies: boolean }) => (x.dies ? 'ölür' : x.text)
const dot = (id: number, depth: number, parent: number | null, move: unknown, bad: string[] = []) => ({ id, depth, parent, move, bad })
const search = (more = {}) => ({
  states: 9, moves: 20, ms: 3, cut: false, layers: [{ depth: 0, states: 1, bad: 0 }, { depth: 1, states: 4, bad: 0 }, { depth: 2, states: 4, bad: 2 }],
  sample: [dot(0, 0, null, null), dot(7, 1, 0, { step: 'Pays', stop: 'AfterWrite' }), dot(8, 1, 0, { step: 'Dies', stop: null }), dot(30, 2, 7, { step: 'Pays', stop: null }, ['P1'])], ...more,
})
const stormy = (more = {}) => plan('Breaks', [{ Breaks: { promise: { promise: 'P1', never: [{ name: 'taken' }], source: { number: 'P1', line: 7 } }, way: [turn('Pays', at({ order: 'Open' }), at({ order: 'Paid' }), 'AC1', { move_: { step: 'Pays', stop: 'AfterWrite' } }), turn('Pays', at({ order: 'Paid' }), at({ order: 'Open' }), 'AC1')] }, onStorm: [0, 7, 30] }], { storm: search(more) })
const storms = (data: Record<string, unknown>) => { const p = planOf(data, 'tr'); return { p, s: stormOf(data, { ...p, turns: p.findings.flatMap((f) => f.turns) }, SAY) } }

test('storm: a result without one has none, and a broken one does no harm', () => {
  assert.equal(storms(plan('Holds', [])).s, null)
  for (const storm of [null, 3, {}, { layers: [], sample: [] }, { layers: [{ depth: 0, states: 1, bad: 0 }], sample: 'x' }]) assert.equal(storms(plan('Holds', [], { storm })).s, null)
})
test('storm: every dot is a situation of the search, the numbers are exact, and the way of a finding goes through its dots', () => {
  const { p, s } = storms(stormy()), [e] = s!.result.explorations, f = p.findings[0]!
  assert.deepEqual([s!.pair, s!.hot, e!.variant, e!.states, e!.edges, e!.depth, e!.verdict], [false, 'broken', 'before', 9, 20, 2, 'POSSIBLE_BUG'])
  assert.deepEqual(e!.sample.nodes.map((x) => x.step), [null, 'Pays:after-write', 'Dies', 'Pays'])
  const { path, start } = pathOf(f, short), l = layout(e!, e!.depth)
  assert.deepEqual([named(l, f.onStorm, path.length), trace(l, path, 'P1')], [[0, 1, 3], [0, 1, 3]])
  assert.deepEqual([start, path.map((x) => [x.step, x.actor, x.state, x.changed])], [{ order: 'Open' }, [['Pays:after-write', 'AC1', { order: 'Paid' }, ['order']], ['Pays', 'AC1', { order: 'Open' }, ['order']]]])
  // For the opening: the shortest way to something wrong, in words.
  assert.deepEqual(e!.rules.find((x) => x.id === 'P1')!.path!.map((x) => x.label), ['müşteri öder (ölüm)', 'müşteri öder'])
  assert.equal(s!.result.map.rules.find((x) => x.id === 'P1')!.text, 'bozulan: never twice')
})
test('storm: the plan before it was repaired stands beside it, and a stopped search is drawn as one', () => {
  const { s } = storms(plan('Holds', [], { storm: search({ sample: [dot(0, 0, null, null)], layers: [{ depth: 0, states: 1, bad: 0 }], before: { result: 'plan-1', ...search() } }) }))
  assert.deepEqual([s!.pair, s!.result.explorations.map((e) => `${e.variant} ${e.verdict}`)], [true, ['before POSSIBLE_BUG', 'after NO_BUG_PATH']])
  assert.equal(storms(stormy({ cut: true })).s!.result.explorations[0]!.verdict, 'PARTIAL')
})
test('storm: a moment without a sentence is no broken promise, and the plate says so in both languages', () => {
  const silent = storms(stormy({ sample: [dot(0, 0, null, null), dot(7, 1, 0, { step: 'Pays' }, ['?'])] })).s!
  assert.equal(silent.hot, 'silent')
  assert.deepEqual([['≠'], ['P1', '?']].map((bad) => storms(stormy({ sample: [dot(0, 0, null, null), dot(7, 1, 0, { step: 'Pays' }, bad)] })).s!.hot), ['clash', 'mixed'])
  assert.match(plateWords(tr, 'silent', 'x').plate.broke(3), /3 tanesinde plan susuyor/)
  assert.match(plateWords(en, 'broken', 'x').plate.broke(3), /a promise is broken in 3/)
  for (const t of [en, tr]) { const w = plateWords(t, 'mixed', 'hüküm'); assert.equal(w.headline.cleanUnbound, 'hüküm'); assert.ok(!/kural|rule/i.test([w.plate.hot, w.plate.broke(2), w.plate.broke(0), w.situation.fine].join())) }
})
test('storm: for the real code only the dots are hot at which it left the plan, and they are counted', () => {
  const d = stormy(), f = followOf(followed(), 'tr'), s = stormOf(d, { names: f.names, sentences: f.sentences, turns: [], parted: [7] }, SAY)!, [e] = s.result.explorations
  assert.deepEqual([s.hot, s.pair, e!.layers.map((l) => l.bad), e!.sample.nodes.filter((x) => x.bad.length).map((x) => x.id)], ['parted', false, [0, 1, 0], [7]])
  assert.equal(stormOf(d, { names: f.names, sentences: [], turns: [], parted: [] }, SAY)!.result.explorations[0]!.verdict, 'NO_BUG_PATH')
})
test('storm: on the way to a difference every step has the values the plan gives', () => {
  const { path, start } = partingOf(followOf(followed(), 'tr').places[0]!, short)
  assert.deepEqual([start, path.map((x) => [x.step, x.state, x.changed])], [{ paid: 'hayır' }, [['Pays', { paid: 'evet' }, ['paid']], ['Pays:after-write', { paid: 'evet' }, []]]])
})
