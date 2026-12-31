import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { replay, startTempMysql, type KnownWrites, type TempMysql } from '../../src/bind/index.ts'
import { MysqlClient } from '../../src/bind/mysqlClient.ts'
import type { MysqlProxy } from '../../src/bind/mysqlProxy.ts'
import { WriteLog } from '../../src/bind/writeLog.ts'
import { cleanUp, copy, languages, type Language } from './setup.ts'
import { exportMap, shopMap, shopSteps } from './shopMap.ts'

const skip = languages.php.skip
let my: TempMysql
before(async () => { if (!skip) my = await startTempMysql({ parent: process.env.PATHSTORM_TEST_DIR }) })
after(async () => { await my?.stop(); cleanUp() })

const both = ['update items', 'update orders']
const known: KnownWrites = { buy_ann: both, buy_bob: both, cancel_ann: both, cancel_bob: both }
type Change = [string, string, string]
const run = (changes: Change[] = [], more: object = {}, lines = shopMap()) =>
  replay({ driver: copy('php', 'fixed', changes), transitions: lines.join('\n'), db: my.db, ...more })
const GUARD: Change = ['shop.php', " AND status = 'paid'\"", '"']

for (const l of Object.keys(languages) as Language[]) {
  test(`${l}: every step in every state agrees, and the write log is clean`, { skip: languages[l].skip || skip }, async () => {
    const r = await replay({ driver: copy(l, 'fixed'), transitions: shopMap().join('\n'), db: my.db, writes: known })
    assert.equal(r.outcome, 'match', r.reason)
    assert.deepEqual(r.binding, { state: 'BOUND_SEQUENTIAL', checked: 32, total: 32 })
    assert.equal(r.tamperCheck, 'caught')
    assert.deepEqual([r.writeLog!.unknown, r.writeLog!.split, r.writeLog!.neverSeen], [[], [], []])
  })
  test(`${l}: a missing guard shows up as a refused step that the code accepts`, { skip: languages[l].skip || skip }, async () => {
    const file = l === 'php' ? 'shop.php' : l === 'python' ? 'shop.py' : 'shop.ts'
    const r = await replay({ driver: copy(l, 'fixed', [[file, " AND status = 'paid'\"", '"']]), transitions: shopMap().join('\n'), db: my.db })
    assert.equal(r.outcome, 'difference', r.reason)
    assert.deepEqual([r.difference!.path, r.difference!.step], [[], 'cancel_ann'])
    assert.equal(r.difference!.actual.accepted, true)
    assert.deepEqual(r.difference!.actual.state, { stock: 2, ann: 'cancelled', bob: 'none' })
    assert.equal(r.binding.state, 'UNBOUND')
  })
}

test('the race bug alone is invisible to sequential replay', { skip }, async () => {
  const r = await replay({ driver: copy('php', 'old'), transitions: shopMap().join('\n'), db: my.db })
  assert.equal(r.outcome, 'match')
})

test('a difference deeper in comes with the path to it', { skip }, async () => {
  const r = await run([['shop.php', "$order->fetchColumn() !== 'none'", "$order->fetchColumn() === 'paid'"]])
  assert.equal(r.outcome, 'difference', r.reason)
  assert.deepEqual(r.difference!.path.map((p) => p.step), ['buy_ann', 'cancel_ann'])
  assert.deepEqual([r.difference!.step, r.difference!.needsHistory], ['buy_ann', false])
})

test('a forgotten commit is seen, because another process looks', { skip }, async () => {
  const r = await run([['shop.php', '$db->commit();\n    return true;', 'return true;']])
  assert.equal(r.outcome, 'difference', r.reason)
})

test('state that the map does not hold is reported as needing history', { skip }, async () => {
  // The shop closes after one refused request; the map knows nothing of that.
  const r = await run([
    ['shop.php', '        $db->rollBack();\n        return false;', "        $db->rollBack();\n        $db->exec(\"INSERT INTO audit (note) VALUES ('refused')\");\n        return false;"],
    ['shop.php', 'if ($stock < 1', "if ($db->query('SELECT COUNT(*) FROM audit')->fetchColumn() > 0 || $stock < 1"],
  ])
  assert.equal(r.outcome, 'difference', r.reason)
  assert.equal(r.difference!.needsHistory, true)
})

