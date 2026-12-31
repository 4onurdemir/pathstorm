/**
 * Two things at once, or one that dies halfway. Each test has a control in which the same things happen
 * one after another. All of these went wrong before; they were found by exploring maps of this tool.
 */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { cpSync, mkdirSync, readdirSync } from 'node:fs'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { cleanEnv, existsSync, join, agreed, project, readFileSync, root, tempDir, writeFileSync, type Bench } from './helpers.ts'

const main = join(root, 'src/cli/main.ts')
/** The real program in a process of its own, with a fake home. */
const preload = pathToFileURL(join(root, 'tests/cli/preload.mjs')).href
const program = (b: Bench, argv: string[], env: Record<string, string> = {}) => new Promise<{ code: number | null; killed: boolean; out: string }>((done) => {
  const child = spawn(process.execPath, ['--import', preload, main, ...argv], { cwd: b.dir, env: cleanEnv(b.home, env), stdio: ['ignore', 'pipe', 'pipe'] })
  let out = ''
  child.stdout.on('data', (d) => { out += d }); child.stderr.on('data', (d) => { out += d })
  child.on('close', (code) => done({ code, killed: code !== 0 && /KILLED HERE\s*$/.test(out), out }))
})
const approval = (b: Bench, map = 'coupon') => JSON.parse(readFileSync(join(b.dir, `.pathstorm/maps/${map}/approval.json`), 'utf8'))
const second = (b: Bench, id: string) => { const to = join(b.dir, `.pathstorm/maps/${id}`); mkdirSync(to, { recursive: true }); for (const f of ['map.json', 'map.blood']) cpSync(join(b.map, f), join(to, f)); const doc = JSON.parse(readFileSync(join(to, 'map.json'), 'utf8')); writeFileSync(join(to, 'map.json'), JSON.stringify({ ...doc, id })) }

for (const late of [true, false]) test(`setup: a setting saved ${late ? 'while the person thinks' : 'before setup starts'} survives`, async () => {
  const b = project(), file = join(b.home, '.claude.json'), save = () => writeFileSync(file, '{ "login": "second", "extra": [1] }')
  mkdirSync(join(b.home, '.claude'))
  writeFileSync(file, '{ "login": "first" }')
  if (!late) save()
  b.ctx.ask = async () => { if (late) save(); return 'y' }
  await b.cli('setup', '--no-engine', '--agent', 'claude')
  const now = JSON.parse(readFileSync(file, 'utf8'))
  assert.deepEqual([now.login, now.extra], ['second', [1]])
  assert.ok(now.mcpServers.pathstorm)
  await b.cli('setup', '--undo', '--yes')
  assert.equal(readFileSync(file, 'utf8'), '{ "login": "second", "extra": [1] }')
})

test('a late ok to an older message does not cover the newer map', async () => {
  const b = project()
  const one = (await b.cli('propose', 'coupon', '--json')).json
  b.edit((d) => { d.rules = d.rules.slice(1) })
  const two = (await b.cli('propose', 'coupon', '--json')).json
  assert.equal((await b.cli('approve', 'coupon', '--reply', 'ok')).code, 3, 'nobody can say which message this answers')
  assert.equal(existsSync(join(b.map, 'approval.json')), false)
  const late = await b.cli('approve', 'coupon', '--reply', 'ok', '--message', one.messageId)
  assert.equal(late.code, 3)
  assert.match(late.err, /changed after the message/)
  assert.equal((await b.cli('approve', 'coupon', '--reply', 'ok', '--message', two.messageId)).code, 0)
  assert.equal(approval(b).mapHash, two.mapHash)
})
test('a late ok is not taken for a newer message when another agent recorded the older one first', async () => {
  // The way the map of this tool found: A and B send the same message, both get an ok, A records, the map changes, a new message goes out, B records.
  const b = project()
  await b.cli('propose', 'coupon'); await b.cli('propose', 'coupon')
  assert.equal((await b.cli('approve', 'coupon', '--reply', 'ok')).code, 0)
  b.edit((d) => { d.rules = d.rules.slice(1) })
  await b.cli('propose', 'coupon')
  const before = approval(b).mapHash
  assert.equal((await b.cli('approve', 'coupon', '--reply', 'ok')).code, 3)
  assert.equal(approval(b).mapHash, before)
})
test('control: one message, one ok, no name needed, in every new piece of work', async () => {
  const b = project()
  for (const text of ['If two are given, that is a bug.', 'If three are given, that is a bug.']) {
    b.edit((d) => { d.rules[0]!.text = text })
    await b.cli('propose', 'coupon')
    assert.equal((await b.cli('approve', 'coupon', '--reply', 'ok')).code, 0, text)
    await b.cli('explore', 'coupon')
    await b.cli('report', b.engine.explored.length === 1 ? 'run-001' : 'run-002', '--final')
  }
  assert.notEqual((await b.cli('approve', 'coupon', '--reply', 'ok')).code, 0, 'an ok is used once')
})

