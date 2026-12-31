import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { bindingOf, driverProblems, quickLook, startTempMysql, steppedReplay, type RequestSpec, type SteppedOptions, type SteppedResult, type TempMysql } from '../../src/bind/index.ts'
import { cleanUp, copy, languages, type Language } from './setup.ts'
import { exportMap } from './shopMap.ts'

const skip = languages.php.skip
let my: TempMysql
before(async () => { if (!skip) my = await startTempMysql({ parent: process.env.PATHSTORM_TEST_DIR }) })
after(async () => { await my?.stop(); cleanUp() })
type Change = [string, string, string]

type S = { stock: number; ann: string; bob: string; A: string; B: string }
/** Two requests in two parts each, and both can die in the middle. `lock`: looking waits for the other request. */
const shopParts = (lock: boolean, deaths = true) => exportMap({ stock: 1, ann: 'none', bob: 'none', A: 'idle', B: 'idle' } satisfies S,
  ([['A', 'B', 'ann'], ['B', 'A', 'bob']] as const).flatMap(([me, other, who]): [string, (s: S) => S | null][] => [
    [`look_${who}`, (s) => (s[me] !== 'idle' || (lock && s[other] === 'saw') ? null : { ...s, [me]: s.stock > 0 && s[who] === 'none' ? 'saw' : 'over' })],
    [`take_${who}`, (s) => (s[me] !== 'saw' ? null : { ...s, [me]: 'over', stock: s.stock - 1, [who]: 'paid' })],
    ...(deaths ? [[`dies_${who}`, (s: S) => (s[me] !== 'saw' ? null : { ...s, [me]: 'over' })] as [string, (s: S) => S | null]] : []),
  ])).join('\n')
const request = (who: string, me: string, until: RequestSpec['parts'][0]['until'] = { before: '^\\s*update items' }): RequestSpec =>
  ({ call: `buy_${who}`, when: { [me]: 'idle' }, dies: `dies_${who}`, parts: [{ step: `look_${who}`, until }, { step: `take_${who}` }] })
const settings = (l: Language, twin: 'old' | 'fixed', lock: boolean, changes: Change[] = []): SteppedOptions => ({
  driver: copy(l, twin, changes), transitions: shopParts(lock), db: my.db, maxMs: 30_000,
  requests: { ann: request('ann', 'A'), bob: request('bob', 'B') }, notObserved: ['A', 'B'],
})
const kinds = (r: SteppedResult) => r.differences.map((d) => `${d.kind} ${d.step}`).sort()

for (const l of Object.keys(languages) as Language[]) {
  test(`${l}: every interleaving, wait and death of the correct twin agrees with the map`, { skip: languages[l].skip || skip }, async () => {
    const r = await steppedReplay(settings(l, 'fixed', true))
    assert.equal(r.outcome, 'match', JSON.stringify(r))
    assert.equal(r.binding.state, 'BOUND_RACE')
    assert.equal(r.tamperCheck, 'caught')
    assert.ok(r.checkedBy.waited > 0 && r.checkedBy.crashes > 0 && r.checkedBy.whileAnotherWasHeld > 0)
    assert.deepEqual([r.steps.missing, r.pairs.missing], [[], []])
    assert.equal(r.binding.checked + r.notDriven.reduce((n, x) => n + x.transitions, 0), r.binding.total, 'nothing disappears')
    assert.ok(!r.notDriven.some((x) => /time given/.test(x.reason)))
  })
  test(`${l}: the faulty twin follows a map without the lock into the bug`, { skip: languages[l].skip || skip }, async () => {
    const r = await steppedReplay({ ...settings(l, 'old', false), bugPaths: { oversold: ['look_ann', 'look_bob', 'take_ann', 'take_bob'] } })
    assert.equal(r.outcome, 'match', JSON.stringify(r))
    assert.deepEqual([r.bugPaths[0]!.reached, r.bugPaths[0]!.end], [true, { stock: -1, ann: 'paid', bob: 'paid' }])
  })
  test(`${l}: a map that claims a lock the code lacks is contradicted, and the other way round`, { skip: languages[l].skip || skip }, async () => {
    const claims = await steppedReplay(settings(l, 'old', true))
    assert.deepEqual([claims.outcome, claims.binding.state, kinds(claims)], ['difference', 'UNBOUND', ['code-does-it look_ann', 'code-does-it look_bob']])
    assert.deepEqual(claims.differences.map((d) => d.path.length), [1, 1])
    const lacks = await steppedReplay({ ...settings(l, 'fixed', false), bugPaths: { oversold: ['look_ann', 'look_bob', 'take_ann', 'take_bob'] } })
    assert.deepEqual([lacks.outcome, kinds(lacks)], ['difference', ['code-waits look_ann', 'code-waits look_bob']])
    assert.equal(lacks.bugPaths[0]!.reached, false, 'the bug path cannot be walked in the correct code')
    assert.match(lacks.bugPaths[0]!.reason!, /code-waits/)
  })
}

