/** Every way a claim "the fix holds" can be wrong gets its own small project, and the right verdict. */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { run } from '../../src/cli/main.ts'
import { realTools } from '../../src/cli/tools.ts'
import { judge } from '../../src/holds/evidence.ts'
import { doorsOf, pairUp } from '../../src/holds/doors.ts'
import { loadHolds } from '../../src/holds/store.ts'
import { HOLDS_HELP, KINDS, type Order } from '../../src/holds/settings.ts'

const shop = join(import.meta.dirname, 'shop'), made: string[] = []
after(() => { for (const d of made) rmSync(d, { recursive: true, force: true }) })
const order = (id: string, more: Partial<Order> & Pick<Order, 'kind'>): Order => ({ id, steps: [`plays ${id}`], ...more })
const overlap = order('overlap', { kind: 'second-writer', at: 'charged', writer: 'checkout' })
const neighbours = {
  job: order('job', { kind: 'second-writer', at: 'charged', writer: 'retry-job' }), charged: order('dies-charged', { kind: 'dies', at: 'charged' }),
  marked: order('dies-marked', { kind: 'dies', at: 'marked' }), twice: order('twice', { kind: 'twice' }),
}
const base = {
  mustNotHappen: 'One order is charged twice.', whyNotOneConstraint: 'The money is taken outside our database.', old: 'old', new: 'good', command: 'node test/pay.mjs', carry: ['test'], data: ['charge'],
  writes: [{ id: 'charged', at: 'src/pay.mjs:3', what: 'money taken' }, { id: 'marked', at: 'src/pay.mjs:4', what: 'marked paid' }],
  writers: [{ id: 'checkout', at: 'src/pay.mjs:1', what: 'button' }, { id: 'retry-job', at: 'src/pay.mjs:1', what: 'job' }],
  breaking: overlap, neighbours: Object.values(neighbours), repeats: 2, timeoutSeconds: 20,
  notPossible: { expires: 'the code has no lock or lease', exhausted: 'nothing counts the tries', late: 'the answer is waited for', leftover: 'no new column or state' } as Record<string, string>,
}
async function holds(change: Record<string, unknown> = {}, ...flags: string[]) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'held-'))), out: string[] = [], err: string[] = []
  made.push(dir); cpSync(shop, dir, { recursive: true })
  writeFileSync(join(dir, 'holds.json'), JSON.stringify({ ...base, ...change }))
  const cli = (...more: string[]) => run(['holds', 'holds.json', ...flags, ...more], { cwd: dir, env: process.env, home: dir, tools: realTools, log: () => {}, announce: () => {}, stdin: async () => '' }, (l) => out.push(l), (l) => err.push(l))
  const code = await cli('--json'), json = JSON.parse(out.join('\n'))
  return { code, json, dir, text: async (lang: string) => { out.length = 0; await cli('--lang', lang); return out.join('\n') } }
}
const keys = (r: { json: { reasons: { key: string }[] } }) => r.json.reasons.map((x) => x.key)

test('a fix that holds: red on the old code, green on the new, and in every neighbouring order', async () => {
  const r = await holds()
  assert.equal(r.json.verdict, 'held', JSON.stringify(r.json.reasons)); assert.equal(r.code, 0)
  assert.equal(r.json.breaking.old.kind, 'broken'); assert.equal(r.json.breaking.old.calm.kind, 'holds'); assert.equal(r.json.breaking.new.kind, 'holds')
  const en = await r.text('en'), tr = await r.text('tr')
  assert.match(en, /^HELD, in the orders that were tried\n/); assert.match(en, /Ruled out by the author.*\n- expires/); assert.match(en, /does not say that the code is correct/)
  assert.match(en, /second-writer:checkout came in between only at some points, not at: marked/)
  assert.match(tr, /^TUTTU, denenen sıralarda\n/)
})

test('a fix that closes the reported order and breaks beside it: did not hold, with the order and the command', async () => {
  const r = await holds({ new: 'takeover', writes: [{ id: 'charged', at: 'src/pay.mjs:4', what: 'money taken' }, { id: 'marked', at: 'src/pay.mjs:5', what: 'marked paid' }] })
  assert.equal(r.json.verdict, 'not-held'); assert.equal(r.code, 1)
  assert.equal(r.json.breaking.new.kind, 'holds'); assert.equal(r.json.shortest.order.id, 'dies-charged')
  assert.deepEqual(r.json.shortest.new.lines.slice(0, 4), ['begin a checkout', 'at a charged', 'killed a abandoned', 'begin a2 checkout'])
  assert.match(await r.text('en'), /^DID NOT HOLD\n.*\nWent wrong on the old code too, and the fix does not close it: dies-charged\n[\s\S]*Run it again: pathstorm holds holds\.json --only dies-charged/)
})

