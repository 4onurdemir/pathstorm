/** Scenarios on the real code, recipes, and the check of a written test: red for the right reason only, and never red because of the surroundings. */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { findMysqld, parseTransitions, startTempMysql, type DriverCommand, type TempMysql } from '../../src/bind/index.ts'
import type { MapDoc } from '../../src/contract.ts'
import { findEngine } from '../../src/engine/index.ts'
import type { Scenario } from '../../src/scenarios/index.ts'
import { caseOf, checkedText, checkTest, runCase, testWords, type Case, type Recipe, type Stepped } from '../../src/tests-out/index.ts'
import { copies, oneAfterAnother, overlapsIn } from '../../src/tests-out/run.ts'
import { cleanUp, copy, languages, work, type Language } from '../bind/setup.ts'
import { exportMap } from '../bind/shopMap.ts'
import { agreed, project, root } from '../cli/helpers.ts'

const skip = languages.php.skip
let my: TempMysql
before(async () => { if (!skip) my = await startTempMysql({ parent: process.env.PATHSTORM_TEST_DIR }) })
after(async () => { await my?.stop(); cleanUp() })

type S = { stock: number; ann: string; bob: string; A: string; B: string }
type Form = { lock?: boolean; blind?: boolean; idle?: boolean; breaks?: (s: S) => string[] }
/** Two buyers and one item. `lock`: looking waits for the other request. `blind`: nobody looks at the stock. */
const form = ({ lock, blind, idle, breaks = (s) => (s.stock < 0 ? ['oversold'] : []) }: Form = {}) => parseTransitions(exportMap({ stock: 1, ann: 'none', bob: 'none', A: 'idle', B: 'idle' } satisfies S,
  ([['A', 'B', 'ann'], ['B', 'A', 'bob']] as const).flatMap(([me, other, who]): [string, (s: S) => S | null][] => [
    [`look_${who}`, (s) => (s[me] !== 'idle' || (lock && s[other] === 'saw') || !(blind || s.stock > 0) ? null : { ...s, [me]: 'saw' })],
    [`take_${who}`, (s) => (s[me] !== 'saw' ? null : idle ? { ...s, [me]: 'over' } : { ...s, [me]: 'over', stock: s.stock - 1, [who]: 'paid' })],
  ])).map((line) => { const row = JSON.parse(line); return row.to ? JSON.stringify({ ...row, breaks: breaks(row.to) }) : line }))

const request = (who: string) => ({ call: `buy_${who}`, parts: [{ step: `look_${who}`, until: { before: '^\\s*update items' } }, { step: `take_${who}` }] })
const stepped: Stepped = { requests: { ann: request('ann'), bob: request('bob') }, notObserved: ['A', 'B'] }
const doc = { assumptions: [] } as unknown as MapDoc, overlap = ['look_ann', 'look_bob', 'take_ann', 'take_bob']
const caseFor = (steps: string[], forms: Form[], rule = 'oversold'): Case => caseOf({ id: 'S1', title: 'two buyers', steps: steps.map((step) => ({ step, actor: '', text: step, result: 'accepted' })), expected: [{ text: 'r', from: 'rule', rule }] } as unknown as Scenario, doc, forms.map(form), stepped)
const texts = { rules: { oversold: 'one item is never sold twice' }, steps: {} }
const go = (driver: DriverCommand, c: Case, more = {}) => runCase(c, { driver, stepped, db: my.db, texts, words: testWords.en, repeats: 2, ...more })

test('the same requests one after another: each kept together, what a person does stays where it was', () => {
  const o: Stepped = { requests: { up: { parts: [{ step: 'begin', until: { marker: 'm' } }, { step: 'end' }] }, job: { parts: [{ step: 'reads', until: { marker: 'm' } }, { step: 'removes' }] } }, byHand: ['ages'] }
  assert.deepEqual(oneAfterAnother(copies(['begin', 'ages', 'reads', 'cancel', 'removes'], o)), [['begin', 'ages', 'reads', 'removes', 'cancel'], ['begin', 'ages', 'cancel', 'reads', 'removes']])
  assert.deepEqual([['begin', 'reads', 'end'], ['begin', 'ages', 'end', 'reads'], ['begin', 'end', 'begin', 'end']].map((x) => overlapsIn(copies(x, o))), [true, false, false])
})