test('a broken driver is caught', { skip }, async (t) => {
  const cases: [string, Change, string][] = [
    ['two steps swapped', ['driver.php', "'buy_ann' => fn () => buy('ann')", "'buy_ann' => fn () => buy('bob')"], 'difference'],
    ['observe never looks', ['driver.php', "'ann' => $orders['ann']", "'ann' => 'none'"], 'difference'],
    ['always says accepted', ['driver.php', "fn () => cancel('ann')", "fn () => cancel('ann') || true"], 'difference'],
    ['forgets a name', ['driver.php', ", 'bob' => $orders['bob']]", ']'], 'invalid'],
    ['has no such step', ['driver.php', "'cancel_bob' =>", "'cancel_rob' =>"], 'invalid'],
    ['answers null', ['driver.php', "fn () => buy('ann')", 'fn () => null'], 'invalid'],
    ['resets to another start', ['driver.php', 'VALUES (1, 1)', 'VALUES (1, 2)'], 'invalid'],
    ['calls a function that is not there', ['driver.php', "fn () => buy('ann')", "fn () => bye('ann')"], 'invalid'],
    ['does not parse', ['shop.php', 'function buy(', 'function buy(('], 'invalid'],
    ['stops half way', ['driver.php', "fn () => buy('ann')", 'fn () => exit(0)'], 'invalid'],
    ['prints on its answer channel', ['driver.php', "fn () => buy('ann')", "function () { echo 'hello'; fwrite(STDOUT, '{\"id\":'); return buy('ann'); }"], 'match'],
  ]
  for (const [name, change, outcome] of cases) {
    await t.test(name, async () => { const r = await run([change]); assert.equal(r.outcome, outcome, JSON.stringify(r)) })
  }
})

test('a tampered record is caught', { skip }, async (t) => {
  const edit = (find: RegExp, put: string) => {
    const lines = shopMap(), at = lines.findIndex((l) => find.test(l))
    assert.ok(at > 0)
    return lines.map((l, i) => (i === at ? l.replace(find, put) : l))
  }
  const cases: [string, string[], string][] = [
    ['a wrong result', edit(/("from":\{"stock":0,"ann":"paid","bob":"cancelled"\},"step":"cancel_ann","accepted":true,"to":)\{.*?\}/, '$1{"stock":1,"ann":"none","bob":"cancelled"}'), 'difference'],
    ['a result nobody knows', edit(/"accepted":true,"to":\{"stock":0,"ann":"paid","bob":"none"\}/, '"accepted":true,"to":{"stock":7,"ann":"paid","bob":"none"}'), 'invalid'],
    ['refused turned into accepted', edit(/"step":"cancel_ann","accepted":false/, '"step":"cancel_ann","accepted":true'), 'difference'],
    ['a line removed', shopMap().filter((_, i) => i !== 5), 'invalid'],
    ['a line removed and the count fixed', shopMap().filter((_, i) => i !== 5).map((l) => l.replace('"transitions":32', '"transitions":31')), 'invalid'],
    ['the end cut off', shopMap().slice(0, -1), 'invalid'],
    ['refused but changed', edit(/"accepted":true/, '"accepted":false'), 'invalid'],
  ]
  for (const [name, lines, outcome] of cases) {
    await t.test(name, async () => { const r = await run([], {}, lines); assert.equal(r.outcome, outcome, r.reason); assert.equal(r.binding.state, 'UNBOUND') })
  }
})

test('a request made of several map steps is driven as one call', { skip }, async () => {
  type S = { stock: number; ann: string; bob: string; at: string }
  const steps = (['ann', 'bob'] as const).flatMap((who): [string, (s: S) => S | null][] => [
    [`look_${who}`, (s) => (s.at === '' && s.stock > 0 && s[who] === 'none' ? { ...s, at: who } : null)],
    [`take_${who}`, (s) => (s.at === who ? { ...s, at: '', stock: s.stock - 1, [who]: 'paid' } : null)],
    [`cancel_${who}`, (s) => (s.at === '' && s[who] === 'paid' ? { ...s, stock: s.stock + 1, [who]: 'cancelled' } : null)],
  ])
  const lines = exportMap({ stock: 1, ann: 'none', bob: 'none', at: '' }, steps, { hidden: ['at'] })
  const calls = { buy_ann: ['look_ann', 'take_ann'], buy_bob: ['look_bob', 'take_bob'] }
  const r = await run([], { calls }, lines)
  assert.equal(r.outcome, 'match', r.reason)
  assert.ok(r.binding.checked < r.binding.total, 'states in the middle of a request are not counted as checked')
  assert.match(r.notes.join(), /did not occur with one request at a time/)
})