test('the rule holds but the work is left with nobody: counted against the fix, unless the old code did the same', async () => {
  const r = await holds({ new: 'stuck' })
  assert.equal(r.json.verdict, 'not-held'); assert.equal(r.json.shortest.new.kind, 'stuck')
  const before = await holds({ old: 'stuck', new: 'stuck' })
  assert.equal(before.json.neighbours.find((t: { order: Order }) => t.order.id === 'dies-charged').new.kind, 'stuck-before')
  assert.equal(before.json.verdict, 'unknown'); assert.match(await before.text('en'), /\nNOTE: the rule holds, but work is still left with nobody in: dies-charged/)
})

test('the old code cannot be shown to break: unknown, however green the new code is', async () => {
  const r = await holds({ old: 'good' })
  assert.equal(r.json.verdict, 'unknown'); assert.equal(r.code, 4); assert.deepEqual(keys(r), ['oldNotRed'])
})

test('runs in which nothing came in between do not count as tried', async () => {
  const r = await holds({ neighbours: [order('empty', { ...neighbours.job }), neighbours.charged, neighbours.marked, neighbours.twice].map((o) => (o.kind === 'second-writer' ? { ...o, id: 'empty' } : o)) })
  assert.equal(r.json.verdict, 'unknown'); assert.deepEqual(r.json.reasons.map((x: { parts: string[] }) => x.parts[0]), ['second-writer:retry-job'])
  const breaking = await holds({ breaking: { ...overlap, id: 'empty', writer: 'retry-job' } })
  assert.ok(keys(breaking).includes('oldNotRed')); assert.equal(breaking.json.breaking.old.kind, 'empty')
})

test('unstable, hanging, always red, failing for another reason, a death by exception: never held', async () => {
  const bad = (id: string, kind: Partial<Order> & Pick<Order, 'kind'>, more = {}) => holds({ neighbours: [...Object.values(neighbours), order(id, kind)], ...more })
  const kind = (r: Awaited<ReturnType<typeof holds>>) => r.json.neighbours.at(-1).new.kind
  const flaky = await bad('flaky', { kind: 'twice' }); assert.equal(kind(flaky), 'unstable'); assert.equal(flaky.json.verdict, 'unknown')
  const red = await bad('always-red', { kind: 'twice' }); assert.equal(kind(red), 'always-broken'); assert.equal(red.json.verdict, 'unknown')
  const from = Date.now(), hangs = await bad('hangs', { kind: 'twice' }, { timeoutSeconds: 2 })
  assert.equal(kind(hangs), 'hung'); assert.equal(hangs.json.verdict, 'unknown'); assert.ok(Date.now() - from < 30_000)
  const crash = await holds({ breaking: { ...overlap, id: 'crashes' } }); assert.equal(crash.json.breaking.old.kind, 'other-reason'); assert.equal(crash.json.verdict, 'unknown')
  assert.match(crash.json.breaking.old.output, /cannot reach the database/)
  const soft = await holds({ neighbours: [neighbours.job, order('exception', { kind: 'dies', at: 'charged' }), neighbours.marked, neighbours.twice] })
  assert.equal(soft.json.neighbours[1].new.kind, 'empty'); assert.ok(keys(soft).includes('important'))
})

test('what nobody spoke of is named by the tool, and too little is not enough', async () => {
  const silent = await holds({ notPossible: {} })
  assert.equal(silent.json.verdict, 'unknown'); assert.deepEqual(silent.json.gaps.map((g: { what: string }) => g.what).slice(0, 4), ['expires', 'exhausted', 'late', 'leftover'])
  const no = await holds({ neighbours: [], notPossible: { ...base.notPossible, 'dies:charged': 'it never dies here', 'dies:marked': 'it never dies here', twice: 'comes once only', 'second-writer:retry-job': 'does not run' } })
  assert.deepEqual(keys(no), ['noNeighbour'])
  const part = await holds({}, '--only', 'twice'); assert.equal(part.json.verdict, 'unknown'); assert.equal(part.json.breaking.old.kind, 'not-run')
})

test('a path that writes the same data and is on no list keeps the answer open', async () => {
  const dir = join(realpathSync(mkdtempSync(join(tmpdir(), 'more-'))), 'good'); made.push(dir)
  cpSync(join(shop, 'good'), dir, { recursive: true }); writeFileSync(join(dir, 'src/refund.mjs'), 'export const refund = (db) => db.charge.delete({ where: 1 })\n')
  const r = await holds({ new: dir }); assert.deepEqual(r.json.maybeWriters, ['src/refund.mjs:1']); assert.equal(r.json.verdict, 'unknown')
  writeFileSync(join(dir, 'src/pay.mjs'), `${readFileSync(join(dir, 'src/pay.mjs'), 'utf8')}// lease_until\n`)
  const said = await holds({ new: dir, notWriters: { 'src/refund.mjs': 'only used by the seeder' } }); assert.equal(said.json.verdict, 'held')
  assert.deepEqual(said.json.doubts, { expires: 'src/pay.mjs:7 "lease_until"' }, 'ruled out, but the code speaks of it')
})