test('a death that leaves half of the work behind is seen', { skip }, async () => {
  // No transaction, and the stock is taken before the hold.
  const r = await steppedReplay({
    ...settings('php', 'old', false, [['shop.php', '$db->beginTransaction();\n    $stock', '$stock'], ['shop.php', "        $db->rollBack();\n        return false;\n    }\n    $db->exec('UPDATE items", "        return false;\n    }\n    $db->exec('UPDATE items"],
      ['shop.php', "->execute([$customer]);\n    $db->commit();\n    return true;\n}\n\nfunction cancel", "->execute([$customer]);\n    return true;\n}\n\nfunction cancel"]]),
    requests: { ann: request('ann', 'A', { before: "^\\s*update orders set status = 'paid'" }), bob: request('bob', 'B', { before: "^\\s*update orders set status = 'paid'" }) },
  })
  assert.equal(r.outcome, 'difference', JSON.stringify(r))
  assert.deepEqual(r.differences[0]!.differs, ['stock'])
})

test('a wait that the database cannot confirm is not counted as a refusal', { skip }, async () => {
  const lock: Change = ['shop.php', '    $db->beginTransaction();\n    $stock', "    static $f; $f = fopen(__DIR__ . '/lock', 'c'); flock($f, LOCK_EX);\n    $db->beginTransaction();\n    $stock"]
  const r = await steppedReplay({ ...settings('php', 'old', true, [lock]), maxMs: 15_000 })
  assert.equal(r.checkedBy.waited, 0)
  assert.equal(r.binding.state === 'BOUND_RACE', false)
  assert.ok(r.notDriven.some((x) => /database knows no reason/.test(x.reason)), JSON.stringify(r))
})

test('what was not reached in time is said and not counted', { skip }, async () => {
  const r = await steppedReplay({ ...settings('php', 'fixed', true), maxMs: 1 })
  assert.equal(r.binding.state, 'UNBOUND')
  assert.ok(r.notDriven.some((x) => /not reached in the time given/.test(x.reason)))
})

test('settings that do not fit the map are refused', { skip }, async () => {
  const good = settings('php', 'fixed', true)
  assert.notEqual((await steppedReplay({ ...good, maxMs: 1, notObserved: ['A', 'B', 'A', 'B', 'A'] })).outcome, 'invalid', 'a name given twice hides one value')
  const bad: Partial<SteppedOptions>[] = [
    { skip: ['fly'] }, { notObserved: ['C'] }, { notObserved: ['A', 'B', 'stock', 'ann', 'bob'] }, { skip: ['look_ann'] },
    { requests: { ...good.requests, ann: { parts: [{ step: 'look_ann' }, { step: 'take_ann' }] } } },
    { requests: { ann: request('ann', 'A') } },
  ]
  for (const b of bad) { const r = await steppedReplay({ ...good, ...b }); assert.equal(r.outcome, 'invalid', JSON.stringify(b)); assert.ok(r.reason) }
})