test('a request map with places in the code, a crash and a repeat', { skip }, async () => {
  type S = { stock: number; ann: string; bob: string; A: string }
  const steps: [string, (s: S) => S | null][] = [
    ['look', (s) => (s.A !== 'idle' ? null : { ...s, A: s.stock > 0 && s.ann === 'none' ? 'saw' : 'refused' })],
    ['take', (s) => (s.A !== 'saw' ? null : { ...s, A: 'done', stock: s.stock - 1, ann: 'paid' })],
    ['dies', (s) => (s.A !== 'saw' ? null : { ...s, A: 'dead' })],
    ['again', (s) => (s.A === 'idle' || s.A === 'saw' ? null : { ...s, A: 'idle' })],
    ['cancel_ann', (s) => (s.ann !== 'paid' ? null : { ...s, ann: 'cancelled', stock: s.stock + 1 })],
  ]
  const lines = exportMap({ stock: 1, ann: 'none', bob: 'none', A: 'idle' }, steps)
  const how = { calls: { buy_ann: { steps: ['look', 'take'], when: { A: 'idle' } }, cancel_ann: { steps: ['cancel_ann'] }, again: ['again'] }, skip: ['dies'], notObserved: ['A'] }
  // "again" is only the map's bookkeeping: the client is ready to send once more.
  const again: Change = ['driver.php', "'buy_bob' =>", "'again' => fn () => true, 'buy_bob' =>"]
  const bare = await run([again], { ...how, calls: { ...how.calls, again: { steps: ['again'], when: { A: 'done' } } } }, lines)
  assert.equal(bare.outcome, 'match', bare.reason)
  assert.ok(bare.binding.checked < bare.binding.total)
  assert.match(bare.notes.join('\n'), /not compared: A\nnot driven: dies/)
  const wrong = await run([again, GUARD], { ...how, calls: { ...how.calls, again: { steps: ['again'], when: { A: 'done' } } } }, lines)
  assert.equal(wrong.outcome, 'difference', wrong.reason)
})

test('steps past the edge of the map are not tried', { skip }, async () => {
  const lines = shopMap().map((l) => l.replace(/("from":\{"stock":1,"ann":"none","bob":"none"\},"step":"cancel_ann","accepted":false.*)\}$/, '$1,"bound":"orders"}'))
  // The guard is missing in the code, but only the tried steps may say so.
  const ok = await run([], {}, lines)
  assert.deepEqual([ok.outcome, ok.binding.checked, ok.binding.total], ['match', 31, 31], ok.reason)
  assert.match(ok.notes.join(), /1 step\(s\) lie past the edge/)
  const r = await run([GUARD], {}, lines)
  assert.notDeepEqual([r.difference!.path, r.difference!.step], [[], 'cancel_ann'])
})

test('the write log finds writes the map lacks', { skip }, async (t) => {
  const log = async (changes: Change[], writes = known) => {
    const r = await run(changes, { writes })
    assert.equal(r.outcome, 'match', r.reason)
    return r.writeLog!
  }
  const UPDATE = "    $db->exec('UPDATE items SET stock = stock - 1 WHERE id = 1');"
  await t.test('an extra insert', async () => {
    const w = await log([['shop.php', UPDATE, `${UPDATE}\n    $db->exec("INSERT INTO audit (note) VALUES ('sold')");`]])
    assert.deepEqual(w.unknown.map((u) => [u.call, u.write, u.path]), [['buy_ann', 'insert audit', ['buy_ann']], ['buy_bob', 'insert audit', ['buy_ann', 'cancel_ann', 'buy_bob']]])
  })
  const AFTER = '// more setup'
  await t.test('a write made by a trigger, without calling it a second commit', async () => {
    const w = await log([['driver.php', AFTER, "$db->exec(\"CREATE TRIGGER t AFTER UPDATE ON orders FOR EACH ROW INSERT INTO audit (note) VALUES ('t')\");"]])
    assert.deepEqual(w.unknown.map((u) => u.write), Array(4).fill('insert audit'))
    assert.deepEqual(w.split, [])
  })
  await t.test('a second table changed by one statement', async () => {
    const w = await log([['driver.php', AFTER, "$db->exec(\"INSERT INTO audit VALUES (1, 'x')\");"],
      ['shop.php', 'UPDATE items SET stock = stock - 1 WHERE id = 1', "UPDATE items JOIN audit SET stock = stock - 1, note = CONCAT(note, 1) WHERE items.id = 1"]])
    assert.deepEqual(w.unknown.map((u) => [u.call, u.write, u.statement]), [['buy_ann', 'change audit', null], ['buy_bob', 'change audit', null]])
  })
  await t.test('rows deleted by a cascading foreign key', async () => {
    const w = await log([['driver.php', AFTER, "$db->exec('CREATE TABLE kids (n INT, FOREIGN KEY (n) REFERENCES audit (id) ON DELETE CASCADE)'); $db->exec(\"INSERT INTO audit VALUES (1, 'x')\"); $db->exec('INSERT INTO kids VALUES (1)');"],
      ['shop.php', UPDATE, `${UPDATE}\n    $db->exec('DELETE FROM audit');`]])
    assert.deepEqual([...new Set(w.unknown.map((u) => u.write))], ['delete audit', 'change kids'])
  })
  await t.test('one map step that is two commits', async () => {
    const w = await log([['shop.php', UPDATE, `${UPDATE}\n    $db->commit(); $db->beginTransaction();`]])
    assert.deepEqual(w.split.map((s) => [s.call, s.commits, s.mapSteps]), [['buy_ann', 2, 1], ['buy_bob', 2, 1]])
  })
  await t.test('a map write the code never makes', async () => {
    const w = await log([], { ...known, buy_ann: [...both, 'insert invoices'] })
    assert.deepEqual(w.neverSeen, ['buy_ann: insert invoices'])
  })
})