test('mistakes in the settings are named together, and a fix cannot be carried into the old code', async () => {
  const wrong = await holds({ mustNotHappen: '', breaking: { ...overlap, writer: 'nobody' }, colour: 1 })
  assert.equal(wrong.code, 2); assert.match(wrong.json.error, /writer[\s\S]*mustNotHappen/); assert.match(wrong.json.error, /colour: unknown/)
  const carried = await holds({ carry: ['test', 'src'] }); assert.equal(carried.code, 2)
  const gone = await holds({ writes: [{ id: 'charged', at: 'src/pay.mjs:99', what: 'x' }, base.writes[1]] }); assert.match(gone.json.error, /pay\.mjs:99/)
})

test('each kind asks for its own order of events', () => {
  const ends = ['rule holds n=1', 'work finished done'], ran = { code: 0, signal: null, late: false, text: '' }
  const good: Record<string, [Partial<Order>, string[]]> = {
    dies: [{ at: 'w' }, ['begin a job', 'at a w', 'killed a SIGKILL', 'begin a2 job', 'end a2 ok']], twice: [{}, ['begin a job-7', 'end a ok', 'begin b job-7', 'end b ok']],
    'second-writer': [{ at: 'w', writer: 'cron' }, ['begin a web', 'at a w', 'begin b cron', 'waited b', 'end a ok', 'end b ok']],
    expires: [{ at: 'w' }, ['begin a job', 'at a w', 'expired a', 'begin b job', 'end b ok', 'end a refused']], exhausted: [{ attempts: 2 }, ['begin a job', 'end a error', 'begin a2 job', 'end a2 error', 'exhausted a2']],
    late: [{ at: 'w' }, ['begin a pay', 'at a w', 'begin b cancel', 'end b ok', 'arrived a', 'end a ok']], leftover: [{}, ['left old-code a claimed row', 'begin a job', 'end a ok']],
  }
  assert.deepEqual(Object.keys(good).sort(), [...KINDS].sort())
  for (const [kind, [more, lines]] of Object.entries(good)) {
    const o = order('x', { kind: kind as Order['kind'], ...more }), play = (l: string[], calm = false) => judge(o, ran, [...l, ...ends], calm).kind
    assert.equal(play(lines), 'holds', kind)
    assert.equal(play(lines, true), 'empty', `${kind} is not calm`)
    // Without any one of its events the run proves less; some lines are only context.
    for (const [i, gone] of lines.entries()) if (/^(at|killed|expired|arrived|exhausted|left|waited)/.test(gone)) assert.notEqual(play(lines.filter((_, j) => j !== i)), 'holds', `${kind} without "${gone}"`)
    assert.equal(judge(o, ran, [...lines, ends[0]!], false).kind, 'no-verdict', 'nobody said whether the work got done')
    assert.equal(judge(o, ran, [ends[0]!, ...lines, ends[1]!], false).kind, 'no-verdict', 'looked too early')
  }
  assert.equal(judge(order('x', { kind: 'second-writer', at: 'w', writer: 'cron' }), ran, ['begin a web', 'at a w', 'begin b cron', 'end a ok', 'end b ok', ...ends], false).kind, 'empty', 'b began, but got nowhere while a stood')
})

test('the example of the help is a valid settings file', async () => {
  const r = await holds({ ...HOLDS_HELP }); assert.equal(r.code, 2)
  assert.doesNotMatch(r.json.error, /unknown|is needed/)
  assert.ok(existsSync(join(import.meta.dirname, '../../skills/pathstorm/orders.md'))); assert.ok(readFileSync(join(import.meta.dirname, '../../skills/pathstorm/SKILL.md'), 'utf8').split('\n').length <= 160)
})

test('a run that cannot count is not repeated, an answer is', async () => {
  const r = await holds({ repeats: 3, breaking: { ...overlap, id: 'crashes' } })
  assert.equal(r.json.breaking.old.runs, 1); assert.equal(r.json.neighbours[0].new.runs, 3)
})

