/** Fix comparison, export, install checks, shipped examples. */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import type { Exploration, Result, RunEvent } from '../../src/contract.ts'
import { compileMap } from '../../src/engine/compile.ts'
import { parseTransitions } from '../../src/bind/transitions.ts'
import { checkMap, exploreMap, exportTransitions, readStamp } from '../../src/engine/explore.ts'
import { archiveFor, ensureEngine, EngineMissing, unpackCommands } from '../../src/engine/toolchain.ts'
import { currentEngine, engineFile } from '../../src/engine/version.ts'
import { doc, source, tempDir, writeMap } from './helpers.ts'

const root = join(import.meta.dirname, '../..')

test('the template is ready to run', async () => {
  const report = await checkMap(join(root, 'engine/template'))
  assert.deepEqual([report.ok, report.problems], [true, []])
  const e = (await exploreMap(join(root, 'engine/template'), { withoutApproval: true, runDir: null })).explorations[0]
  assert.equal(e.verdict, 'NO_BUG_PATH', e.reason)
})

/** Everything of a stored result that must come out the same again. */
const stable = (r: Result) => ({ ...r, runId: '', startedAt: '', finishedAt: '', explorations: r.explorations.map((e: Exploration) => ({ ...e, elapsedMs: 0 })) })
for (const [name, file, after] of [
  ['file-upload', 'result.json', undefined], ['double-charge', 'result.json', undefined], ['double-charge', 'result-first-fix.json', ['reuse']],
  ['update-script', 'result.json', undefined],
] as const) {
  test(`example ${name}: ${file} is what a run gives today`, async () => {
    const stored = JSON.parse(readFileSync(join(root, 'examples', name, file), 'utf8')) as Result
    const now = await exploreMap(join(root, 'examples', name), { withoutApproval: true, runDir: null, after: after && [...after] })
    assert.deepEqual(stable(JSON.parse(JSON.stringify(now))), stable(stored))
  })
}

test('example double-charge: the first fix breaks other rules, the second holds', async () => {
  const read = (file: string) => JSON.parse(readFileSync(join(root, 'examples/double-charge', file), 'utf8')) as Result
  const broken = (e: Exploration) => e.rules.filter((r) => r.outcome === 'broken').map((r) => r.id)
  const first = read('result-first-fix.json').explorations, second = read('result.json').explorations
  assert.deepEqual([first[0].verdict, broken(first[0])], ['POSSIBLE_BUG', ['charged_once']])
  assert.deepEqual([first[1].verdict, broken(first[1])], ['POSSIBLE_BUG', ['page_not_taken_away']])
  assert.ok(first[1].stuck.count > 0)
  assert.deepEqual([second[1].verdict, broken(second[1])], ['NO_BUG_PATH', []])
})

test('the export is readable by the binding part and holds refused steps', async () => {
  const lines = await exportTransitions(writeMap(doc(), source())), map = parseTransitions(lines)
  // Never one string: a large map is longer than a string can be.
  assert.ok(Array.isArray(lines) && lines.every((l) => !l.includes('\n')))
  assert.deepEqual(parseTransitions(lines.join('\n')), map)
  assert.deepEqual(map.head.steps, ['pay', 'ship', 'again'])
  // Nothing is paid yet, so the work is open.
  assert.equal(map.head.done, false)
  assert.deepEqual(map.head.start, { paid: 0, shipped: false, asked: 0 })
  assert.equal(map.states.size, 5)
  // Five states, three steps. One of the fifteen lines is not a refusal of the code but a full bound.
  assert.deepEqual([map.transitions, map.atBound], [14, 1])
  assert.deepEqual(map.next.get(map.start)!.get('ship')!.map((r) => r.accepted), [false])
})

test('the export refuses a picture that hides why a step is possible', async () => {
  const blind = source().replace('    v.flag("shipped", s.shipped)\n', '')
  await assert.rejects(exportTransitions(writeMap(doc(), blind)), /show\(\) hides a difference/)
})