for (const l of Object.keys(languages) as Language[]) {
  test(`${l}: red on the faulty code with its reason shown, green on the code with a lock`, { skip: languages[l].skip || skip }, async () => {
    const c = caseFor(overlap, [{}, { lock: true }]), red = await go(copy(l, 'old'), c), green = await go(copy(l, 'fixed'), c)
    assert.equal(red.outcome, 'failed', JSON.stringify(red))
    assert.deepEqual([red.rules, red.at, red.step, red.oneAtATime, red.runs], [[{ id: 'oversold', text: 'one item is never sold twice' }], 4, 'take_bob', 'holds', 2])
    assert.match(red.overlaps[0]!.heldAt, /update items/i)
    assert.deepEqual(red.overlaps[0]!.meanwhile, ['look_bob'])
    assert.equal(green.outcome, 'passed', JSON.stringify(green))
    assert.ok(green.evidence.some((e) => /does not allow this order: "look_bob" had to wait \(row lock on items/.test(e)), JSON.stringify(green))
  })
}

test('a break that needs no overlap, another rule, or a rule nobody can see is "not certain"', { skip }, async () => {
  const blind = copy('php', 'old', [['shop.php', '$stock < 1 || ', '']]), alone = await go(blind, caseFor(overlap, [{}, { blind: true }]))
  assert.deepEqual([alone.outcome, alone.oneAtATime], ['uncertain', 'breaks'], JSON.stringify(alone))
  const other = await go(copy('php', 'old'), caseFor(overlap, [{}], 'refunded'))
  assert.equal(other.outcome, 'uncertain'); assert.match(other.reason!, /another rule broke.*oversold instead of refunded/)
  // Two forms of the map show the same and disagree about the rule.
  const unseen = await go(copy('php', 'old'), caseFor(overlap, [{}, { breaks: () => [] }]))
  assert.equal(unseen.outcome, 'uncertain'); assert.match(unseen.reason!, /does not show whether the rule holds/)
  const strange = await go(copy('php', 'old', [['shop.php', 'stock = stock - 1', 'stock = stock - 7']]), caseFor(overlap, [{}]))
  assert.equal(strange.outcome, 'uncertain'); assert.match(strange.reason!, /a state the map does not know: \{"stock":-6/)
})

test('a request that slips past its point proves nothing, on faulty and on repaired code', { skip }, async () => {
  for (const twin of ['old', 'fixed'] as const) {
    const r = await go(copy('php', twin, [['shop.php', 'UPDATE items SET stock = stock - 1', 'UPDATE `items` SET stock = stock - 1']]), caseFor(overlap, [{}, { lock: true }]))
    assert.equal(r.outcome, 'uncertain', JSON.stringify(r)); assert.match(r.reason!, /without reaching the point/)
  }
  // The map has the second step and nothing to see in it: that must not pass for a step that ran.
  const silent = await go(copy('php', 'old', [['shop.php', '$stock < 1 || ', 'true || ']]), caseFor(overlap, [{ idle: true }]))
  assert.equal(silent.outcome, 'uncertain', JSON.stringify(silent)); assert.match(silent.reason!, /without reaching the point/)
})

test('trouble around the code is never a failure, even after the rule was broken once', { skip }, async () => {
  const c = caseFor(overlap, [{}, { lock: true }]), one = async (change: [string, string, string][], more = {}) => { const r = await go(copy('php', 'old', change), c, more); return [r.outcome, r.reason] as const }
  const commit = '    $db->commit();\n    return true;'
  for (const [change, more, why] of [
    [[['shop.php', commit, `    $db->commit();\n    throw new Exception('mail service down');`]], {}, /mail service down/],
    [[['shop.php', commit, `    $db->commit();\n    exit(3);`]], {}, /driver stopped/],
    [[['shop.php', 'function buy(', 'function buy((']], {}, /driver stopped|syntax/i],
    [[['driver.php', '// more setup', "$db->exec('SELECT 1 FROM nowhere');"]], {}, /nowhere/],
    [[['driver.php', 'VALUES (1, 1)', 'VALUES (1, 5)']], {}, /not where the map starts/],
    [[], { db: { ...my.db, port: 1 } }, /cannot reach/],
    [[], { driver: { command: ['no-such-program'], cwd: work } }, /could not start/],
  ] as [[string, string, string][], object, RegExp][]) {
    const [outcome, reason] = await one(change, more)
    assert.equal(outcome, 'not-built', reason); assert.match(reason!, why)
  }
  const [outcome, reason] = await one([['driver.php', '// more setup', "$n = (int) @file_get_contents('n'); file_put_contents('n', $n + 1); if ($n) throw new Exception('disk full');"]])
  assert.equal(outcome, 'uncertain'); assert.match(reason!, /oversold \(4\); .*disk full/s)
})

/** A stand-in for a project's test: says these lines and ends with this code. Each argument belongs to one order. */
const script = (overlap: [string[], number], alone: [string[], number] = [['started', 'rule oversold holds'], 0]) => {
  const say = ([lines, code]: [string[], number]) => `{ for (const l of ${JSON.stringify(lines)}) console.log('PATHSTORM S1 ' + l); process.exitCode = ${code} }`
  const file = join(mkdtempSync(join(work, 'said-')), 'said.cjs')
  writeFileSync(file, `if (process.env.PATHSTORM_ORDER === 'alone') ${say(alone)} else ${say(overlap)}`)
  return `"${process.execPath}" "${file}"`
}
const recipe = { id: 'S1', lang: 'en', expect: 'red', rules: [{ id: 'oversold', text: '', harm: '' }], overlaps: [{}] } as unknown as Recipe
const check = (command: string, more = {}) => checkTest({ recipe, command, old: work, repo: work, repeats: 2, ...more })
const broken = ['started', 'overlap', 'rule oversold broken'], holds = ['started', 'overlap', 'rule oversold holds']

test('a red test counts only with the overlap, the right rule, and green one after another', async () => {
  for (const [command, kind, why] of [
    [script([broken, 1]), 'right-reason', undefined],
    [script([broken, 1], [['started', 'rule oversold broken'], 1]), 'other-reason', /overlap is not the reason/],
    [script([broken, 1], [broken, 1]), 'uncertain', /still overlaps/],
    [script([broken, 1], [[], 1]), 'uncertain', /never said "started"/],
    [script([['started', 'rule oversold broken'], 1]), 'uncertain', /did not say that the requests overlapped/],
    [script([['started', 'rule oversold broken', 'overlap'], 1]), 'uncertain', /did not say that the requests overlapped/],
    [script([['started', 'waited', 'rule oversold broken'], 1]), 'uncertain', /did not say that the requests overlapped/],
    [script([['started', 'overlap', 'rule refunded broken'], 1]), 'other-reason', /broken rule is refunded/],
    [script([holds, 1]), 'other-reason', /failed at something else/],
    [script([[...holds, 'rule oversold broken'], 1]), 'uncertain', /both/],
    [script([['started', 'overlap'], 1]), 'uncertain', /nothing about the rule/],
    [script([['started'], 1]), 'not-built', /before the rule was judged/],
    [script([[], 1]), 'not-built', /never said "started" \(exit 1\)/],
    [script([[], 0]), 'uncertain', /perhaps no test ran/],
    [script([broken, 0]), 'uncertain', /still passes/],
    [script([['started', 'rule oversold holds'], 0]), 'uncertain', /did not say that the requests overlapped/],
    [script([['started', 'waited', 'rule oversold holds'], 0]), 'green', /does not show the bug/],
    // The number is the shell's: cmd.exe has another one.
    ['no-such-command-here', 'not-built', process.platform === 'win32' ? /exit 1\)/ : /exit 127/],
  ] as [string, string, RegExp | undefined][]) {
    const c = await check(command), said = checkedText(c, recipe)
    assert.equal(c.kind, kind, said); if (why) assert.match(c.why!, why); else assert.deepEqual([c.good, c.alone!.kind], [true, 'green'])
  }
})

test('changing results are "unstable", a test without an end is stopped with what it started, source text is no evidence', async () => {
  const dir = mkdtempSync(join(work, 'flaky-')), put = (name: string, text: string) => { writeFileSync(join(dir, name), text); return `"${process.execPath}" "${join(dir, name)}"` }
  const flaky = put('flaky.cjs', `const fs = require('fs'); const n = fs.existsSync('n'); fs.writeFileSync('n', ''); for (const l of ['started', 'overlap', 'rule oversold ' + (n ? 'holds' : 'broken')]) console.log('PATHSTORM S1 ' + l); process.exitCode = n ? 0 : 1`)
  assert.deepEqual([(await check(flaky, { old: dir })).kind], ['unstable'])
  const hangs = put('hangs.cjs', `const c = require('child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'inherit' }); require('fs').writeFileSync('pid', String(c.pid)); console.log('PATHSTORM S1 started'); setInterval(() => {}, 1000)`)
  const late = await check(hangs, { old: dir, timeoutMs: 1000 })
  assert.equal(late.kind, 'not-built'); assert.match(late.why!, /no end after 1 s/)
  // A killed process stays listed until the system collects it, which takes a moment on a busy machine.
  const left = Number(readFileSync(join(dir, 'pid'), 'utf8')), listed = () => { try { process.kill(left, 0); return true } catch { return false } }
  for (let i = 0; i < 100 && listed(); i++) await new Promise((done) => setTimeout(done, 50))
  assert.equal(listed(), false)
  const quoted = put('quoted.cjs', `console.log("  > print('PATHSTORM S1 started')\\n E  PATHSTORM S1 rule oversold broken expected"); process.exitCode = 1`)
  assert.equal((await check(quoted, { old: dir })).kind, 'not-built')
  // Behind the signs that test runners put before a line it is still found, and the file wins over the screen.
  const file = put('file.cjs', `const fs = require('fs'); if (process.env.PATHSTORM_ORDER !== 'alone') { for (const l of ${JSON.stringify(broken)}) console.log('#   PATHSTORM S1 ' + l); process.exitCode = 1 } else { console.log('PATHSTORM S1 overlap'); fs.appendFileSync(process.env.PATHSTORM_EVIDENCE, 'PATHSTORM S1 started\\nPATHSTORM S1 rule oversold holds\\n') }`)
  assert.equal((await check(file, { old: dir })).kind, 'right-reason')
})

test('a process that outlives the test and holds its output does not hold the command', () => {
  // A server in a group of its own, as on Windows, where there are no groups. It ends by itself, so nothing stays behind.
  const dir = mkdtempSync(join(work, 'server-')), server = join(dir, 'server.cjs'), main = join(dir, 'main.mjs')
  writeFileSync(server, `require('child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 15000)'], { stdio: 'inherit', detached: true }).unref(); for (const l of ${JSON.stringify(broken)}) console.log('PATHSTORM S1 ' + l); process.exitCode = 1`)
  writeFileSync(main, `import { checkTest } from ${JSON.stringify(pathToFileURL(join(root, 'src/tests-out/check.ts')).href)}
const c = await checkTest({ recipe: ${JSON.stringify({ ...recipe, overlaps: [] })}, command: ${JSON.stringify(`"${process.execPath}" "${server}"`)}, old: ${JSON.stringify(dir)}, repo: ${JSON.stringify(dir)}, repeats: 2 })
console.log(c.kind)`)
  const from = performance.now(), r = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', main], { encoding: 'utf8', timeout: 40_000 })
  assert.equal(r.stdout.trim(), 'right-reason', r.stderr)
  assert.ok(performance.now() - from < 12_000, 'it waited for the server')
})

test('a commit is unpacked, with the test put over it, and the repaired folder has to turn green', async () => {
  const repo = mkdtempSync(join(work, 'repo-')), git = (...a: string[]) => assert.equal(spawnSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a]).status, 0)
  git('init', '-q'); writeFileSync(join(repo, 'bug'), 'yes'); git('add', '.'); git('commit', '-qm', 'old'); writeFileSync(join(repo, 'bug'), 'no')
  writeFileSync(join(repo, 't.cjs'), `const bad = process.env.PATHSTORM_ORDER !== 'alone' && require('fs').readFileSync('bug', 'utf8') === 'yes'; for (const l of ['started', ...(process.env.PATHSTORM_ORDER === 'alone' ? [] : ['overlap']), 'rule oversold ' + (bad ? 'broken' : 'holds')]) console.log('PATHSTORM S1 ' + l); process.exitCode = bad ? 1 : 0`)
  const command = `"${process.execPath}" t.cjs`, carry = { 't.cjs': join(repo, 't.cjs') }
  const c = await check(command, { old: 'HEAD', fixed: repo, repo, carry })
  assert.deepEqual([c.kind, c.fixed!.kind, c.good], ['right-reason', 'green', true])
  const still = await check(command, { old: 'HEAD', fixed: 'HEAD', repo, carry })
  assert.deepEqual([still.kind, still.fixed!.kind, still.good], ['right-reason', 'right-reason', false])
  assert.equal(readFileSync(join(repo, 'bug'), 'utf8'), 'no', 'the project itself stays as it is')
})

