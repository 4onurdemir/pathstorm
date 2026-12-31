import { execFileSync, spawn } from 'node:child_process'
import assert from 'node:assert/strict'
import { appendFileSync, chmodSync, mkdirSync, readdirSync, statSync } from 'node:fs'
import { request } from 'node:http'
import { test, type TestContext } from 'node:test'
import { startServer, type LocalServer, type ServerOptions } from '../../src/server/server.ts'
import { expectWindow, pageArrived, rememberServer, runningServer } from '../../src/server/running.ts'
import { browsersOf, hasDisplay, openWindow, type Launch } from '../../src/server/window.ts'
import { Project } from '../../src/cli/project.ts'
import { agreed, existsSync, join, project, readFileSync, tempDir, writeFileSync, type Bench } from './helpers.ts'

type Answer = { status: number; body: string; headers: Record<string, unknown> }
/** Plain requests: fetch would not let a test send a foreign Host. The path goes out as it is written. */
const ask = (s: LocalServer, path: string, headers: Record<string, string> = {}, method = 'GET') => new Promise<Answer>((done, fail) => {
  const q = request({ host: '127.0.0.1', port: s.port, path, headers, method }, (r) => { let body = ''; r.on('data', (d) => { body += d }); r.on('end', () => done({ status: r.statusCode!, body, headers: r.headers })) })
  q.on('error', fail); q.end()
})
const bearer = (s: LocalServer) => ({ authorization: `Bearer ${s.token}` })
async function serve(t: TestContext, b: Bench, more: Partial<ServerOptions> = {}): Promise<LocalServer> {
  const ui = tempDir('ui-')
  mkdirSync(join(ui, 'fonts'))
  writeFileSync(join(ui, 'index.html'), '<title>x</title>'); writeFileSync(join(ui, 'app.js'), '1'); writeFileSync(join(ui, '..', 'outside.txt'), 'secret')
  const s = await startServer({ project: new Project(b.dir), engine: b.engine, lang: 'en', ui, pollMs: 10, ...more })
  t.after(() => s.close())
  return s
}

test('no token, a wrong token and a token in the address are refused for every /api address', async (t) => {
  const b = project()
  await agreed(b); await b.cli('explore', 'coupon')
  const s = await serve(t, b)
  for (const path of ['/api/runs', '/api/runs/run-001', '/api/runs/run-001/events', '/api/nothing', '/api', '/%61pi/runs']) {
    for (const headers of [{}, { authorization: 'Bearer wrong' }, { authorization: s.token }, { authorization: `Bearer ${s.token}x` }] as Record<string, string>[]) assert.equal((await ask(s, path, headers)).status, 401, path)
    assert.equal((await ask(s, `${path}?token=${s.token}`)).status, 401)
  }
  assert.equal((await ask(s, '/api/runs', bearer(s))).status, 200)
})

test('a foreign Host or Origin is refused even with the token', async (t) => {
  const s = await serve(t, project())
  for (const host of ['evil.example', `evil.example:${s.port}`, '127.0.0.1', `127.0.0.1:${s.port + 1}`, `127.0.0.1.evil.example:${s.port}`]) for (const path of ['/', '/app.js', '/api/runs']) assert.equal((await ask(s, path, { ...bearer(s), host })).status, 403, host)
  assert.equal((await ask(s, '/api/runs', { ...bearer(s), origin: 'https://evil.example' })).status, 403)
  assert.equal((await ask(s, '/api/runs', { ...bearer(s), host: `localhost:${s.port}`, origin: `http://localhost:${s.port}` })).status, 200)
  assert.equal((await ask(s, '/api/runs', bearer(s), 'POST')).status, 405)
})

test('files outside the interface and runs outside the folder stay out of reach', async (t) => {
  const b = project(), s = await serve(t, b)
  for (const path of ['/../outside.txt', '/%2e%2e/outside.txt', '/..%2foutside.txt', '/fonts', '/fonts/../../outside.txt', '/%00']) assert.notEqual((await ask(s, path)).status, 200, path)
  for (const id of ['..%2fmaps', '%2e%2e', 'nope']) assert.equal((await ask(s, `/api/runs/${id}`, bearer(s))).status, 404, id)
  const page = await ask(s, '/')
  assert.equal(page.status, 200)
  assert.match(String(page.headers['content-security-policy']), /default-src 'none'/)
})