test('example double-charge shows whose launch died, so it can be exported with every part of the fix', async () => {
  for (const fixes of [[], ['reuse'], ['count_waiters'], ['take_over'], ['reuse', 'count_waiters'], ['reuse', 'count_waiters', 'take_over']]) {
    const map = parseTransitions(await exportTransitions(join(root, 'examples/double-charge'), { fixes }))
    // Nothing hidden decides what comes next either: one result per step.
    for (const row of map.next.values()) for (const results of row.values()) assert.equal(results.length, 1)
  }
})

test('the export names the rules a state breaks and the conditions that hold there', async () => {
  const map = parseTransitions(await exportTransitions(join(root, 'examples/double-charge')))
  for (const [k, s] of map.states) {
    assert.equal(map.marks!.get(k)?.breaks.includes('charged_once') ?? false, Number(s['credits charged']) > 1)
    assert.equal(map.marks!.get(k)?.when.includes('charged_once') ?? false, Number(s['credits charged']) > 0)
  }
})

test('check names every fault before anything is explored', async () => {
  const map = doc()
  map.rules[0].forbidden = ['pay', 'ship']
  map.rules[1].allowed = ['ship']
  const r = await checkMap(writeMap(map, source()))
  assert.equal(r.ok, false)
  assert.deepEqual(r.problems, [
    'the allowed example of rule "shipped_is_paid" cannot be played: step 1 is refused',
    'the forbidden example of rule "paid_once" can be played, but the rule raises no alarm',
  ])
})

test('an engine archive with another SHA-256 is refused and leaves nothing behind', async () => {
  const cache = tempDir(), archive = join(tempDir(), 'engine.tar.gz')
  writeFileSync(archive, 'not the engine')
  const before = process.env.PATHSTORM_CACHE
  process.env.PATHSTORM_CACHE = cache
  try {
    await assert.rejects(ensureEngine({ archive }), (e: Error) => e instanceof EngineMissing && /does not match its SHA-256/.test(e.message))
    assert.equal(existsSync(join(cache, 'engine', currentEngine)), false)
  } finally {
    if (before === undefined) delete process.env.PATHSTORM_CACHE
    else process.env.PATHSTORM_CACHE = before
  }
})

test('a map copied elsewhere keeps its hash', async () => {
  const from = writeMap(doc(), source()), to = tempDir()
  cpSync(from, to, { recursive: true })
  assert.equal((await checkMap(from)).mapHash, (await checkMap(to)).mapHash)
})

test('all four published packages are pinned, and each system gets its own', () => {
  const packages = engineFile.versions[currentEngine].packages, v = currentEngine
  assert.deepEqual(Object.values(packages).map((a) => [a.file, a.program]), [
    [`blood-${v}-macos-arm64.tar.gz`, 'blood'], [`blood-${v}-linux-x86_64.tar.gz`, 'blood'],
    [`blood-${v}-linux-arm64.tar.gz`, 'blood'], [`blood-${v}-windows-x86_64.zip`, 'bin/blood.exe'],
  ])
  for (const a of Object.values(packages)) {
    assert.match(a.sha256, /^[0-9a-f]{64}$/)
    assert.ok(a.url.endsWith(`/v${v}/${a.file}`))
  }
  assert.equal(new Set(Object.values(packages).map((a) => a.sha256)).size, 4)
  const file = (platform: string, arch: string, glibc?: string, release = '25.0.0') => archiveFor({ platform, arch, glibc, release }).file
  assert.match(file('darwin', 'arm64'), /macos-arm64/)
  assert.match(file('linux', 'x64', '2.27'), /linux-x86_64/)
  assert.match(file('linux', 'arm64', '2.39'), /linux-arm64/)
  assert.match(file('win32', 'x64'), /windows-x86_64/)
})

test('unsupported systems are refused with the reason', () => {
  const refused = (what: RegExp, platform: string, arch: string, glibc?: string, release = '25.0.0') =>
    assert.throws(() => archiveFor({ platform, arch, glibc, release }), (e: Error) => e instanceof EngineMissing && what.test(e.message))
  refused(/Intel Mac/, 'darwin', 'x64')
  refused(/macOS 15/, 'darwin', 'arm64', undefined, '23.6.0')
  refused(/musl/, 'linux', 'x64')
  refused(/glibc 2\.17/, 'linux', 'x64', '2.17')
  refused(/win32 arm64/, 'win32', 'arm64')
  refused(/freebsd x64/, 'freebsd', 'x64')
})

