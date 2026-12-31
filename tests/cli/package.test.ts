import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
// @ts-expect-error a script without types
import { answerOf, npm } from '../../scripts/npm.mjs'
import { root, tempDir } from './helpers.ts'

/** Built in a copy, so a build running elsewhere is not disturbed. */
let copy = '', files: string[] = []
before(() => {
  copy = mkdtempSync(join(tmpdir(), 'pack-'))
  for (const f of ['src', 'engine', 'scripts', 'skills', 'templates', 'docs', 'tests', 'examples', 'package.json', 'tsconfig.json', 'LICENSE', 'README.md']) cpSync(join(root, f), join(copy, f), { recursive: true })
  if (existsSync(join(root, 'dist/ui'))) cpSync(join(root, 'dist/ui'), join(copy, 'dist/ui'), { recursive: true })
  symlinkSync(join(root, 'node_modules'), join(copy, 'node_modules'))
  mkdirSync(join(copy, 'dist/leftover'), { recursive: true })
  // npm runs "prepare" while packing even with --ignore-scripts; it would fetch and build the interface again.
  const own = JSON.parse(readFileSync(join(copy, 'package.json'), 'utf8')) as { scripts: Record<string, string> }
  delete own.scripts.prepare
  writeFileSync(join(copy, 'package.json'), JSON.stringify(own))
  execFileSync(process.execPath, ['scripts/build.mjs'], { cwd: copy, stdio: 'pipe' })
  files = (JSON.parse(execFileSync(...npm(['pack', '--dry-run', '--json', '--ignore-scripts', '--cache', join(copy, '.npm')]), { cwd: copy, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })) as { files: { path: string }[] }[])[0]!.files.map((f) => f.path)
})
after(() => rmSync(copy, { recursive: true, force: true }))

test('the package holds what the installed tool reads', () => {
  for (const f of ['examples/file-upload/code/upload.ts', 'examples/file-upload/code-fixed/upload.ts', 'examples/double-charge/code/convert.ts', 'examples/update-script/code/go-back.sh', 'examples/update-script/code-fixed/update.sh', 'engine/kit/disk.blood', 'examples/file-upload/story/prove.json', 'dist/cli/main.js', 'templates/holds/settings.json', 'templates/holds/php/play.php', 'templates/holds/python/new/pay.py', 'templates/holds/typescript/old/pay.ts', 'dist/bind/drivers/pathstorm.php', 'dist/bind/drivers/pathstorm_driver.py', 'dist/bind/drivers/pathstorm.ts', 'engine/engine.json', 'engine/main.blood', 'engine/package.blood', 'engine/package.lock', 'engine/kit/engine.blood', 'engine/kit/types.blood', 'engine/template/map.blood', 'engine/template/map.json', 'skills/pathstorm/SKILL.md', 'skills/pathstorm/docs/authoring.md', 'skills/pathstorm/docs/binding.md', 'LICENSE', 'package.json']) assert.ok(files.includes(f), `${f} is missing`)
  if (existsSync(join(root, 'dist/ui'))) for (const f of ['dist/ui/index.html', 'dist/ui/app.js', 'dist/ui/app.css', 'dist/ui/report.html']) assert.ok(files.includes(f), `${f} is missing`)
})

test('no tests, results of examples, sources, inner contract or stale files are in the package', () => {
  const allowed = [/^dist\/(bind|cli|engine|holds|mcp|questions|report|scenarios|server|setup|tests-out|ui|values)\//, /^dist\/(contract|names|product|room|words)\.(js|d\.ts)$/, /^examples\/[\w-]+\/(map\.blood|(map|words|work)(\.tr)?\.json)$/, /^examples\/[\w-]+\/code(-fixed)?\/[\w-]+\.(ts|sh)$/, /^examples\/file-upload\/story\/(bound\/)?[\w-]+\.(ts|json|diff)$/, /^engine\/(engine\.json|main\.blood|package\.(blood|lock))$/, /^engine\/(kit|template|locks)\//, /^templates\/holds\/(settings\.json|(php|python|typescript)\/((old|new)\/)?(pay|play)\.(php|py|ts))$/, /^skills\/pathstorm\/(docs\/)?[\w-]+\.md$/, /^(LICENSE|README\.md|package\.json)$/]
  assert.deepEqual(files.filter((f) => !allowed.some((a) => a.test(f))), [])
  assert.deepEqual(files.filter((f) => !/^dist\/engine\/selftest\.|^dist\/tests-out\/|^examples\/|^dist\/cli\/example\./.test(f) && /test|example|contract\.md|fixture|leftover/i.test(f)), [])
})

test('npm\'s answer is found behind the words of the build', () => {
  const said = '\n> pathstorm@0.1.0 prepare\n> node scripts/prepare.mjs\n\n{ not json\n'
  assert.deepEqual(answerOf(`${said}[\n  { "files": [] }\n]\n`), [{ files: [] }])
  assert.throws(() => answerOf(said), /gave no JSON answer/)
})

test('the built program runs from the packed files alone, through a link', () => {
  const to = join(tempDir(), 'installed')
  for (const f of files) cpSync(join(copy, f), join(to, f))
  symlinkSync(join(to, 'dist/cli/main.js'), join(to, 'pathstorm'))
  const cwd = tempDir(), home = tempDir('home-')
  const run = (...a: string[]) => execFileSync(process.execPath, [join(to, 'pathstorm'), ...a], { cwd, encoding: 'utf8', env: { ...process.env, HOME: home, USERPROFILE: home } })
  assert.equal(run('--version').trim(), JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version)
  assert.ok(existsSync(/copy next to your own driver: (.+)/.exec(run('bind', '--help'))![1]!))
  run('language', 'en')
  assert.match(run('new', 'orders', '--lang', 'en'), /The template is in/)
})
