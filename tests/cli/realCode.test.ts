/** `bind` from the command line with nothing faked: engine, exported map, project code and a temporary MySQL server. */
import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdirSync } from 'node:fs'
import { test } from 'node:test'
import { findMysqld } from '../../src/bind/index.ts'
import { findEngine } from '../../src/engine/index.ts'
import { exportMap, shopSteps } from '../bind/shopMap.ts'
import { languages } from '../bind/setup.ts'
import { agreed, join, project, readFileSync, root, writeFileSync, type Bench } from './helpers.ts'

const skip = !await findEngine() ? 'the engine is not installed' : !findMysqld() ? 'no mysqld here' : false
const put = (b: Bench, from: string, to: string, edit: (s: string) => string = (s) => s) => { mkdirSync(join(b.dir, to, '..'), { recursive: true }); const text = edit(readFileSync(join(root, from), 'utf8')); writeFileSync(join(b.dir, to), text) }

const part = (slot: string, S: string) => ({ when: { [`request ${S}`]: 'Idle' }, parts: [{ step: `${slot}_read`, until: { before: 'update coupons' } }, { step: `${slot}_write` }] })
function coupon(edit?: (s: string) => string): Bench {
  const b = project({}, true)
  for (const f of ['coupon.php', 'driver.php']) put(b, `tests/bind/coupon/${f}`, `code/${f}`, f === 'coupon.php' ? edit : undefined)
  put(b, 'src/bind/drivers/pathstorm.php', 'code/pathstorm.php')
  writeFileSync(join(b.map, 'bind.json'), JSON.stringify({
    driver: { command: ['php', 'driver.php'], cwd: 'code' }, database: 'temporary',
    stepped: { requests: { redeem_a: { ...part('a', 'A'), dies: 'a_dies' }, redeem_b: part('b', 'B') }, nothingToDo: ['a_again'], skip: ['reset'], notObserved: ['request A', 'request B', 'A sent again'], maxMs: 30_000 },
  }))
  return b
}

test('stepped: overlapping requests on PHP and MySQL agree with the explored map', { skip }, async () => {
  const b = coupon()
  await agreed(b)
  assert.equal((await b.cli('explore', 'coupon')).code, 0)
  const r = await b.cli('bind', 'coupon', '--json')
  assert.equal(r.json.binding.state, 'BOUND_RACE', r.out)
  assert.equal(r.code, 0)
  assert.ok(r.json.binding.checked > 0 && r.json.binding.checked < r.json.binding.total)
  assert.equal(r.json.tamperCheck, 'caught')
  assert.deepEqual(r.json.binding.skip, ['reset', 'a_again'])
  const text = (await b.cli('report')).out
  for (const p of ['TIED, OVERLAPPING REQUESTS TOO', `(${r.json.binding.checked}/${r.json.binding.total})`, 'steps not driven: reset; a_again', 'the writes of the code were not compared']) assert.ok(text.includes(p), `${p}\n${text}`)
})

test('bind --quick stays apart from a comparison, in the report and in the exit code', { skip }, async () => {
  const b = coupon()
  await agreed(b)
  const found = await b.cli('explore', 'coupon', '--quick', '--json')
  assert.equal(found.code, 0)
  assert.ok(found.json.notCovered.some((n: string) => n.includes('were not switched off')))
  assert.match((await b.cli('bind', 'coupon', '--quick')).err, /Name the steps that changed/)
  assert.match((await b.cli('bind', 'coupon', '--steps', 'a_write')).err, /goes with --quick/)
  const r = await b.cli('bind', 'coupon', '--quick', '--steps', 'a_write', '--json')
  assert.deepEqual([r.code, r.json.state, r.json.steps[0].allowed], [4, 'QUICK_LOOK_ONLY', 'agrees'], r.out)
  assert.ok(r.json.took.total > 0 && r.json.notTried > 0)
  assert.equal(existsSync(join(b.dir, '.pathstorm/runs', r.json.runId, 'binding.json')), false)
  assert.ok((await b.cli('report')).out.includes('NOT TIED TO THE CODE'))
  assert.match((await b.cli('bind', 'coupon', '--quick', '--steps', 'a_write')).out, /^QUICK LOOK[\s\S]*This is no comparison[\s\S]*NOT TRIED: \d+ of \d+ transitions[\s\S]*Time: /)
})

test('stepped: code without the lock contradicts the map that claims it', { skip }, async () => {
  const b = coupon((s) => { assert.ok(s.includes(' FOR UPDATE')); return s.replace(' FOR UPDATE', '') })
  await agreed(b)
  await b.cli('explore', 'coupon')
  const r = await b.cli('bind', 'coupon', '--json')
  assert.deepEqual([r.code, r.json.binding.state, r.json.difference.kind], [1, 'UNBOUND', 'code-does-it'])
})

test('bind names every slip in the stepped settings before anything runs', async () => {
  const b = project()
  b.edit((d) => { d.steps = shopSteps.map(([id]) => ({ id, label: id, actor: 'staff', kind: 'normal' as const, refs: [] })); for (const r of d.rules) { r.allowed = ['buy_ann']; r.forbidden = ['buy_bob'] } })
  b.engine.exportTransitions = async () => exportMap({ stock: 1, ann: 'none', bob: 'none' }, shopSteps)
  // The command would leave a trace if it were started.
  const requests = { one: { parts: [{ step: 'buy_ann' }] }, two: { parts: [{ step: 'buy_ann' }] }, three: { parts: [{ step: 'nowhere' }] }, four: { parts: [] } }
  writeFileSync(join(b.map, 'bind.json'), JSON.stringify({ driver: { command: ['touch', 'started'] }, database: 'temporary', calls: {}, stepped: { requests } }))
  await agreed(b)
  await b.cli('explore', 'coupon')
  const r = await b.cli('bind', 'coupon'), said = r.out + r.err
  for (const part of ['step "buy_ann" is named more than once', 'unknown step "nowhere"', 'request "four" has no parts']) assert.ok(said.includes(part), said)
  assert.equal(existsSync(join(b.dir, 'started')), false)
})