test('the binding grants no more than the runs showed', { skip }, async () => {
  const o = settings('php', 'fixed', true), result = await steppedReplay(o)
  const b = bindingOf({ stepped: { options: o, result } })
  assert.deepEqual([b.state, b.checked, b.total, b.calls!.ann, b.notObserved], ['BOUND_RACE', result.binding.checked, result.binding.total, 'look_ann, take_ann', ['A', 'B']])
  const race = { result: { outcome: 'green', ending: 'overlapped' } as const, fit: { fits: true, actual: {}, allowed: [] } }
  const replay = { options: {}, result: { outcome: 'match', binding: { state: 'BOUND_SEQUENTIAL', checked: 4, total: 9 }, callsTried: 4, notes: [] } } as any
  assert.equal(bindingOf({ replay }).state, 'BOUND_SEQUENTIAL')
  assert.equal(bindingOf({ replay, races: [race] }).state, 'BOUND_RACE')
  assert.equal(bindingOf({ replay, races: [race, { result: race.result, fit: null }] }).state, 'BOUND_SEQUENTIAL')
  assert.equal(bindingOf({ replay, races: [{ result: { outcome: 'invalid' }, fit: null }] }).state, 'BOUND_SEQUENTIAL')
  assert.equal(bindingOf({ replay, races: [race, { ...race, fit: { ...race.fit, fits: false } }] }).state, 'UNBOUND')
  assert.equal(bindingOf({ races: [race] }).state, 'UNBOUND')
  replay.result.writeLog = { unknown: [{ call: 'buy', write: 'insert audit', statement: null, path: [] }], split: [], neverSeen: [], statements: 1 }
  assert.deepEqual([bindingOf({ replay, races: [race] }).state, bindingOf({ replay }).unmappedWrites], ['BOUND_SEQUENTIAL', ['buy: insert audit']])
})

const way = { oversold: ['look_ann', 'look_bob', 'take_ann', 'take_bob'] }

test('a quick look walks the way of a finding and the named steps, and says what it left out', { skip }, async () => {
  const news: string[] = [], r = await quickLook({ ...settings('php', 'old', false), bugPaths: way, onNews: (n) => news.push(n.kind) }, ['take_bob'])
  assert.equal(r.outcome, 'nothing-seen', JSON.stringify(r))
  assert.equal(r.state, 'QUICK_LOOK_ONLY')
  assert.equal('binding' in r, false, 'nothing in it can be read as a comparison')
  assert.equal(r.paths[0]!.reached, true)
  assert.equal(r.steps[0]!.allowed, 'agrees')
  assert.ok(r.tried > 0 && r.notTried > 0 && r.pairs.notWalked > 0)
  assert.equal(r.tamperCheck, 'caught')
  assert.deepEqual(news, ['path'])
})

test('a quick look sees that the fix closed the way, in the map and in the code', { skip }, async () => {
  const good = await quickLook({ ...settings('php', 'fixed', true), bugPaths: way }, [])
  assert.deepEqual([good.outcome, good.paths[0]!.closed, good.paths[0]!.reached], ['nothing-seen', true, false], JSON.stringify(good))
  const news: string[] = [], bad = await quickLook({ ...settings('php', 'old', true), bugPaths: way, onNews: (n) => news.push(n.kind) }, [])
  assert.deepEqual([bad.outcome, bad.differences[0]!.kind, bad.paths[0]!.closed], ['difference', 'code-does-it', false])
  assert.ok(news.includes('difference'))
})

test('a quick look never calls a part that was not tried fine', { skip }, async () => {
  const late = await quickLook({ ...settings('php', 'old', false), bugPaths: way, maxMs: 1 }, ['take_bob'])
  assert.equal(late.timeUp, true)
  assert.equal(late.outcome === 'incomplete' || late.outcome === 'invalid', true, JSON.stringify(late))
  const skipped = await quickLook({ ...settings('php', 'fixed', true), requests: { bob: request('bob', 'B') }, skip: ['look_ann', 'take_ann', 'dies_ann'] }, ['look_bob', 'take_ann'])
  assert.deepEqual([skipped.outcome, skipped.steps[1]!.allowed], ['incomplete', 'not tried'], JSON.stringify(skipped))
  assert.match((await quickLook(settings('php', 'fixed', true), ['fly'])).reason!, /no step "fly"/)
})

test('slips that only the driver can show are named in one short start', { skip }, async () => {
  const o = settings('php', 'fixed', true), input = { driver: o.driver, transitions: o.transitions, db: my.db, stepped: o }
  assert.deepEqual(await driverProblems(input), [])
  const wrong = await driverProblems({ ...input, stepped: { ...o, notObserved: ['A'], requests: { ...o.requests, ann: { ...o.requests.ann!, call: 'buy_nobody' } } } })
  assert.equal(wrong.length, 2)
  assert.match(wrong[0]!, /no call for: buy_nobody/)
  assert.match(wrong[1]!, /the map holds \[B, ann, bob, stock\]/)
  assert.deepEqual(await driverProblems({ ...input, driver: { ...o.driver, command: ['php', 'nowhere.php'] } }), [], 'the comparison itself reports a driver that does not start')
})