test('the zip is unpacked with what Windows brings along, never with a tar found on the path', () => {
  const [first, second] = unpackCommands('C:\\c\\it\'s.zip', 'C:\\c\\engine', 'win32', 'C:\\Windows')
  assert.equal(first.command, 'C:\\Windows\\System32\\tar.exe')
  assert.match(second.command, /^C:\\Windows\\System32\\.*powershell\.exe$/)
  assert.match(second.args.at(-1)!, /Expand-Archive -LiteralPath 'C:\\c\\it''s\.zip'/)
  assert.deepEqual(unpackCommands('/a.tar.gz', '/b', 'linux'), [{ command: 'tar', args: ['-xzf', '/a.tar.gz', '-C', '/b'] }])
})

test('a map an older engine compiled and this one does not is neither clean nor a bug', async () => {
  const dir = writeMap(doc(), source({ pay: '    s.payd += 1\n    .Yes' }))
  const { mapHash } = await checkMap(dir)
  writeFileSync(join(dir, 'engine.json'), JSON.stringify({ version: '0.0.1', mapHash, at: '' }))
  const [e] = (await exploreMap(dir, { withoutApproval: true, runDir: null })).explorations
  assert.deepEqual([e.verdict, e.gates?.map((g) => g.code)], ['BROKEN_MAP', ['engine-changed']])
  assert.match(e.reason!, new RegExp(`compiled with engine 0\\.0\\.1 and does not compile with engine ${currentEngine.replaceAll('.', '\\.')}`))
  // The same text edited since is the author's own mistake again.
  writeFileSync(join(dir, 'engine.json'), JSON.stringify({ version: '0.0.1', mapHash: 'another', at: '' }))
  assert.deepEqual((await exploreMap(dir, { withoutApproval: true, runDir: null })).explorations[0].gates?.map((g) => g.code), ['compile'])
})

test('a stored map and its result name the engine they ran with; the hash stays the same', async () => {
  const dir = join(tempDir(), '.pathstorm/maps/order')
  cpSync(writeMap(doc(), source()), dir, { recursive: true })
  const before = (await checkMap(dir)).mapHash
  const r = await exploreMap(dir, { withoutApproval: true, runDir: join(tempDir(), 'run'), tables: false })
  assert.deepEqual(r.engine, { name: 'blood', version: currentEngine })
  assert.deepEqual([(await readStamp(dir))?.version, (await checkMap(dir)).mapHash], [currentEngine, before])
})

test('check asks for the harm to a person, and a finding repeats it', async () => {
  const map = doc()
  delete map.rules[0].harm
  assert.match((await checkMap(writeMap(map, source()))).problems.join(), /rule paid_once: harm is missing/)
  const broken = source({ pay: '    if s.paid >= 3 { return .No }\n    s.paid += 1\n    .Yes' })
  const [f] = (await exploreMap(writeMap(doc(), broken), { withoutApproval: true, runDir: null, tables: false })).findings
  assert.equal(f.harm, 'The customer pays twice.')
})

test('check lists what show() gives without words; the engine marks its own sentences as a stopgap', async () => {
  const map = doc()
  map.fields = { paid: { label: 'Payments' } }
  assert.deepEqual((await checkMap(writeMap(map, source()))).wordless, ['asked', 'shipped'])
  map.fields.nothing = { label: 'Not in show()' }
  assert.match((await checkMap(writeMap(map, source()))).problems.join(), /gives no "nothing"/)
  const broken = source({ pay: '    if s.paid >= 3 { return .No }\n    s.paid += 1\n    .Yes' })
  const [f] = (await exploreMap(writeMap(doc(), broken), { withoutApproval: true, runDir: null, tables: false })).findings
  assert.deepEqual([f.automatic, f.summary], [['actual', 'expected'], undefined])
})

test('the shipped fix.diff is the difference between the two versions of the example', { skip: process.platform === 'win32' }, () => {
  const dir = join(root, 'examples/file-upload')
  const { stdout } = spawnSync('diff', ['-u', '-L', 'a/upload.ts', '-L', 'b/upload.ts', 'code/upload.ts', 'code-fixed/upload.ts'], { cwd: dir, encoding: 'utf8' })
  assert.equal(readFileSync(join(dir, 'story/fix.diff'), 'utf8'), stdout)
})

