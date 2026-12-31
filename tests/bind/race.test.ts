import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { Bench, everyStatement, oneAtATime, parseTransitions, race, raceFitsMap, startTempMysql, type RaceSpec, type TempMysql } from '../../src/bind/index.ts'
import { cleanUp, copy, languages, lastItem, type Language } from './setup.ts'
import { exportMap } from './shopMap.ts'

const skip = languages.php.skip
let my: TempMysql, bench: Bench
before(async () => { if (!skip) { my = await startTempMysql({ parent: process.env.PATHSTORM_TEST_DIR }); bench = await Bench.open(my.db) } })
after(async () => { await bench?.close(); await my?.stop(); cleanUp() })
type Change = [string, string, string]

for (const l of Object.keys(languages) as Language[]) {
  test(`${l}: 20 paused races are red on the faulty twin and green on the correct one`, { skip: languages[l].skip || skip }, async () => {
    const old = copy(l, 'old'), fixed = copy(l, 'fixed')
    for (let i = 0; i < 20; i++) {
      const bad = await race(bench, old, lastItem), good = await race(bench, fixed, lastItem)
      assert.deepEqual([bad.outcome, bad.ending, bad.end], ['red', 'overlapped', { stock: -1, ann: 'paid', bob: 'paid' }], JSON.stringify(bad))
      assert.deepEqual([good.outcome, good.ending, good.end], ['green', 'waited-for-lock', { stock: 0, ann: 'paid', bob: 'none' }], JSON.stringify(good))
    }
    for (const order of ['ab', 'ba'] as const) assert.equal((await oneAtATime(bench, old, lastItem, order)).outcome, 'green')
  })
}

test('holding after a statement and at a marker work as well', { skip }, async () => {
  const r = await race(bench, copy('php', 'old'), { ...lastItem, holdA: { after: '^select status' } })
  assert.equal(r.outcome, 'red', JSON.stringify(r))
  const marked = copy('php', 'old', [['shop.php', "    $db->exec('UPDATE items SET stock = stock - 1", "    pathstorm_point('looked');\n    $db->exec('UPDATE items SET stock = stock - 1"]])
  const m = await race(bench, marked, { ...lastItem, holdA: { marker: 'looked' } })
  assert.deepEqual([m.outcome, m.heldAt], ['red', 'marker looked'], JSON.stringify(m))
})

test('a race result is compared with what the map allows', { skip }, async () => {
  type S = { stock: number; ann: string; bob: string; A: string; B: string }
  const start: S = { stock: 1, ann: 'none', bob: 'none', A: 'idle', B: 'idle' }
  const shop = (lock: boolean) => parseTransitions(exportMap(start, ([['A', 'B', 'ann'], ['B', 'A', 'bob']] as const).flatMap(([me, other, who]): [string, (s: S) => S | null][] => [
    [`look_${who}`, (s) => (s[me] !== 'idle' || (lock && s[other] === 'saw') ? null : { ...s, [me]: s.stock > 0 ? 'saw' : 'refused' })],
    [`take_${who}`, (s) => (s[me] !== 'saw' ? null : { ...s, [me]: 'done', stock: s.stock - 1, [who]: 'paid' })],
  ])).join('\n'))
  const calls = [['look_ann', 'take_ann'], ['look_bob', 'take_bob'], ['A', 'B']] as const
  const fit = (lock: boolean, r: Awaited<ReturnType<typeof race>>) => raceFitsMap(shop(lock), [...calls[0]], [...calls[1]], r, [...calls[2]])
  const bad = await race(bench, copy('php', 'old'), lastItem), good = await race(bench, copy('php', 'fixed'), lastItem)
  assert.equal(fit(false, bad).fits, true, 'the map without a lock knows the bug')
  assert.equal(fit(true, bad).fits, false, 'a map that claims a lock the code does not have is wrong')
  assert.equal(fit(true, good).fits, true)
  assert.equal(fit(true, good).allowed.length, 2)
})

test('markers work in Python and TypeScript', { skip: languages.python.skip || languages.ts.skip || skip }, async () => {
  const py = copy('python', 'old', [['shop.py', '        cur.execute("UPDATE items SET stock = stock - 1', '        point("looked")\n        cur.execute("UPDATE items SET stock = stock - 1'], ['shop.py', 'import pymysql', 'import pymysql\nfrom pathstorm_driver import point']])
  const ts = copy('ts', 'old', [['shop.ts', "  await con.execute('UPDATE items SET stock = stock - 1", "  await point('looked')\n  await con.execute('UPDATE items SET stock = stock - 1"], ['shop.ts', "import { createRequire } from 'node:module'", "import { createRequire } from 'node:module'\nimport { point } from './pathstorm.ts'"]])
  for (const d of [py, ts]) {
    const r = await race(bench, d, { ...lastItem, holdA: { marker: 'looked' } })
    assert.equal(r.outcome, 'red', JSON.stringify(r))
  }
})

test('a point that is never reached is not evidence', { skip }, async () => {
  const r = await race(bench, copy('php', 'old'), { ...lastItem, holdA: { before: 'update wallets' } })
  assert.equal(r.outcome, 'invalid')
  assert.match(r.reason!, /without reaching the point/)
})