test('the list names finished and cut runs; a cut one has no verdict', async (t) => {
  const b = project({ outcome: (id) => (id === 'one_discount' ? 'broken' : 'held') })
  await agreed(b); await b.cli('explore', 'coupon')
  b.engine.script.dieAfter = {}
  await b.cli('explore', 'coupon')
  mkdirSync(join(b.dir, '.pathstorm/runs/empty'))
  const s = await serve(t, b), { runs } = JSON.parse((await ask(s, '/api/runs', bearer(s))).body)
  const by = Object.fromEntries(runs.map((r: { runId: string }) => [r.runId, r]))
  assert.deepEqual(Object.keys(by).sort(), ['run-001', 'run-002'])
  assert.deepEqual([by['run-001'].state, by['run-001'].before, by['run-001'].findings], ['finished', 'POSSIBLE_BUG', { possible: 1 }])
  assert.deepEqual([by['run-002'].state, by['run-002'].before, by['run-002'].finishedAt], ['interrupted', null, null])
  const cut = JSON.parse((await ask(s, '/api/runs/run-002', bearer(s))).body)
  assert.equal(cut.state, 'interrupted')
  assert.equal(cut.map.id, 'coupon')
})

test('the list: possible only, planned fix, confirmed and fixed, clean but not compared, cut short', async (t) => {
  const bug = (id: string) => (id === 'one_discount' ? 'broken' as const : 'held' as const), { loadRun } = await import('../../src/report/run.ts')
  const page = await import('../../ui/src/judge.ts')
  const of = async (script: Parameters<typeof project>[0], after?: (b: Bench) => Promise<void> | void) => {
    const b = project(script)
    await agreed(b); await b.cli('explore', 'coupon'); await after?.(b)
    const s = await serve(t, b), [{ runId: _, title: _t, startedAt: _s, finishedAt: _f, ...item }] = JSON.parse((await ask(s, '/api/runs', bearer(s))).body).runs
    if (item.state === 'finished') { const { result } = await loadRun(new Project(b.dir), b.engine, 'run-001', 'en'), { before, after: a, findings, fixed, codeChanged } = item; assert.deepEqual({ before, after: a, findings, fixed, codeChanged }, page.tally(result), 'the page counts the same') }
    return item
  }
  const open = { state: 'UNBOUND', checked: 0, total: 0 }
  // The fake breaks the rule in both variants; with the fix the saved result says that it holds.
  const withFix = (b: Bench) => { const f = join(b.dir, '.pathstorm/runs/run-001/result.json'), r = JSON.parse(readFileSync(f, 'utf8')); Object.assign(r.explorations[1], { verdict: 'NO_BUG_PATH', rules: r.explorations[1].rules.map((x: object) => ({ ...x, outcome: 'held', path: undefined })) }); writeFileSync(f, JSON.stringify(r)) }
  const proof = (b: Bench, colours: string[]) => { const dir = join(b.dir, '.pathstorm/runs/run-001'), { mapHash } = JSON.parse(readFileSync(join(dir, 'result.json'), 'utf8')), [overlappedOld, serialOld, overlappedFixed] = colours; mkdirSync(join(dir, 'proofs')); writeFileSync(join(dir, 'proofs/F1.json'), JSON.stringify({ mapHash, at: '', findingId: 'F1', verdict: '', why: '', proof: { overlappedOld, serialOld, overlappedFixed, output: '' }, fix: { summary: 's', diff: '' } })) }
  const both: ('before' | 'after')[] = ['before', 'after']
  assert.deepEqual(await of({ outcome: bug }), { state: 'finished', before: 'POSSIBLE_BUG', after: null, findings: { possible: 1 }, fixed: 0, codeChanged: false, binding: open, states: 5 })
  assert.deepEqual(await of({ outcome: bug, variants: both }, withFix), { state: 'finished', before: 'POSSIBLE_BUG', after: 'NO_BUG_PATH', findings: { possible: 1 }, fixed: 0, codeChanged: false, binding: open, states: 10 })
  assert.deepEqual(await of({ outcome: bug, variants: both }, (b) => { withFix(b); proof(b, ['red', 'green', 'green']) }), { state: 'finished', before: 'POSSIBLE_BUG', after: 'NO_BUG_PATH', findings: { confirmed: 1 }, fixed: 1, codeChanged: true, binding: open, states: 10 })
  const notFixed = await of({ outcome: bug, variants: both }, (b) => { withFix(b); proof(b, ['red', 'green', 'red']) })
  assert.deepEqual([notFixed.findings, notFixed.fixed, notFixed.codeChanged], [{ confirmed: 1 }, 0, true])
  assert.deepEqual(await of({}), { state: 'finished', before: 'NO_BUG_PATH', after: null, findings: {}, fixed: 0, codeChanged: false, binding: open, states: 5 })
  assert.deepEqual(await of({ outcome: bug, dieAfter: { found: ['one_discount'] } }), { state: 'interrupted', before: null, after: null, findings: { possible: 1 }, fixed: 0, codeChanged: false, binding: null, states: null })
})

