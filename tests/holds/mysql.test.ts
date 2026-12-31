/** With MySQL the tool itself holds a request at a statement and reads from the lock tables that the other one waits. */
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { test } from 'node:test'
import { findMysqld } from '../../src/bind/index.ts'
import { holds } from '../../src/holds/index.ts'
import type { HoldsSettings } from '../../src/holds/settings.ts'

test('two requests on a real MySQL: both charge on the old code, the second waits on the new one', { skip: findMysqld() ? false : 'no mysqld program' }, async () => {
  const root = join(import.meta.dirname, 'sql'), hold = { after: '^insert into charges' }
  const settings: HoldsSettings = {
    mustNotHappen: 'charged twice', whyNotOneConstraint: 'for the test', old: 'old', new: 'fixed', command: 'node --disable-warning=ExperimentalWarning test/pay.mjs', carry: ['test'], data: ['charges'],
    writes: [{ id: 'charged', at: 'src/pay.mjs:5', what: 'charge' }], writers: [{ id: 'pay', at: 'src/pay.mjs:1', what: 'button' }], notWriters: {},
    breaking: { id: 'clicks', kind: 'second-writer', at: 'charged', writer: 'pay', steps: ['a charges', 'b pays'], hold }, neighbours: [{ id: 'dies', kind: 'dies', at: 'charged', steps: ['a dies', 'b pays'], hold }],
    notPossible: { twice: 'for the test', expires: 'for the test', exhausted: 'for the test', late: 'for the test', leftover: 'for the test' }, notTried: {}, repeats: 2, timeoutSeconds: 30, mysql: { schema: 'tables.sql' },
  }
  const r = await holds({ settings, root, env: { ...process.env, TEST_MYSQL_CLIENT: pathToFileURL(join(import.meta.dirname, '../../src/bind/mysqlClient.ts')).href } })
  assert.equal(r.breaking.old.kind, 'broken', JSON.stringify(r.breaking)); assert.ok(r.breaking.new.lines.includes('waited b'), JSON.stringify(r.breaking.new)); assert.ok(r.neighbours[0]!.new.lines.includes('killed a SIGKILL'))
  assert.equal(r.verdict, 'held', JSON.stringify(r.reasons))
})