const real = !await findEngine() ? 'the engine is not installed' : !findMysqld() ? 'no mysqld here' : languages.ts.skip
test('file-upload: the recipe, the driver runs and the test an agent wrote agree about two bugs', { skip: real }, async () => {
  const b = project({}, true), from = join(root, 'examples/file-upload'), bind = JSON.parse(readFileSync(join(from, 'story/bind.json'), 'utf8')), own = join(b.dir, '.pathstorm/maps/file-upload/bind.json')
  await b.cli('example', 'file-upload')
  assert.equal((await b.cli('testcheck', 'file-upload', '--scenario', 'S1', '--command', 'true')).code, 6, 'the recipe comes first')
  for (const [name, code, edit] of [['old', 'code', ''], ['new', 'code-fixed', ''], ['disk', 'code', "throw new Error('disk full'); "]] as const) {
    const dir = join(b.dir, name); mkdirSync(dir)
    for (const [f, to] of [[`${code}/upload.ts`, 'upload.ts'], ['story/bound/driver.ts', 'driver.ts'], ['story/bound/platform.ts', 'platform.ts'], ['story/keptTest.ts', 'kept.test.ts']] as const) writeFileSync(join(dir, to), readFileSync(join(from, f), 'utf8').replace('writeFileSync(`disk', `${edit}writeFileSync(\`disk`))
    cpSync(join(root, 'src/bind/drivers/pathstorm.ts'), join(dir, 'pathstorm.ts'))
    writeFileSync(join(b.dir, `${name}.json`), JSON.stringify({ ...bind, driver: { ...bind.driver, cwd: name, env: languages.ts.env } }))
  }
  // Without settings the actors of the map say who meets whom, with them the exact point is known.
  const plain = (await b.cli('tests', 'file-upload', '--scenario', 'S2,S3', '--json')).json.recipes as Recipe[]
  assert.deepEqual([plain[0]!.requestsFrom, plain[0]!.expect, plain[1]!.expect], ['actors', 'red', 'green'])
  assert.deepEqual(plain[0]!.overlaps.map((o) => [o.request, o.after, o.meanwhile, o.then]), [['Cleanup job', 3, [4], 5]])
  assert.deepEqual([plain[0]!.alone, plain[1]!.alone], [[[1, 2, 3, 5, 4], [1, 2, 4, 3, 5]], [[1, 2, 4, 3]]])
  assert.match(plain[0]!.steps[4]!.refs[0]!.file, /upload\.ts$/); assert.equal(plain[0]!.steps[4]!.refs[0]!.line, 35)
  assert.deepEqual([plain[0]!.end.today, plain[0]!.end.repaired!].map((e) => e.find((x) => x.name === 'quota used')!.value), [-1, 0])
  cpSync(join(b.dir, 'old.json'), own)
  const exact = await b.cli('tests', 'file-upload', '--scenario', 'S1,S2')
  assert.equal(exact.code, 0); assert.match(exact.out, /Hold "cleanup" after step 3\. Do step 4 completely.*before the statement that matches \/set status = 'expired'\/i/)
  assert.equal(exact.out.split('Common mistakes').length, 2, 'what is the same for all is said once')

  const run = async (config: string, ...more: string[]) => { const r = await b.cli('tests', 'file-upload', '--run', '--config', config, '--json', ...more); return { code: r.code, json: r.json, got: r.json.results.map((x: any) => `${x.id} ${x.outcome} ${x.rules?.[0].id ?? ''}`.trim()) } }
  const old = await run('old.json', '--top', '2'), fixed = await run('new.json', '--scenario', 'S1,S2'), disk = await run('disk.json', '--scenario', 'S1')
  assert.deepEqual([old.code, old.got], [1, ['S1 failed finished_stays', 'S2 failed quota_is_right']], JSON.stringify(old.json))
  assert.deepEqual([fixed.code, fixed.got], [0, ['S1 passed', 'S2 passed']])
  assert.deepEqual([disk.code, disk.got], [4, ['S1 not-built']]); assert.match(disk.json.results[0].reason, /disk full/)

  b.ctx.env = { ...process.env, ...languages.ts.env, TEST_DB_PORT: String(my.db.port), TEST_DB_PASSWORD: my.db.password }
  const judged = async (id: string, change?: [string, string], older = 'old') => {
    if (change) { const f = join(b.dir, older, 'kept.test.ts'), text = readFileSync(f, 'utf8'); assert.ok(text.includes(change[0])); mkdirSync(join(b.dir, 'odd'), { recursive: true }); cpSync(join(b.dir, older, 'upload.ts'), join(b.dir, 'odd/upload.ts')); writeFileSync(join(b.dir, 'odd/kept.test.ts'), text.replace(change[0], change[1])) }
    const r = await b.cli('testcheck', 'file-upload', '--scenario', id, '--old', change ? 'odd' : older, '--fixed', 'new', '--repeats', '2', '--json', '--command', `node --test --test-name-pattern="${id}:" kept.test.ts`)
    return [r.code, r.json.kind, r.json.alone?.kind, r.json.fixed?.kind]
  }
  assert.deepEqual(await judged('S1'), [0, 'right-reason', 'green', 'green'])
  assert.deepEqual(await judged('S2'), [0, 'right-reason', 'green', 'green'])
  assert.deepEqual(await judged('S1', ['process.env.TEST_DB_PORT', '1']), [4, 'not-built', undefined, 'green'], 'no database')
  assert.deepEqual(await judged('S1', ['writeFileSync(join(folder, id), body)', "{ throw new Error('disk full') }"]), [4, 'not-built', undefined, 'green'], 'the stand-in fails')
  assert.deepEqual(await judged('S2', ["verdict('S2', 'quota_is_right'", "verdict('S2', 'no_orphan_file'"]), [1, 'other-reason', undefined, 'green'], 'the wrong rule')
  assert.deepEqual(await judged('S1', undefined, 'new'), [1, 'green', undefined, 'green'], 'the bug is not in this code')
})

test('the commands say what is missing before anything runs', async () => {
  const b = project()
  assert.equal((await b.cli('tests', 'coupon')).code, 3, 'waits for the ok')
  assert.equal((await b.cli('testcheck', 'coupon', '--scenario', 'S1', '--command', 'touch started')).code, 3)
  await agreed(b)
  assert.equal((await b.cli('tests', 'coupon', '--run')).code, 6, 'no bind.json')
  writeFileSync(join(b.map, 'bind.json'), JSON.stringify({ driver: { command: ['touch', 'started'] }, database: 'temporary' }))
  assert.match((await b.cli('tests', 'coupon', '--run')).err, /needs "stepped" and "database"/)
  assert.match((await b.cli('tests', 'coupon', '--top', '0')).err, /--top must be a whole number/)
  assert.match((await b.cli('testcheck', 'coupon', '--scenario', 'S1')).err, /--command is missing/)
  assert.equal((await b.cli('testcheck', 'coupon', '--scenario', 'S1', '--command', 'touch started')).code, 6, 'no recipe yet')
  assert.equal(existsSync(join(b.dir, 'started')), false)
})