test('write log: a write the map lacks is named, and takes the race state away', { skip }, async () => {
  const UPDATE = "    $db->exec('UPDATE items SET stock = stock - 1 WHERE id = 1');"
  for (const [edit, state, writes] of [[(s: string) => s, 'BOUND_RACE', []], [(s: string) => { assert.ok(s.includes(UPDATE)); return s.replaceAll(UPDATE, `${UPDATE}\n    $db->exec("INSERT INTO audit (note) VALUES ('sold')");`) }, 'BOUND_SEQUENTIAL', ['buy_ann: insert audit', 'buy_bob: insert audit']]] as const) {
    const b = project()
    b.edit((d) => { d.steps = shopSteps.map(([id]) => ({ id, label: id, actor: 'staff', kind: 'normal' as const, refs: [], writes: id.startsWith('buy') ? ['update items', 'insert orders', 'update orders'] : ['update orders', 'update items'] })); for (const r of d.rules) { r.allowed = ['buy_ann']; r.forbidden = ['buy_bob'] } })
    b.engine.exportTransitions = async () => `${exportMap({ stock: 1, ann: 'none', bob: 'none' }, shopSteps).join('\n')}\n`
    cpSync(join(root, 'tests/bind/shop/php/fixed'), join(b.dir, 'code'), { recursive: true })
    put(b, 'tests/bind/shop/php/fixed/shop.php', 'code/shop.php', edit)
    put(b, 'tests/bind/shop/php/driver.php', 'code/driver.php'); put(b, 'src/bind/drivers/pathstorm.php', 'code/pathstorm.php')
    const rule = { id: 'one_discount', text: 'one item is never sold twice', holds: [{ left: { name: 'stock' }, op: '>=', right: { value: 0 } }] }
    writeFileSync(join(b.map, 'bind.json'), JSON.stringify({ driver: { command: ['php', 'driver.php'], cwd: 'code' }, database: 'temporary', races: [{ name: 'two buyers', race: { a: 'buy_ann', b: 'buy_bob', holdA: { before: '^\\s*update items' }, rule } }] }))
    await agreed(b)
    await b.cli('explore', 'coupon')
    const r = await b.cli('bind', 'coupon', '--json')
    assert.deepEqual([r.json.binding.state, r.json.binding.unmappedWrites], [state, writes], r.out)
    if (writes.length) assert.ok((await b.cli('report')).out.includes('Writes in the code that the map does not have: buy_ann: insert audit; buy_bob: insert audit'))
  }
})

test('file-upload: the shortest path to every possible bug happens in the real code', { skip: skip || languages.ts.skip, timeout: 180_000 }, async () => {
  const b = project({}, true), dir = join(b.dir, '.pathstorm/maps/file-upload')
  mkdirSync(dir, { recursive: true })
  for (const f of ['map.json', 'map.blood']) cpSync(join(root, 'examples/file-upload', f), join(dir, f))
  put(b, 'examples/file-upload/code/upload.ts', 'examples/file-upload/code/upload.ts')
  for (const f of ['driver.ts', 'platform.ts']) put(b, `examples/file-upload/story/bound/${f}`, `code/${f}`)
  put(b, 'examples/file-upload/code/upload.ts', 'code/upload.ts'); put(b, 'src/bind/drivers/pathstorm.ts', 'code/pathstorm.ts')
  const upload = (slot: string, S: string, other: string) => ({ dies: `${slot}_dies`, when: { [S]: { anyOf: ['None', 'Cancelled', 'Expired'] }, 'job is removing': { anyOf: ['nothing', other] } },
    parts: [{ step: `${slot}_begin`, until: { marker: 'disk.write' } }, { step: `${slot}_write`, until: { before: "set status = 'ready'" } }, { step: `${slot}_finish` }] })
  const expire = { before: "set status = 'expired'" }
  writeFileSync(join(dir, 'bind.json'), JSON.stringify({ driver: { command: languages.ts.command, env: languages.ts.env, cwd: 'code' }, database: 'temporary', stepped: {
    requests: { upload_a: upload('a', 'A', 'B'), upload_b: upload('b', 'B', 'A'), cleanup: { dies: 'job_dies', parts: [{ step: 'job_reads', until: expire }, { step: 'job_removes', until: expire }, { step: 'job_removes_next' }] } },
    skip: ['job_dies_half_way'], byHand: ['a_ages', 'b_ages'], notObserved: ['request A', 'request B', 'job is removing', 'job has removed one'], maxMs: 45_000,
  } }))
  for (const c of [['propose', 'file-upload'], ['approve', 'file-upload', '--reply', 'ok']]) assert.equal((await b.cli(...c)).code, 0, c[0])
  assert.equal((await b.cli('explore', 'file-upload')).code, 1)
  const r = await b.cli('bind', 'file-upload', '--json')
  assert.equal(r.json.binding.state, 'BOUND_RACE', r.out.slice(0, 1500))
  const paths = r.json.notes.filter((n: string) => n.startsWith('path to '))
  assert.ok(paths.length >= 2 && paths.every((n: string) => n.endsWith('the real code goes there')), paths.join('\n'))
})
