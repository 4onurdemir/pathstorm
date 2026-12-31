import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { cpSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { prove, startTempMysql, type ProofOptions, type TempMysql } from '../../src/bind/index.ts'
import { carry, cleanUp, copy, languages, lastItem, shop, work, type Language } from './setup.ts'

const skip = languages.php.skip
let my: TempMysql
before(async () => { if (!skip) my = await startTempMysql({ parent: process.env.PATHSTORM_TEST_DIR }) })
after(async () => { await my?.stop(); cleanUp() })

type Change = [string, string, string]
const options = (more: Partial<ProofOptions> = {}, l: Language = 'php'): ProofOptions => ({
  old: { folder: join(shop, l, 'old') }, fixed: { folder: join(shop, l, 'fixed') }, carry: carry(l),
  driver: { command: languages[l].command, env: languages[l].env }, race: lastItem, db: my.db, repeats: 2, workDir: work, ...more,
})
const changed = (twin: 'old' | 'fixed', ...changes: Change[]) => ({ folder: copy('php', twin, changes).cwd })
const colours = (r: Awaited<ReturnType<typeof prove>>) => [r.overlappedOld.colour, r.serialOld.colour, r.overlappedFixed.colour]

for (const l of Object.keys(languages) as Language[]) {
  test(`${l}: three runs prove the bug and the fix`, { skip: languages[l].skip || skip }, async () => {
    const r = await prove(options({ repeats: 5 }, l))
    assert.equal(r.verdict, 'proven', JSON.stringify(r))
    assert.deepEqual(colours(r), ['red', 'green', 'green'])
    assert.ok(r.sweepFixed.length > 4)
    assert.deepEqual(readdirSync(work).filter((n) => n.startsWith('proof-')), [], 'copies are removed')
  })
}

test('PHP stays the same over 20 repeats', { skip }, async () => {
  const r = await prove(options({ repeats: 20 }))
  assert.deepEqual([r.overlappedOld.counts, r.serialOld.counts, r.overlappedFixed.counts],
    [{ red: 20, green: 0, invalid: 0 }, { red: 0, green: 20, invalid: 0 }, { red: 0, green: 20, invalid: 0 }])
})

test('a socket in the project folder is left out of the copy', { skip }, async () => {
  // A socket address may not be long, so the server binds from inside the folder.
  const old = changed('old')
  const holder = spawn(process.execPath, ['-e', "require('net').createServer().listen('live.sock', () => console.log('up'))"], { cwd: old.folder, stdio: ['ignore', 'pipe', 'inherit'] })
  try {
    await once(holder.stdout, 'data')
    assert.ok(lstatSync(join(old.folder, 'live.sock')).isSocket())
    const r = await prove(options({ old }))
    assert.equal(r.verdict, 'proven', JSON.stringify(r))
  } finally { holder.kill() }
})

test('old and fixed code can come from commits, and the user\'s tree is left alone', { skip }, async () => {
  const repo = mkdtempSync(join(work, 'repo-'))
  const git = (...a: string[]) => execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...a], { encoding: 'utf8' })
  git('init', '-q')
  for (const twin of ['old', 'fixed']) { cpSync(join(shop, 'php', twin), repo, { recursive: true }); git('add', '.'); git('commit', '-qm', twin) }
  writeFileSync(join(repo, 'shop.php'), 'work in progress')
  const before = [git('status', '--porcelain'), git('worktree', 'list'), readdirSync(repo).join()]
  const r = await prove(options({ old: { repo, ref: 'HEAD~1' }, fixed: { repo, ref: 'HEAD' } }))
  assert.equal(r.verdict, 'proven', JSON.stringify(r))
  assert.deepEqual([git('status', '--porcelain'), git('worktree', 'list'), readdirSync(repo).join()], before)
})

test('a bug that needs no overlap is called ordinary', { skip }, async () => {
  const r = await prove(options({ old: changed('old', ['shop.php', '$stock < 1 || ', '']) }))
  assert.equal(r.verdict, 'ordinary-bug', JSON.stringify(r))
})

test('a test that also passes on old code proves no fix', { skip }, async () => {
  const r = await prove(options({ old: { folder: join(shop, 'php/fixed') } }))
  assert.equal(r.verdict, 'not-shown', JSON.stringify(r))
})