for (const during of [true, false]) test(`explore: a map changed ${during ? 'after it was checked' : 'before'} is ${during ? 'not explored under the old name' : 'explored and named'}`, async () => {
  const b = project(), loosen = () => { b.edit((d) => { d.rules = d.rules.slice(1) }); b.blood('kit.rule("one_discount", { s => s.discounts > 1 }),', '') }
  await agreed(b)
  const real = b.engine.exploreMap
  let main = 0
  b.engine.exploreMap = async (dir, o) => { if (during && o.runDir && main++ === 0) loosen(); return real(dir, o) }
  if (!during) loosen()
  const r = await b.cli('explore', 'coupon', '--json')
  const asked = JSON.parse(readFileSync(join(b.dir, '.pathstorm/runs/run-001/result.json'), 'utf8')).map.rules.map((x: { id: string }) => x.id)
  assert.deepEqual(asked.includes('one_discount'), during, 'the engine explores what was checked')
  assert.equal(r.json.loosened.length > 0, !during, 'and the report speaks about the same map')
})

for (const during of [true, false]) test(`bind: a map changed ${during ? 'after bind read it' : 'before bind'} is never compared under another name`, async () => {
  const b = project()
  await agreed(b); await b.cli('explore', 'coupon')
  writeFileSync(join(b.map, 'bind.json'), JSON.stringify({ driver: { command: ['x'] }, database: { host: 'h', port: 1, user: '', password: '', database: 'd' } }))
  const change = () => b.blood('// ours', 'fn extra() -> u8 { 1 }'), exported: string[] = []
  b.engine.exportTransitions = async (dir) => { if (during) change(); exported.push(readFileSync(join(dir, 'map.blood'), 'utf8')); return '' }
  const bind = { replay: async () => ({ outcome: 'match', binding: { state: 'BOUND_SEQUENTIAL', checked: 1, total: 1 }, callsTried: 1, notes: [] }), bindingOf: (await import('../../src/bind/index.ts')).bindingOf }
  b.ctx.tools = { ...b.ctx.tools, bind: async () => bind as never }
  if (!during) change()
  const r = await b.cli('bind', 'coupon', '--json')
  if (during) { assert.equal(r.code, 0, r.out); assert.doesNotMatch(exported[0]!, /fn extra/, 'the transitions belong to the map that was read') } else assert.equal(r.code, 6, 'the changed map has no run')
})