test('events: from the start, after the last seen one, new ones as they come, then the end', async (t) => {
  const b = project({ dieAfter: {} })
  await agreed(b); await b.cli('explore', 'coupon')
  const s = await serve(t, b), file = join(b.dir, '.pathstorm/runs/run-001/events.ndjson'), path = '/api/runs/run-001/events'
  const all = await ask(s, path, bearer(s))
  assert.match(all.body, /^id: 0\ndata: \{"t":"started"/)
  assert.match(all.body, /event: end\ndata: \{\}\n\n$/)
  assert.doesNotMatch((await ask(s, path, { ...bearer(s), 'last-event-id': '0' })).body, /"started"/)
  // Alive while the process in the first line is: this one.
  const real = b.engine.readRun
  let alive = true
  b.engine.readRun = async (dir) => ({ ...await real(dir), state: alive ? 'running' : 'partial' })
  const live = ask(s, path, bearer(s))
  setTimeout(() => { appendFileSync(file, '{"t":"progress","states":77'); setTimeout(() => { appendFileSync(file, ',"edges":1,"depth":1,"elapsedMs":9}\n'); setTimeout(() => { alive = false }, 40) }, 40) }, 40)
  assert.match((await live).body, /id: 2\ndata: \{"t":"progress","states":77,"edges":1,"depth":1,"elapsedMs":9\}\n\nevent: end/)
})

test('the server ends by itself when nobody asks any more', async () => {
  const s = await startServer({ project: new Project(project().dir), engine: project().engine, lang: 'en', ui: (() => { const d = tempDir(); writeFileSync(join(d, 'index.html'), ''); return d })(), idleMs: 60 })
  await s.closed
})

test('the window gets a profile of its own; without such a browser the normal one opens a tab', async () => {
  const dir = tempDir(), browser = join(dir, 'chrome'), calls: [string, string[]][] = [], launch = async (c: string, a: string[]) => { calls.push([c, a]); return true }
  writeFileSync(browser, ''); chmodSync(browser, 0o755)
  assert.equal(await openWindow('http://127.0.0.1:1/', { profileDir: join(dir, 'p'), browsers: ['/nope', browser], launch }), 'window')
  assert.deepEqual(calls[0]![1].slice(0, 2), ['--app=http://127.0.0.1:1/', `--user-data-dir=${join(dir, 'p')}`])
  assert.equal(await openWindow('http://127.0.0.1:1/', { profileDir: join(dir, 'p'), browsers: [], platform: 'linux', launch }), 'tab')
  assert.equal(calls[1]![0], 'xdg-open')
  assert.equal(await openWindow('x', { profileDir: dir, browsers: [], platform: 'linux', launch: async () => false }), 'none')
  assert.ok(browsersOf('darwin', {}, '/h').some((p) => p.includes('Microsoft Edge')) && browsersOf('linux', { PATH: '/usr/bin' }, '/h').includes('/usr/bin/chromium'))
})

test('settings: the chosen language, only with the token', async (t) => {
  const b = project(), s = await serve(t, b, { language: 'de' })
  assert.equal((await ask(s, '/api/settings')).status, 401)
  assert.deepEqual(JSON.parse((await ask(s, '/api/settings', bearer(s))).body), { language: 'de' })
  assert.deepEqual(JSON.parse((await ask(await serve(t, b), '/api/settings', bearer(s))).body).language ?? 'refused', 'refused', 'the token of another server is no good')
})

test('open uses the page that is there already, leads it to the run, and says when it is too early', async (t) => {
  const b = project({ outcome: (id) => (id === 'one_discount' ? 'broken' : 'held') }), old = process.env.PATHSTORM_CACHE
  process.env.PATHSTORM_CACHE = tempDir('cache-')
  t.after(() => { if (old === undefined) delete process.env.PATHSTORM_CACHE; else process.env.PATHSTORM_CACHE = old })
  await agreed(b); await b.cli('explore', 'coupon')
  const s = await serve(t, b), forget = rememberServer(b.dir, s)
  const note = join(process.env.PATHSTORM_CACHE, 'servers', readdirSync(join(process.env.PATHSTORM_CACHE, 'servers'))[0]!)
  // Windows has no such bits and Node always reports 0o666 there. Who may read a file is in its access list, inherited from the user's folder.
  if (process.platform === 'win32') {
    const may = execFileSync('icacls', [note], { encoding: 'utf8' })
    assert.match(may, /:\(/)
    assert.doesNotMatch(may, /Everyone:|Authenticated Users:|BUILTIN\\Users:/, 'the token is for this user only')
  } else assert.equal(statSync(note).mode & 0o077, 0, 'the token is for this user only')

  const first = await b.cli('open', 'run-001', '--no-window', '--json')
  assert.deepEqual([first.json.opened, first.json.url], ['none', s.url('run-001')], 'the same server, no second one')
  assert.ok(b.log.some((l) => /this run is not done \(not confirmed: F1\).*belongs at the end/.test(l)))

  const heard: string[] = []
  const page = request({ host: '127.0.0.1', port: s.port, path: '/api/page', headers: bearer(s) }, (r) => { r.on('data', (d) => { heard.push(String(d)) }) })
  page.on('error', () => {}); page.end()
  while (heard.length === 0) await new Promise((done) => setTimeout(done, 5))
  const again = await b.cli('open', 'run-001', '--json')
  assert.equal(again.json.opened, 'already')
  while (heard.length < 2) await new Promise((done) => setTimeout(done, 5))
  assert.match(heard.join(''), /event: show\ndata: \{"runId":"run-001","language":"en"\}/)
  page.destroy()

  forget()
  assert.equal(await runningServer(b.dir, undefined, 'en'), null)
})

test('open has nothing to add once the work is closed', async (t) => {
  const b = project(), old = process.env.PATHSTORM_CACHE
  process.env.PATHSTORM_CACHE = tempDir('cache-')
  t.after(() => { if (old === undefined) delete process.env.PATHSTORM_CACHE; else process.env.PATHSTORM_CACHE = old })
  await agreed(b); await b.cli('explore', 'coupon')
  rememberServer(b.dir, await serve(t, b))
  assert.equal((await b.cli('open', 'run-001', '--no-window', '--json')).json.early, 'not closed')
  assert.equal((await b.cli('report', 'run-001', '--final')).code, 0)
  assert.equal((await b.cli('open', 'run-001', '--no-window', '--json')).json.early, null)
})

test('work closed with a bug nobody proved is closed for open as well, and the bug is named', async (t) => {
  const b = project({ outcome: (id) => (id === 'one_discount' ? 'broken' : 'held') }), old = process.env.PATHSTORM_CACHE
  process.env.PATHSTORM_CACHE = tempDir('cache-')
  t.after(() => { if (old === undefined) delete process.env.PATHSTORM_CACHE; else process.env.PATHSTORM_CACHE = old })
  await agreed(b); await b.cli('explore', 'coupon'); await b.cli('explore', 'coupon')
  rememberServer(b.dir, await serve(t, b))
  const early = async (run: string) => (await b.cli('open', run, '--no-window', '--json')).json.early
  assert.equal(await early('run-001'), 'not confirmed: F1')
  writeFileSync(join(b.dir, 'words.json'), JSON.stringify({ findings: [{ id: 'F1', summary: 's', actual: 'a', expected: 'e' }] }))
  assert.equal((await b.cli('report', 'run-001', '--words', 'words.json')).code, 1)
  await b.cli('report', 'run-001', '--final')
  assert.ok(b.log.some((l) => /^The work is closed/.test(l)) && b.log.some((l) => /^Closed without a proof in the real code: F1/.test(l)), b.log.join('\n'))
  // Both runs belong to the work the user agreed to, and "report --final" calls both closed.
  assert.deepEqual([await early('run-001'), await early('run-002')], [null, null])
  // A new ok begins new work.
  b.edit((d) => { d.goal = 'Something else.' })
  await agreed(b); await b.cli('explore', 'coupon')
  assert.equal(await early('run-003'), 'not confirmed: F1')
})

test('a browser that starts and dies at once is not an open window', async (t) => {
  const s = await serve(t, project()), url = s.url(), dir = tempDir(), dying = join(dir, 'chrome'), asked: string[] = []
  writeFileSync(dying, '#!/bin/sh\nkill -9 $$\n'); chmodSync(dying, 0o755)
  const page = (life: { open?: ReturnType<typeof request> }): Launch => async () => { life.open = request({ host: '127.0.0.1', port: s.port, path: '/api/page', headers: bearer(s) }, (r) => { r.on('error', () => {}); r.resume() }); life.open.on('error', () => {}); life.open.end(); return true }
  // The first program really starts and really dies; what the system does with a tab is played.
  const tryIt = (tab: Launch) => openWindow(url, { profileDir: join(dir, 'p'), browsers: [dying], platform: 'linux', arrived: () => pageArrived(url, 300),
    launch: async (c, a) => { asked.push(c); return c === dying ? await new Promise<boolean>((done) => { const p = spawn(c, a, { stdio: 'ignore' }); p.once('error', () => done(false)); p.once('spawn', () => done(true)) }) : tab(c, a) } })
  assert.equal(await tryIt(async () => true), 'none', 'both were started, no page ever called')
  assert.deepEqual(asked, [dying, 'xdg-open'], 'the tab is the second try')
  await expectWindow(url); await expectWindow(url, false)
  assert.equal(JSON.parse((await ask(s, '/api/show/', bearer(s))).body).windows, 0, 'the next open must try again')
  const life: { open?: ReturnType<typeof request> } = {}
  assert.equal(await tryIt(page(life)), 'tab')
  life.open!.destroy()
})

test('no window without a screen', () => {
  assert.equal(hasDisplay({}, 'linux'), false)
  assert.equal(hasDisplay({ DISPLAY: ':0' }, 'linux'), true)
  assert.equal(hasDisplay({ WAYLAND_DISPLAY: 'w' }, 'linux'), true)
  assert.equal(hasDisplay({}, 'darwin'), true)
  assert.equal(hasDisplay({ SSH_CONNECTION: 'x' }, 'darwin'), false)
})

test('open right after open: the window that is still starting counts, and it learns what was asked last', async (t) => {
  const b = project()
  await agreed(b); await b.cli('explore', 'coupon'); await b.cli('explore', 'coupon')
  const s = await serve(t, b), windows = async (run: string) => JSON.parse((await ask(s, `/api/show/${run}`, bearer(s))).body).windows
  assert.equal(await windows('run-001'), 0)
  await expectWindow(s.url('run-001'))
  assert.equal(await windows('run-002'), 1)
  const first = await new Promise<string>((done, fail) => {
    let text = ''
    const q = request({ host: '127.0.0.1', port: s.port, path: '/api/page', headers: bearer(s) }, (r) => { r.on('error', () => {}); r.on('data', (d) => { text += d; if (text.includes('data:')) { done(text); q.destroy() } }) })
    q.on('error', fail); q.end()
  })
  assert.match(first, /event: show\ndata: \{"runId":"run-002"/)
  for (let i = 0; i < 100 && await windows('run-001') > 0; i++) await new Promise((done) => setTimeout(done, 10))
  assert.equal(await windows('run-001'), 0, 'the window is closed again')
})

/** A request with a body, as the page sends it. */
const post = (s: LocalServer, path: string, body: string, headers: Record<string, string> = {}) => new Promise<Answer>((done, fail) => {
  const q = request({ host: '127.0.0.1', port: s.port, path, method: 'POST', headers: { ...bearer(s), 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(body)), ...headers } }, (r) => { let text = ''; r.on('data', (d) => { text += d }); r.on('end', () => done({ status: r.statusCode!, body: text, headers: r.headers })) })
  q.on('error', fail); q.end(body)
})

test('a decision: one row, one file, only with the token, from this page and about the list that is there', async (t) => {
  const b = project({ outcome: (id) => (id === 'one_discount' ? 'broken' : 'held') }), dir = join(b.dir, '.pathstorm/runs/run-001')
  await agreed(b); await b.cli('explore', 'coupon'); await b.cli('explore', 'coupon')
  const row = (id: string) => ({ id, happens: `${id} happens`, finding: 'F1', story: ['a'], known: 'new', status: 'possible', advice: 'x' })
  const hand = (rows: object[]) => { writeFileSync(join(b.dir, 'w.json'), JSON.stringify({ kind: 'scenarios', title: 'T', rows, notChecked: [] })); return b.cli('report', 'run-001', '--work', 'w.json') }
  assert.equal((await hand([row('S1'), row('S2')])).code, 1)
  const s = await serve(t, b), path = '/api/runs/run-001/decisions', shown = async () => JSON.parse((await ask(s, '/api/runs/run-001', bearer(s))).body).result.work
  const { id: work } = await shown(), say = (row: unknown, decision: unknown, more = {}) => JSON.stringify({ work, row, decision, ...more })

  assert.equal((await post(s, path, say('S1', 'plan'), { authorization: 'Bearer wrong' })).status, 401)
  assert.equal((await post(s, path, say('S1', 'plan'), { host: 'evil.example' })).status, 403)
  assert.equal((await post(s, path, say('S1', 'plan'), { origin: 'https://evil.example' })).status, 403)
  assert.equal((await post(s, path, say('S1', 'plan'), { 'content-type': 'text/plain' })).status, 415)
  for (const bad of ['', 'x', '[]', 'null', say('S1', 'delete'), say(1, 'plan'), say('S1', 'plan', { file: '../x' })]) assert.equal((await post(s, path, bad)).status, 400, bad)
  assert.equal((await post(s, path, say('S1', 'plan', { long: 'x'.repeat(3000) }))).status, 413)
  assert.equal((await post(s, path, say('S9', 'plan'))).status, 409)
  assert.equal((await post(s, path, say('__proto__', 'plan'))).status, 409)
  for (const other of ['/api/runs/run-002/decisions', '/api/runs/nope/decisions']) assert.equal((await post(s, other, say('S1', 'plan'))).status, 404, other)
  for (const other of ['/api/runs/run-001', '/api/runs/..%2frun-001/decisions', '/api/settings', '/', `${path}/x`]) assert.equal((await post(s, other, say('S1', 'plan'))).status, 405, other)
  assert.equal(existsSync(join(dir, 'decisions.json')), false, 'nothing was written so far')

  assert.deepEqual(JSON.parse((await post(s, path, say('S1', 'plan'))).body), { decisions: { S1: 'plan' } })
  await Promise.all([post(s, path, say('S2', 'no')), post(s, path, say('S1', 'known'))])
  assert.deepEqual((await shown()).decisions, { S1: 'known', S2: 'no' })
  assert.deepEqual(JSON.parse((await post(s, path, say('S1', null))).body), { decisions: { S2: 'no' } })
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'decisions.json'), 'utf8')), { S2: 'no' })
  assert.deepEqual(JSON.parse((await ask(s, '/api/runs', bearer(s))).body).runs.find((r: { runId: string }) => r.runId === 'run-001').work, { title: 'T', kind: 'scenarios', rows: 2, decided: 1 })

  // The agent hands in another list while the page still shows the old one.
  await hand([row('S1')])
  assert.equal((await post(s, path, say('S1', 'plan'))).status, 409)
  assert.deepEqual((await shown()).decisions, {})
})