test('waiting a little is not a fix', { skip }, async () => {
  const r = await prove(options({ fixed: changed('old', ['shop.php', "    $db->exec('UPDATE items SET stock = stock - 1", "    usleep(20000);\n    $db->exec('UPDATE items SET stock = stock - 1"]) }))
  assert.deepEqual([r.verdict, r.overlappedFixed.colour], ['fix-fails', 'red'], JSON.stringify(r))
})

test('a fix that only moves the window is found by holding elsewhere', { skip }, async () => {
  // Looks a second time, so the named point is safe, but the gap is still there one statement later.
  const r = await prove(options({
    race: { ...lastItem, holdA: { after: '^select status' } },
    fixed: changed('old',
      ['shop.php', '    $db->beginTransaction();\n    $stock', '    $stock'],
      ['shop.php', "        $db->rollBack();\n        return false;\n    }\n    $db->exec('UPDATE items SET stock = stock - 1 WHERE id = 1');", "        return false;\n    }\n    if ($db->query('SELECT stock FROM items WHERE id = 1')->fetchColumn() < 1) return false;\n    $db->exec('UPDATE items SET stock = stock - 1 WHERE id = 1');"],
      ['shop.php', "WHERE customer = ?\")->execute([$customer]);\n    $db->commit();", "WHERE customer = ?\")->execute([$customer]);"]),
  }))
  assert.equal(r.overlappedFixed.colour, 'green', JSON.stringify(r))
  assert.equal(r.verdict, 'fix-fails', JSON.stringify(r))
  assert.ok(r.sweepFixed.some((s) => /update items/i.test(s.at) && s.result.outcome === 'red'))
})

test('failures that are not the rule are never red', { skip }, async (t) => {
  const stock = '    $stock = (int)'
  const cases: [string, Partial<ProofOptions>][] = [
    ['does not parse', { old: changed('old', ['shop.php', 'function buy(', 'function buy((']) }],
    ['function that only the fix has', { old: changed('old', ['shop.php', stock, `    only_in_the_fix();\n${stock}`]) }],
    ['missing file', { old: changed('old', ['shop.php', '<?php', "<?php\nrequire 'nothing.php';"]) }],
    ['program not found', { driver: { command: ['no-such-program'] } }],
    ['driver not found', { carry: { 'driver.php': '/nowhere/driver.php' } }],
    ['setup step refused', { race: { ...lastItem, setup: ['cancel_ann'] } }],
    ['takes too long', { old: changed('old', ['shop.php', stock, `    sleep(60);\n${stock}`]), race: { ...lastItem, patienceMs: 700 }, driver: { command: ['php', 'driver.php'], timeoutMs: 700 } }],
    ['rule names something unknown', { race: { ...lastItem, rule: { id: 'x', text: 'x', holds: [{ left: { name: 'stok' }, op: '>=', right: { value: 0 } }] } } }],
    ['fails after breaking the rule', { old: changed('old', ['shop.php', "    $db->commit();\n    return true;\n}\n\nfunction cancel", "    $db->commit();\n    throw new Exception('mail server away');\n}\n\nfunction cancel"]) }],
    ['commit that is not there', { old: { repo: shop, ref: 'no-such-commit' } }],
    ['copy into itself', { workDir: join(work, 'inside/tmp'), old: { folder: join(work, 'inside') } }],
  ]
  mkdirSync(join(work, 'inside'), { recursive: true })
  for (const [name, more] of cases) {
    await t.test(name, async () => {
      const r = await prove(options(more))
      assert.deepEqual([r.verdict, r.overlappedOld.colour, r.overlappedOld.counts.red], ['cannot-compare', 'invalid', 0], JSON.stringify(r))
      assert.ok(r.overlappedOld.reasons.join().length > 5)
    })
  }
})

test('results that change between repeats are called unstable', { skip }, async () => {
  // Locks the row on every second race only.
  const r = await prove(options({
    repeats: 4,
    old: changed('old', ['shop.php', "'SELECT stock FROM items WHERE id = 1'", "'SELECT stock FROM items WHERE id = 1' . (flaky() ? ' FOR UPDATE' : '')"],
      ['shop.php', 'function buy(', "function flaky(): bool\n{\n    $n = (int) @file_get_contents('n') + 1;\n    file_put_contents('n', $n);\n    return intdiv($n - 1, 2) % 2 === 1;\n}\n\nfunction buy("]),
  }))
  assert.deepEqual([r.verdict, r.overlappedOld.colour], ['unstable', 'unstable'], JSON.stringify(r))
})