test('a run is never guessed when it could be somebody else\'s', async () => {
  const b = project()
  second(b, 'other')
  for (const id of ['coupon', 'other']) { await b.cli('propose', id); await b.cli('approve', id, '--reply', 'ok'); await b.cli('explore', id) }
  const words = join(b.dir, 'w.json')
  writeFileSync(words, '{"pendingDecisions":["mine"]}')
  for (const argv of [['report', '--final'], ['report', '--words', words], ['report'], ['prove', 'F1']]) { const r = await b.cli(...argv); assert.equal(r.code, 2, argv.join(' ')); assert.match(r.err, /run-002 \(other\), run-001 \(coupon\)/) }
  assert.equal(approval(b, 'other').closed, undefined, 'the other agent\'s work is still open')
  assert.equal((await b.cli('report', 'run-001', '--words', words, '--final')).code, 0)
  assert.ok(approval(b).closed && !approval(b, 'other').closed)
})
test('control: with one run nothing has to be named', async () => {
  const b = project()
  await agreed(b); await b.cli('explore', 'coupon')
  assert.equal((await b.cli('report')).code, 0)
  assert.equal((await b.cli('report', '--final')).code, 0)
})
test('two runs of one map can be read unnamed but not written; a run that never began is passed over', async () => {
  const b = project()
  await agreed(b); await b.cli('explore', 'coupon'); await b.cli('explore', 'coupon')
  assert.equal((await b.cli('report')).code, 0)
  assert.equal((await b.cli('report', '--final')).code, 2)
  mkdirSync(join(b.dir, '.pathstorm/runs/run-999'))
  writeFileSync(join(b.dir, '.pathstorm/runs/run-999/context.json'), '{"mapId":"coupon"}')
  assert.equal((await b.cli('report')).code, 0, 'a run that died before its first line is passed over')
})

test('--final of an older run leaves a newer ok alone', async () => {
  const b = project()
  await agreed(b); await b.cli('explore', 'coupon')
  b.edit((d) => { d.rules[0]!.text = 'If two are given, that is a bug.' })
  await new Promise((done) => setTimeout(done, 5))
  await agreed(b)
  const r = await b.cli('report', 'run-001', '--final')
  assert.equal(r.code, 3)
  assert.equal(approval(b).closed, undefined)
  await b.cli('explore', 'coupon')
  assert.equal((await b.cli('report', 'run-002', '--final')).code, 0)
  assert.equal(approval(b).closed.runId, 'run-002')
})

test('the live page: when a run ends, its verdict is the one the report gives', async () => {
  const { startServer } = await import('../../src/server/server.ts'), { Project } = await import('../../src/cli/project.ts')
  const b = project({ outcome: (id, source) => (id === 'one_discount' && source.includes('discounts > 1') ? 'broken' : 'held') }), ui = tempDir()
  writeFileSync(join(ui, 'index.html'), '')
  await agreed(b)
  b.blood('{ s => s.discounts > 1 }', '{ s => s.discounts > 9 }')
  const real = b.engine.exploreMap, server = await startServer({ project: new Project(b.dir), engine: b.engine, lang: 'en', ui })
  let atEnd: any
  b.engine.exploreMap = async (dir, o) => { const r = await real(dir, o); if (o.runDir) atEnd = await (await fetch(`http://127.0.0.1:${server.port}/api/runs`, { headers: { authorization: `Bearer ${server.token}` } })).json(); return r }
  const report = await b.cli('explore', 'coupon', '--json')
  await server.close()
  assert.equal(report.json.explorations[0].verdict, 'POSSIBLE_BUG')
  assert.deepEqual([atEnd.runs[0].before, atEnd.runs[0].findings], ['POSSIBLE_BUG', { possible: 1 }])
})

const settings = { '.claude.json': '{ "login": "first" }', '.codex/config.toml': 'model = "m"\n' }
const homeOf = (b: Bench) => { mkdirSync(join(b.home, '.claude')); mkdirSync(join(b.home, '.codex')); for (const [f, t] of Object.entries(settings)) writeFileSync(join(b.home, f), t) }
const left = (b: Bench) => ['.claude/skills/pathstorm', '.agents/skills/pathstorm'].filter((d) => existsSync(join(b.home, d)))
const same = (b: Bench) => { for (const [f, t] of Object.entries(settings)) assert.equal(readFileSync(join(b.home, f), 'utf8'), t, f); assert.deepEqual(left(b), []) }
const SETUP = ['setup', '--no-engine', '--yes', '--agent', 'claude,codex']

