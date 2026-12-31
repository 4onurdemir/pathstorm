import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test, type TestContext } from 'node:test'
import { product } from '../../src/product.ts'
import { isNewer, look, readManifest, switchTo, type Try } from '../../src/setup/update.ts'
import { join, project, readFileSync, tempDir, writeFileSync } from './helpers.ts'

const here = `${process.platform}-${process.arch}`
const lock = (v: string) => `Lock { deps: [ LockedDep { name: "verify" url: "https://github.com/anomalyco/blood.git" ref: "refs/tags/v${v}" commit: "${'c'.repeat(40)}" hash: "blake3:${'d'.repeat(64)}" path: "pkg/verify" } ] }`
const manifest = (more: object = {}, version: object = {}, archive: object = {}) => ({
  minToolVersion: '0.0.0', current: '9.9.9',
  versions: { '9.9.9': { tag: 'v9.9.9', lock: lock('9.9.9'), packages: { [here]: { file: 'blood.tar.gz', url: 'https://github.com/anomalyco/blood/releases/download/v9.9.9/blood.tar.gz', sha256: 'a'.repeat(64), program: 'blood', ...archive } }, ...version } }, ...more,
})
async function repository(t: TestContext, body: string, status = 200) {
  const asked: string[] = [], s = createServer((q, r) => { asked.push(q.url!); r.writeHead(status); r.end(body) })
  await new Promise<void>((done) => s.listen(0, '127.0.0.1', done))
  t.after(() => s.close())
  return { url: `http://127.0.0.1:${(s.address() as AddressInfo).port}/engine.json`, asked }
}

test('update --check only reports, and asks for one file', async (t) => {
  const r = await repository(t, JSON.stringify(manifest())), b = project()
  b.ctx.env.PATHSTORM_MANIFEST_URL = r.url
  const c = await b.cli('update', '--check')
  assert.equal(c.code, 0)
  assert.match(c.out, new RegExp(`9\\.9\\.9\\. In use: ${product.engineVersion}`))
  assert.deepEqual(r.asked, ['/engine.json'])
  await b.cli('doctor')
  assert.equal(r.asked.length, 1, 'doctor stays offline')
  assert.match((await b.cli('doctor', '--online')).out, /newer engine is available: 9\.9\.9/)
})

const older = { '0.0.1': JSON.parse(JSON.stringify(manifest().versions['9.9.9']).replaceAll('9.9.9', '0.0.1')) }
test('a manifest for newer tools, an older engine and the same engine install nothing', async (t) => {
  for (const [body, code, text] of [[manifest({ minToolVersion: '99.0.0', versions: 'in a new shape' }), 6, /needs version 99\.0\.0 of this tool/], [manifest({ current: '0.0.1', versions: older }), 0, /is the newest checked version/]] as const) {
    const r = await repository(t, JSON.stringify(body)), b = project()
    b.ctx.env.PATHSTORM_MANIFEST_URL = r.url
    const u = await b.cli('update')
    assert.equal(u.code, code); assert.match(u.out, text)
  }
  assert.ok(isNewer('0.0.100', '0.0.28') && !isNewer('0.0.28', '0.0.28') && !isNewer('0.0.9', '0.0.28'))
})

test('unusable manifests are refused with a reason', async (t) => {
  for (const [body, why] of [
    ['<html>', /not valid JSON/], [manifest({ current: '9.9.9; rm -rf' }), /"current" is not a version/], [manifest({}, { lock: undefined }), /lock file text is missing/], [manifest({}, { packages: {} }), /has no package/],
    [manifest({}, {}, { url: 'http://github.com/anomalyco/blood/releases/download/x' }), /URL must be/], [manifest({}, {}, { url: 'https://evil.example/blood.tar.gz' }), /URL must be/], [manifest({}, {}, { sha256: 'x' }), /64 hex/], [manifest({}, {}, { program: '../../bin/sh' }), /unknown program path/],
  ] as const) assert.throws(() => readManifest(typeof body === 'string' ? body : JSON.stringify(body), '1.0.0', here), why)
  const r = await repository(t, 'gone', 404), o = { have: '0.0.28', toolVersion: '1.0.0', platform: here }
  await assert.rejects(look({ ...o, url: r.url }), /answered 404/)
  await assert.rejects(look({ ...o, url: 'http://example.com/x' }), /not an HTTPS address/)
})

for (const meantime of [true, false]) test(`a slow update ${meantime ? 'never replaces a newer engine that was put in use meanwhile' : 'after an older one switches (control)'}`, async () => {
  const cache = tempDir(), file = join(cache, 'engine.json'), of = (v: string) => JSON.stringify(manifest()).replaceAll('9.9.9', v)
  if (!meantime) writeFileSync(file, of('9.9.8'))
  const r = await switchTo({ manifest: of('9.9.9'), version: '9.9.9', cache, env: {}, attempt: async (_, args) => { if (meantime && args[0] === 'selftest') writeFileSync(file, of('9.9.10')); return args[0] === 'doctor' ? { code: 0, out: JSON.stringify({ checks: [{ id: 'engine', ok: true, text: 'Blood 9.9.9' }] }) } : { code: 0, out: '' } } })
  assert.equal(r.ok, !meantime)
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).current, meantime ? '9.9.10' : '9.9.9')
})

test('the new engine is used only after it was installed and passed the self test', async () => {
  const installed = (ok: boolean) => ({ code: 0, out: `${JSON.stringify({ checks: [{ id: 'engine', ok, text: 'Blood 9.9.9' }] })}\n` })
  const go = async (attempt: Try) => { const cache = tempDir(); writeFileSync(join(cache, 'engine.json'), 'old'); const r = await switchTo({ manifest: 'new', version: '9.9.9', cache, env: { PATHSTORM_ENGINE_ARCHIVE: '/old' }, attempt }); return { r, now: readFileSync(join(cache, 'engine.json'), 'utf8'), files: readdirSync(cache).filter((f) => f !== 'engine.lock') } }
  const asked: string[][] = []
  const good = await go(async (env, args) => { assert.equal(readFileSync(env.PATHSTORM_ENGINE_MANIFEST!, 'utf8'), 'new'); assert.equal(env.PATHSTORM_ENGINE_ARCHIVE, undefined); asked.push(args); return args[0] === 'doctor' ? installed(true) : { code: 0, out: '' } })
  assert.deepEqual([good.r.ok, good.now, good.files], [true, 'new', ['engine.json']])
  assert.deepEqual(asked.map((a) => a[0]), ['doctor', 'selftest'])
  for (const [attempt, why] of [
    [async (_: unknown, a: string[]) => (a[0] === 'doctor' ? installed(true) : { code: 5, out: 'FAIL planted fault' }), /self test failed[\s\S]*planted fault/],
    [async () => ({ code: 6, out: JSON.stringify({ error: 'the engine archive does not match its SHA-256.' }) }), /does not match its SHA-256/],
    [async () => ({ code: 0, out: JSON.stringify({ checks: [{ id: 'engine', ok: true, text: 'Blood 0.0.28' }] }) }), /instead of the new version/],
    [async () => ({ code: null, out: 'killed' }), /killed/],
  ] as [Try, RegExp][]) {
    const bad = await go(attempt)
    assert.equal(bad.now, 'old'); assert.deepEqual(bad.files, ['engine.json'])
    assert.match((bad.r as { why: string }).why, why)
  }
})