test('the picture holds every state on every shortest way, however small it is', async () => {
  const r = await exploreMap(join(root, 'examples/file-upload'), { withoutApproval: true, runDir: null, sample: 10, tables: false })
  for (const e of r.explorations) {
    const byId = new Map(e.sample.nodes.map((n) => [n.id, n]))
    for (const rule of e.rules.filter((x) => x.path)) {
      const end = e.sample.nodes.filter((n) => n.bad.includes(rule.id)).sort((a, b) => a.id - b.id)[0], steps: string[] = []
      for (let at = end; at.parent !== null; at = byId.get(at.parent)!) steps.unshift(at.step!)
      assert.deepEqual(steps, rule.path!.map((p) => p.step))
    }
  }
})

test('progress names the finished layers with their exact counts', async () => {
  const seen: RunEvent[] = []
  const r = await exploreMap(join(root, 'examples/file-upload-large'), { withoutApproval: true, runDir: null, tables: false, after: [], maxStates: 300_000, onEvent: (e) => seen.push(e) })
  const progress = seen.filter((e) => e.t === 'progress')
  assert.ok(progress.length > 2)
  for (const p of progress) for (const l of p.layers!) assert.deepEqual(l, r.explorations[0].layers[l.depth])
})

test('the way told while the run goes on is the way in the result, and the tables change no verdict', async () => {
  const seen: RunEvent[] = [], dir = join(root, 'examples/file-upload'), o = { withoutApproval: true, runDir: null }
  const whole = await exploreMap(dir, { ...o, onEvent: (e) => seen.push(e) }), quick = await exploreMap(dir, { ...o, tables: false, notTried: ['no tables'] })
  const told = new Map(seen.slice(0, seen.findIndex((e) => e.t === 'phase' && e.name === 'recheck')).flatMap((e) => (e.t === 'found' ? [[e.ruleId, e.path]] : [])))
  const broken = whole.explorations[0].rules.filter((r) => r.outcome === 'broken')
  assert.ok(broken.length > 1)
  for (const r of broken) assert.deepEqual(told.get(r.id), r.path!.map((p) => p.step))
  assert.deepEqual(quick.explorations.map((e) => [e.variant, e.verdict, e.states]), whole.explorations.map((e) => [e.variant, e.verdict, e.states]))
  assert.deepEqual(quick.findings.map((f) => [f.id, f.ruleId, f.path.length]), whole.findings.map((f) => [f.id, f.ruleId, f.path.length]))
  assert.deepEqual([quick.safeguardTable, quick.notCovered.at(-1)], [[], 'no tables'])
})

test('comparing the answer of a step: the message names the form that compiles', async () => {
  const map = (condition: string) => source({ again: `    if ${condition} { return .No }\n    .Yes`, extra: 'fn helper(mut s: State) -> kit.Did {\n    s.asked += 1\n    .Yes\n}' })
  for (const wrong of ['helper(mut s) == kit.Did.No', 'helper(mut s) != kit.Did.No']) {
    const r = await compileMap(map(wrong))
    assert.ok(!r.ok)
    assert.match(r.error, /hint: `kit\.Did` is compared with `is`, not with `==`: write `x is \.No`/)
    assert.doesNotMatch(r.error, /derive/)
  }
  for (const right of ['helper(mut s) is .No', '!(helper(mut s) is .No)']) assert.ok((await compileMap(map(right))).ok, right)
  // A type of the map is still the author's to change.
  const own = await compileMap(source({ again: '    if mood(s) == Mood.Bad(1) { return .No }\n    s.asked += 1\n    .Yes', extra: 'enum Mood { Good, Bad(u8) }\nfn mood(s: State) -> Mood { if s.shipped { .Bad(1) } else { .Good } }' }))
  assert.match(own.ok ? '' : own.error, /hint: add `@derive\(std\.Eq\)` on `map\.Mood`|hint: add `@derive\(std\.Eq\)` on `Mood`/)
})