test('the correct twin stays green when held before each of its statements', { skip }, async () => {
  const held = await everyStatement(bench, copy('php', 'fixed'), lastItem)
  assert.ok(held.length >= 6, JSON.stringify(held.map((h) => h.at)))
  for (const { at, result } of held) assert.equal(result.outcome, 'green', `${at}: ${JSON.stringify(result)}`)
})

// Two requests that lock the same two things in opposite order, or never come back.
const BODY: Change = ['driver.php', "'buy_ann' => fn () => buy('ann'), 'buy_bob' => fn () => buy('bob')", '']
const pair = (ann: string, bob: string): Change[] => [[BODY[0], BODY[1], `'buy_ann' => function () { $db = db(); ${ann} return true; }, 'buy_bob' => function () { $db = db(); ${bob} return true; }`]]
const lockItem = "$db->exec('UPDATE items SET stock = stock WHERE id = 1');", lockOrder = "$db->exec(\"UPDATE orders SET status = 'none' WHERE customer = 'ann'\");"
// "stock = stock" changes nothing but still takes the row lock.
const quick = { ...lastItem, patienceMs: 2500, rule: { id: 'r', text: 'stock is never negative', holds: [{ left: { name: 'stock' }, op: '>=', right: { value: 0 } }] } } as RaceSpec

test('a deadlock is named as one, not as a rule break', { skip }, async () => {
  const d = copy('php', 'fixed', pair(`$db->beginTransaction(); ${lockItem} ${lockOrder} $db->commit();`, `$db->beginTransaction(); ${lockOrder} ${lockItem} $db->commit();`))
  const r = await race(bench, d, { ...quick, holdA: { before: '^update orders' }, holdB: { before: '^update items' } })
  assert.deepEqual([r.outcome, r.ending], ['invalid', 'deadlock'], JSON.stringify(r))
})

test('a deadlock that the code hides is still counted', { skip }, async () => {
  const retry = (first: string, second: string) => `for (;;) { try { $db->beginTransaction(); ${first} ${second} $db->commit(); break; } catch (PDOException $e) { if ($db->inTransaction()) $db->rollBack(); } }`
  const d = copy('php', 'fixed', pair(retry(lockItem, lockOrder), retry(lockOrder, lockItem)))
  const r = await race(bench, d, { ...quick, holdA: { before: '^update orders' }, holdB: { before: '^update items' } })
  assert.equal(r.ending, 'deadlock', JSON.stringify(r))
  assert.deepEqual([r.a, r.b], [{ accepted: true }, { accepted: true }])
})

test('a circle through a named lock, which the database never ends, is a deadlock', { skip }, async () => {
  const name = "$db->query(\"SELECT GET_LOCK('shop', 60)\")->fetchAll();"
  const d = copy('php', 'fixed', pair(`$db->beginTransaction(); ${lockItem} ${name} $db->commit();`, `${name} $db->beginTransaction(); ${lockItem} $db->commit();`))
  const r = await race(bench, d, { ...quick, holdA: { before: 'get_lock' }, holdB: { before: '^update items' } })
  assert.deepEqual([r.outcome, r.ending], ['invalid', 'deadlock'], JSON.stringify(r))
})

test('waiting for a named lock is waiting', { skip }, async () => {
  const body = `$db->query("SELECT GET_LOCK('shop', 60)")->fetchAll(); ${lockItem}`
  const r = await race(bench, copy('php', 'fixed', pair(body, body)), { ...quick, holdA: { before: '^update items' } })
  assert.deepEqual([r.outcome, r.ending], ['green', 'waited-for-lock'], JSON.stringify(r))
})

test('waiting for a file lock is told apart from a hang', { skip }, async () => {
  const body = `$f = fopen(__DIR__ . '/lock', 'c'); flock($f, LOCK_EX); ${lockItem}`
  const r = await race(bench, copy('php', 'fixed', pair(body, body)), { ...quick, holdA: { before: '^update items' } })
  assert.deepEqual([r.outcome, r.ending], ['green', 'waited-outside-database'], JSON.stringify(r))
})

test('a request that never comes back is a hang', { skip }, async () => {
  const r = await race(bench, copy('php', 'fixed', pair(lockItem, `${lockItem} while (true) usleep(10000);`)), { ...quick, holdA: { before: '^update items' } })
  assert.deepEqual([r.outcome, r.ending], ['invalid', 'hang'], JSON.stringify(r))
})

test('a slow query is neither a lock wait nor a hang', { skip }, async () => {
  const r = await race(bench, copy('php', 'fixed', pair(lockItem, "$db->query('SELECT SLEEP(30)')->fetchAll();")), { ...quick, holdA: { before: '^update items' } })
  assert.equal(r.outcome, 'invalid')
  assert.match(r.reason!, /still runs a query, not a lock wait/)
})

test('a lock that is never given back is reported as a lock wait', { skip }, async () => {
  // ann answers but keeps her transaction open, so bob can never go on.
  const d = copy('php', 'fixed', pair(`global $keep; $keep = $db; $db->beginTransaction(); ${lockItem}`, lockItem))
  const r = await race(bench, d, { ...quick, holdA: { after: '^update items' } })
  assert.equal(r.outcome, 'invalid')
  assert.match(r.reason!, /"buy_bob" still waits for a lock \(row lock on items\)/)
})
