import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { engineFile, kitRoot, parseManifest, type EngineFile } from '../../src/engine/version.ts'
import { tempDir } from './helpers.ts'

const shipped = parseManifest(readFileSync(join(kitRoot, 'engine.json'), 'utf8')), old = shipped.current
/** The shipped entry under another version number. */
function manifest(version: string, change: (m: EngineFile) => void = () => {}): string {
  const text = JSON.stringify(shipped.versions[old]).replaceAll(old, version)
  const m: EngineFile = { current: version, minToolVersion: '0.0.0', versions: { [version]: JSON.parse(text) } }
  change(m)
  return JSON.stringify(m)
}
/** The choice is made when the module loads, so every case needs its own process. */
function ask(env: Record<string, string>) {
  const code = `const v = await import(${JSON.stringify(new URL('../../src/engine/version.ts', import.meta.url).href)}); const p = await import(${JSON.stringify(new URL('../../src/product.ts', import.meta.url).href)});
    console.log(JSON.stringify({ current: v.currentEngine, product: p.product.engineVersion, source: v.manifestSource, versions: Object.keys(v.engineFile.versions), lock: v.lockFile(v.currentEngine), older: v.lockFile(${JSON.stringify(old)}), nobody: v.lockFile('1.2.3') }))`
  return JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', env: { PATH: process.env.PATH, HOME: process.env.HOME, ...env } }))
}

test('the shipped manifest is valid, and its lock is engine/package.lock', () => {
  assert.equal(shipped.versions[old].lock, readFileSync(join(kitRoot, 'package.lock'), 'utf8'))
  assert.ok(engineFile.versions[old])
})

test('which manifest is used: environment, then a newer one in the cache, then the shipped one', () => {
  const cache = tempDir(), named = join(tempDir(), 'm.json'), env = { PATHSTORM_CACHE: cache }
  assert.deepEqual([ask(env).current, ask(env).source.from], [old, 'shipped'])

  writeFileSync(join(cache, 'engine.json'), manifest('999.0.0'))
  const newer = ask(env)
  assert.deepEqual([newer.current, newer.product, newer.source.from, newer.nobody], ['999.0.0', '999.0.0', 'cache', null])
  assert.ok(newer.versions.includes(old), 'the shipped version stays usable')
  assert.equal(newer.lock, join(cache, 'locks', '999.0.0.lock'))
  assert.match(readFileSync(newer.lock, 'utf8'), /refs\/tags\/v999\.0\.0"/)
  assert.equal(newer.older, join(kitRoot, 'package.lock'))

  for (const [text, why] of [
    [manifest('0.0.1'), /not newer/], ['{ half a file', /not valid JSON/], [manifest('999.0.0', (m) => { m.minToolVersion = '900.0.0' }), /needs version 900\.0\.0 of the tool/],
  ] as const) {
    writeFileSync(join(cache, 'engine.json'), text)
    const got = ask(env)
    assert.deepEqual([got.current, got.source.from], [old, 'shipped'])
    assert.match(got.source.passedOver, why)
  }

  writeFileSync(named, manifest('998.0.0'))
  writeFileSync(join(cache, 'engine.json'), manifest('999.0.0'))
  assert.deepEqual([ask({ ...env, PATHSTORM_ENGINE_MANIFEST: named }).current], ['998.0.0'])
  writeFileSync(named, 'nonsense')
  assert.throws(() => ask({ ...env, PATHSTORM_ENGINE_MANIFEST: named }), /not valid JSON/, 'a file named on purpose is never passed over silently')
})

test('a manifest from outside cannot name another place, another file or another library', () => {
  const pack = (m: EngineFile) => Object.values(m.versions['9.9.9'].packages)[0]
  const wrong: [string, (m: EngineFile) => void, RegExp][] = [
    ['version with a path', (m) => { m.versions['../../x'] = m.versions['9.9.9'] }, /not a version/],
    ['current with a path', (m) => { m.current = '../9.9.9' }, /not a version/],
    ['current not listed', (m) => { m.current = '9.9.8' }, /not listed/],
    ['http', (m) => { pack(m).url = pack(m).url.replace('https:', 'http:') }, /URL/],
    ['another repository', (m) => { pack(m).url = pack(m).url.replace('anomalyco', 'somebody') }, /URL/],
    ['a host that only begins alike', (m) => { pack(m).url = pack(m).url.replace('github.com', 'github.com.evil.example') }, /URL/],
    ['a way out of the release', (m) => { pack(m).url = pack(m).url.replace('/v9.9.9/', '/v9.9.9/../../../../x/') }, /URL/],
    ['file with a path', (m) => { pack(m).file = '../blood' }, /plain name/],
    ['short hash', (m) => { pack(m).sha256 = 'abc' }, /64 hex/],
    ['another program', (m) => { pack(m).program = '../../bin/sh' }, /program/],
    ['unknown system', (m) => { m.versions['9.9.9'].packages['../x'] = pack(m) }, /unknown system/],
    ['no lock', (m) => { delete (m.versions['9.9.9'] as { lock?: string }).lock }, /lock/],
    ['lock of another repository', (m) => { m.versions['9.9.9'].lock = m.versions['9.9.9'].lock.replace('anomalyco', 'somebody') }, /lock/],
    ['lock with a second library', (m) => { m.versions['9.9.9'].lock += 'LockedDep { name: "more" }' }, /lock/],
  ]
  parseManifest(manifest('9.9.9'))
  for (const [name, change, why] of wrong) assert.throws(() => parseManifest(manifest('9.9.9', change)), why, name)
})