test('results of "holds" are in the list, need the token, and are found by name only', async (t) => {
  const b = project(), s = await serve(t, b), id = 'held-20261231-120000-ab12'
  const side = { kind: 'holds', runs: 3, brokenSeen: false, lines: [], output: '' }, order = { id: 'o', kind: 'twice', steps: ['x'] }
  mkdirSync(join(b.dir, '.pathstorm/holds'), { recursive: true })
  const record = { schema: 1, runId: id, startedAt: '2026-12-31T12:00:00.000Z', finishedAt: '2026-12-31T12:01:00.000Z', again: 'x', settings: { mustNotHappen: 'charged twice' }, result: { verdict: 'unknown', breaking: { order, old: side, new: side }, neighbours: [], reasons: [], gaps: [], maybeWriters: [], doubts: {} } }
  writeFileSync(join(b.dir, `.pathstorm/holds/${id}.json`), JSON.stringify(record)); writeFileSync(join(b.dir, '.pathstorm/holds/held-20261231-120001-ab12.json'), '{"schema":1')
  assert.equal((await ask(s, `/api/runs/${id}`)).status, 401)
  const { runs } = JSON.parse((await ask(s, '/api/runs', bearer(s))).body) as { runs: { runId: string; held?: string; title: string }[] }
  assert.deepEqual(runs.map((r) => [r.runId, r.held, r.title]), [[id, 'unknown', 'charged twice']], 'a damaged result hides no other')
  assert.equal(JSON.parse((await ask(s, `/api/runs/${id}`, bearer(s))).body).held.runId, id)
  assert.equal((await ask(s, '/api/runs/held-20261231-120001-ab12', bearer(s))).status, 404)
  assert.equal((await ask(s, `/api/show/${id}`, bearer(s))).status, 200); assert.equal((await ask(s, '/api/show/held-20261231-120009-ab12', bearer(s))).status, 404)
})