test('the write log sees each statement exactly once, also when the log table is changed for an empty one', { skip }, async () => {
  const code = await MysqlClient.open(my.db), admin = await MysqlClient.open(my.db), log = new WriteLog(admin, {})
  try {
    await code.query('CREATE TABLE seen_once (n INT)')
    const [me] = await code.query('SELECT CONNECTION_ID() AS id'), proxy = { connections: [Number(me!.id)], sent: [] } as unknown as MysqlProxy
    await log.start(true)
    await log.skip(proxy)
    for (let n = 1; n <= 65; n++) {
      await code.query(`INSERT INTO seen_once VALUES (${n})`)
      await log.after(`call_${n}`, [], [], proxy)
    }
    const r = log.report([])
    assert.equal(r.statements, 65)
    assert.deepEqual(r.unknown.map((u) => [u.call, u.statement]), Array.from({ length: 65 }, (_, i) => [`call_${i + 1}`, `INSERT INTO seen_once VALUES (${i + 1})`]))
    const [rows] = await admin.query('SELECT COUNT(*) AS n FROM mysql.general_log')
    assert.ok(Number(rows!.n) < 40, 'the log stays short')
  } finally { await log.stop(); await code.query('DROP TABLE IF EXISTS seen_once'); code.close(); admin.close() }
})

test('a database that does not look safe is refused before reset', { skip }, async (t) => {
  await t.test('driver that ignores the database it was given', async () => {
    const r = await run([['driver.php', "fn (string $q) => db()->query($q)->fetchAll()", 'fn (string $q) => null']])
    assert.equal(r.outcome, 'invalid')
    assert.match(r.reason!, /did not use the database it was given/)
  })
  await t.test('system database', async () => {
    const r = await run([], { db: { ...my.db, database: 'mysql' } })
    assert.match(r.reason!, /name a database made for tests/)
  })
  await t.test('database that is not there', async () => {
    const r = await run([], { db: { ...my.db, port: 1 } })
    assert.equal(r.outcome, 'invalid')
  })
})

test('a project without a database can be replayed too', async () => {
  const { writeFileSync } = await import('node:fs')
  const driver = copy('ts', 'fixed')
  writeFileSync(`${driver.cwd}/driver.ts`, `import { drive } from './pathstorm.ts'
let s = { stock: 1, ann: 'none', bob: 'none' } as Record<string, any>
const buy = (w: string) => () => { if (s.stock < 1 || s[w] !== 'none') return false; s.stock--; s[w] = 'paid'; return true }
const cancel = (w: string) => () => { if (s[w] !== 'paid') return false; s.stock++; s[w] = 'cancelled'; return true }
await drive({ reset: () => { s = { stock: 1, ann: 'none', bob: 'none' } }, observe: () => s,
  steps: { buy_ann: buy('ann'), buy_bob: buy('bob'), cancel_ann: cancel('ann'), cancel_bob: cancel('bob') } })`)
  const r = await replay({ driver, transitions: exportMap({ stock: 1, ann: 'none', bob: 'none' }, shopSteps).join('\n') })
  assert.equal(r.outcome, 'match', r.reason)
  const twice = await replay({ driver, transitions: exportMap({ stock: 1, ann: 'none', bob: 'none' }, shopSteps).join('\n'), notObserved: ['stock', 'stock', 'stock'] })
  assert.notEqual(twice.reason, 'nothing is left to compare', 'a name given twice hides one value')
})
