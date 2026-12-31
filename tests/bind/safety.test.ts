import assert from 'node:assert/strict'
import { test } from 'node:test'
import { assertTemporary, inTempFolder, RefusedDatabase } from '../../src/bind/safety.ts'
import { CommitCounter, writeOf } from '../../src/bind/writeLog.ts'

const server = (datadir: string) => ({ query: async () => [{ datadir, version: '8.4.0' }] })
const db = { host: '127.0.0.1', port: 3306, user: 'root', password: '', database: 'shop_test' }

test('only a data folder in a temp place on this machine counts as temporary', async () => {
  await assert.rejects(assertTemporary(server('/opt/homebrew/var/mysql/'), db), RefusedDatabase)
  await assert.rejects(assertTemporary(server('/tmp/x/'), { ...db, host: 'db.example.com' }), RefusedDatabase)
  await assert.rejects(assertTemporary(server('/var/lib/mysql/'), db, '127.0.0.1:3307/shop_test'), RefusedDatabase)
  await assert.rejects(assertTemporary(server('/tmp/x/'), { ...db, database: 'mysql' }), RefusedDatabase)
  assert.deepEqual(await assertTemporary(server('/tmp/x/'), db), { temporaryServer: true })
  assert.deepEqual(await assertTemporary(server('/var/lib/mysql/'), db, '127.0.0.1:3306/shop_test'), { temporaryServer: false })
  assert.equal(inTempFolder('/tmp/../opt/data'), false)
  assert.equal(inTempFolder('/tmpfoo/data'), false)
})

test('writes are read from statements', () => {
  const cases: [string, string | null][] = [
    ['INSERT INTO `shop`.`Orders` (a) VALUES (1)', 'insert orders'],
    ['insert ignore into orders select * from x', 'insert orders'],
    ['REPLACE INTO orders VALUES (1)', 'insert orders'],
    ['/* tag */ UPDATE items SET a = 1', 'update items'],
    ['-- note\nDELETE FROM carts WHERE id = 1', 'delete carts'],
    ['TRUNCATE TABLE carts', 'delete carts'],
    ['WITH x AS (SELECT 1) UPDATE items SET a = 1', 'update items'],
    ['SELECT * FROM items FOR UPDATE', null],
    ["SELECT 'update items set a = 1'", null],
  ]
  for (const [sql, write] of cases) assert.equal(writeOf(sql), write, sql)
})

test('commits that hold a write are counted per connection', () => {
  const count = (...sql: string[]) => { const c = new CommitCounter(); for (const s of sql) c.add(1, s); return c.commits }
  const w = 'UPDATE items SET a = 1'
  assert.equal(count('BEGIN', w, w, 'COMMIT'), 1)
  assert.equal(count(w, w), 2)
  assert.equal(count('SET AUTOCOMMIT = 0', w, w, 'COMMIT'), 1)
  assert.equal(count('START TRANSACTION', w, 'ROLLBACK'), 0)
  assert.equal(count('START TRANSACTION', w, 'ROLLBACK TO SAVEPOINT a', w, 'COMMIT'), 1)
  assert.equal(count('START TRANSACTION', 'SELECT 1', 'COMMIT'), 0)
})