test('side by side only with a reason, and with the same answers', async () => {
  const no = await holds({ parallel: 3 }); assert.equal(no.code, 2); assert.match(no.json.error, /sharesNothing/)
  const sharesNothing = 'every run keeps all its data in memory'
  assert.match((await holds({ parallel: 2, sharesNothing, mysql: {} })).json.error, /not with "mysql"/)
  const good = await holds({ parallel: 3, sharesNothing }); assert.equal(good.json.verdict, 'held')
  assert.match(await good.text('en'), /Up to 3 orders ran side by side.*in memory/)
  const bad = await holds({ parallel: 3, sharesNothing, new: 'takeover' }); assert.equal(bad.json.verdict, 'not-held'); assert.equal(bad.json.shortest.order.id, 'dies-charged')
  assert.equal(bad.json.neighbours.find((n: { order: Order }) => n.order.id === 'dies-charged').new.calm.kind, 'holds')
})

test('the result is kept, and the page gets it as doors: nothing that was left out is missing', async () => {
  const r = await holds({ new: 'takeover', notPossible: { exhausted: 'nothing counts the tries' }, notTried: { late: 'no way to hold the answer yet' }, neighbours: [...Object.values(neighbours), order('empty', { ...neighbours.job })].map((o, i) => (i === 4 ? { ...o, id: 'empty' } : o)) })
  const record = loadHolds(join(r.dir, '.pathstorm'), r.json.runId)!
  assert.equal(record.result.verdict, 'not-held'); assert.equal(readFileSync(join(r.dir, '.pathstorm/holds/.gitignore'), 'utf8'), '*\n')
  const doors = doorsOf(record), of = (id: string) => doors.find((d) => d.id === id)
  assert.equal(doors[0]!.reported, true); assert.equal(of('overlap')!.state, 'held')
  assert.deepEqual([of('dies-charged')!.state, of('dies-charged')!.since], ['broken', 'before']); assert.equal(of('empty')!.state, 'not-counted')
  assert.equal(of('out-exhausted')!.reason, 'nothing counts the tries'); assert.equal(of('gap-late')!.reason, 'no way to hold the answer yet'); assert.equal(of('gap-leftover')!.reason, undefined)
  assert.equal(new Set(doors.map((d) => d.id)).size, doors.length)
  const since = await holds({ new: 'stuck' }), got = doorsOf(loadHolds(join(since.dir, '.pathstorm'), since.json.runId)!).find((d) => d.id === 'dies-charged')!
  assert.equal(got.state, 'stuck')
  assert.equal(loadHolds(join(r.dir, '.pathstorm'), '../../x'), null)
})

test('two courses of events stand side by side, and what only one did stands alone', () => {
  assert.deepEqual(pairUp(['begin a x', 'end b ok', 'end a ok', 'rule broken n=2'], ['begin a x', 'waited b', 'end a ok', 'end b busy', 'rule holds n=1']), [
    ['begin a x', 'begin a x'], ['end b ok', null], [null, 'waited b'], ['end a ok', 'end a ok'], [null, 'end b busy'], ['rule broken n=2', 'rule holds n=1']])
})

const has = (program: string, ...args: string[]) => { try { execFileSync(program, args, { stdio: 'pipe' }); return true } catch { return false } }
const runs: Record<string, string | false> = {
  typescript: false, python: process.platform !== 'win32' && has('python3', '-c', 'import sqlite3') ? false : 'no python3',
  php: process.platform !== 'win32' && has('php', '-r', 'exit(extension_loaded("pdo_sqlite") ? 0 : 1);') ? false : 'no php with pdo_sqlite',
}
for (const [language, skip] of Object.entries(runs)) test(`--init ${language}: the skeleton runs as it is, with real deaths, and is never called held`, { skip: process.platform === 'win32' ? 'signals differ on Windows' : skip }, async () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'init-'))); made.push(dir)
  const cli = async (...argv: string[]) => { const out: string[] = []; const code = await run(['holds', ...argv, '--json'], { cwd: dir, env: process.env, home: dir, tools: realTools, log: () => {}, announce: () => {}, stdin: async () => '' }, (l) => out.push(l), () => {}); return { code, json: JSON.parse(out.join('\n')) } }
  const wrote = await cli('--init', language); assert.equal(wrote.code, 0); assert.equal((await cli('--init', language)).code, 2, 'writes over nothing')
  const file = join(dir, 'tests/holds/holds.json'), settings = JSON.parse(readFileSync(file, 'utf8')); settings.repeats = 2; writeFileSync(file, JSON.stringify(settings))
  const r = await cli('tests/holds/holds.json')
  assert.equal(r.json.verdict, 'unknown'); assert.deepEqual(r.json.reasons.map((x: { key: string }) => x.key), ['sample'], JSON.stringify(r.json.reasons)); assert.equal(r.json.breaking.old.kind, 'broken')
  for (const n of r.json.neighbours) { assert.equal(n.new.kind, 'holds', n.order.id); if (n.order.kind === 'dies') assert.ok(n.new.lines.includes('killed a SIGKILL')) }
})