for (const [where, env] of Object.entries({ 'nowhere (control)': {}, 'right after the settings file': { KILL_AFTER: '/\\.claude\\.json$' }, 'right before it': { KILL_BEFORE: '/\\.claude\\.json$' }, 'in the middle of the skill': { KILL_AFTER: 'skills/pathstorm/SKILL\\.md$' }, 'in the journal': { KILL_BEFORE: 'journal\\.json$' } }) as [string, Record<string, string>][]) {
  test(`setup that dies ${where} can be undone, and set up again`, async () => {
    for (const again of [false, true]) {
      const b = project()
      homeOf(b)
      const first = await program(b, SETUP, env)
      assert.deepEqual([first.killed, first.code === 0], Object.keys(env).length ? [true, false] : [false, true], first.out)
      if (again) assert.equal((await program(b, SETUP)).code, 0)
      await program(b, ['setup', '--undo', '--yes'])
      same(b)
      assert.deepEqual(readdirSync(b.home).filter((f) => f.endsWith('.tmp') && again), [])
    }
  })
}

for (const together of [true, false]) test(`two setups ${together ? 'at once' : 'one after the other (control)'}, then undo: nothing stays`, async () => {
  const b = project(), go = (agent: string) => program(b, ['setup', '--no-engine', '--yes', '--agent', agent], { SLOW_MS: '40' })
  homeOf(b)
  if (together) await Promise.all([go('claude'), go('codex')]); else { await go('claude'); await go('codex') }
  for (const f of Object.keys(settings)) assert.match(readFileSync(join(b.home, f), 'utf8'), /pathstorm/)
  await program(b, ['setup', '--undo', '--yes'])
  same(b)
})

for (const together of [true, false]) test(`oks for four maps ${together ? 'at once' : 'one after another (control)'} are all remembered`, async () => {
  const b = project(), ids = ['m1', 'm2', 'm3', 'm4']
  for (const id of ids) { second(b, id); await b.cli('propose', id) }
  const go = (id: string) => program(b, ['approve', id, '--reply', 'ok'], { SLOW_MS: '60' })
  const done = together ? await Promise.all(ids.map(go)) : [await go('m1'), await go('m2'), await go('m3'), await go('m4')]
  assert.deepEqual(done.map((d) => d.code), [0, 0, 0, 0], done.map((d) => d.out).join())
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(join(b.dir, '.pathstorm/rules.json'), 'utf8')).maps).sort(), ids)
})

test('a lock ends with its owner, however the owner ends', async () => {
  const file = join(tempDir(), 'x.lock'), lock = join(root, 'src/cli/lock.ts')
  const child = spawn(process.execPath, ['--input-type=module', '-e', `import { withLock } from ${JSON.stringify(pathToFileURL(lock).href)}; withLock(${JSON.stringify(file)}, () => { console.log('held'); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 60000) })`], { stdio: ['ignore', 'pipe', 'inherit'] })
  await new Promise((done) => child.stdout.once('data', done))
  const { withLock, Busy } = await import('../../src/cli/lock.ts')
  assert.throws(() => withLock(file, () => 1, 50), Busy)
  child.kill('SIGKILL')
  await new Promise((done) => child.once('close', done))
  assert.equal(withLock(file, () => 2, 50), 2)
})

test('the documents of the engine are there whole or not at all', async () => {
  const b = project(), cache = tempDir(), folder = `import(${JSON.stringify(pathToFileURL(join(root, 'src/cli/install.ts')).href)}).then((m) => console.log(m.documentsFolder()))`
  const go = (env: Record<string, string>) => new Promise<{ out: string; errors: string }>((done) => { const c = spawn(process.execPath, ['--import', preload, '-e', folder], { env: cleanEnv(b.home, { PATHSTORM_CACHE: cache, ...env }) }); let out = '', errors = ''; c.stdout.on('data', (d) => { out += d }); c.stderr.on('data', (d) => { errors += d }); c.on('close', () => done({ out: out.trim(), errors })) })
  assert.match((await go({ KILL_AT_COPY: '3' })).errors, /KILLED HERE\s*$/)
  assert.deepEqual(readdirSync(join(cache, 'documents')).filter((d) => !d.startsWith('.')), [], 'nobody may find half a folder')
  const [one, two] = await Promise.all([go({}), go({})])
  assert.equal(one.out, two.out)
  assert.deepEqual(readdirSync(one.out).sort(), ['kit', 'main.blood', 'map.blood', 'package.blood', 'package.lock'])
})
