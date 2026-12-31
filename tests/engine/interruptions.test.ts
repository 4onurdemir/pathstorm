/** The box of interruptions: repairs that nothing cuts, the pieces of faults.md, and the update example in real shell scripts. */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, readlinkSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { parseTransitions } from '../../src/bind/transitions.ts'
import type { MapDoc, Result } from '../../src/contract.ts'
import { uncutRepairs } from '../../src/engine/cuts.ts'
import { checkMap, exploreMap, exportTransitions } from '../../src/engine/explore.ts'
import { problemsOf } from '../../src/engine/mapFile.ts'
import { doc, source, tempDir, writeMap } from './helpers.ts'

const root = join(import.meta.dirname, '../..'), example = join(root, 'examples/update-script')
const step = (id: string, more: Partial<MapDoc['steps'][number]> = {}) => ({ id, label: id, actor: 'shop', kind: 'normal' as const, refs: [], ...more })

test('a repair needs a fault that cuts it, or a reason; a step that sounds like one is asked about', () => {
  const ask = (...steps: MapDoc['steps']) => uncutRepairs(doc({ steps }))
  assert.deepEqual(ask(step('undo', { repairs: true })), { uncut: ['undo'], unmarked: [] })
  assert.deepEqual(ask(step('undo', { repairs: true }), step('dies', { kind: 'fault', cuts: ['undo'] })), { uncut: [], unmarked: [] })
  assert.deepEqual(ask(step('undo', { repairs: true, cannotBeCut: 'one statement' })), { uncut: [], unmarked: [] })
  assert.deepEqual(ask(step('undo', { repairs: false })), { uncut: [], unmarked: [] })
  for (const label of ['Rolls back the order', 'The job cleans up', 'Switches the program back', 'Temizlik görevi dosyayı siler', 'Yedeği geri yükler', 'Yarım işi kurtarır']) assert.deepEqual(ask(step('x', { label })).unmarked, ['x'], label)
  for (const label of ['Reads the background job', 'Payment goes through', 'The callback arrives', 'Yanıt geri gelir', 'Sends feedback']) assert.deepEqual(ask(step('x', { label })).unmarked, [], label)
  assert.deepEqual(ask(step('cleanup_dies', { kind: 'fault' })).unmarked, [])
})

test('check gives it as advice: the map stays ready', async () => {
  const map = doc()
  map.steps[2]!.repairs = true
  const report = await checkMap(writeMap(map, source()))
  assert.deepEqual([report.ok, report.problems, report.uncut], [true, [], { uncut: ['again'], unmarked: [] }])
})

test('repairs, cuts and cannotBeCut have to make sense', () => {
  const bad = (change: (s: MapDoc['steps']) => void) => { const d = doc(); change(d.steps); return problemsOf(d).join('; ') }
  assert.match(bad((s) => { s[0]!.cuts = ['ship'] }), /only a fault can have cuts/)
  assert.match(bad((s) => { s[0]!.kind = 'fault'; s[0]!.cuts = ['nope'] }), /unknown step "nope"/)
  assert.match(bad((s) => { s[0]!.kind = 'fault'; s[0]!.repairs = true }), /cannot be a repair/)
  assert.match(bad((s) => { s[0]!.cannotBeCut = ' ' }), /needs a reason/)
})

const NORMAL = ['a_begins', 'a_writes', 'a_records', 'b_begins', 'b_writes', 'b_records', 'child_ends', 'a_cleans_up', 'a_tries_again']
const FAULTS = ['a_dies', 'a_dies_inside', 'a_loses_connection', 'power_cut', 'power_cut_empty', 'a_disk_full', 'a_dies_cleaning', 'a_records_unheard']

test('the pieces of faults.md compile together, each can happen, and each protection they name does something', async () => {
  const pieces = [...readFileSync(join(root, 'skills/pathstorm/faults.md'), 'utf8').matchAll(/```blood\n([\s\S]*?)```/g)].map((m) => m[1]!)
  assert.equal(pieces.length, 7)
  const blood = `namespace map
${pieces.join('\n')}
@derive(Copy)
pub struct World { pub synced: bool, pub one_at_a_time: bool, pub asks_first: bool, pub faults: u8 }
pub fn switches(mut k: kit.Knobs) -> World { World { synced: k.safeguard("synced"), one_at_a_time: k.safeguard("one_at_a_time"), asks_first: k.safeguard("asks_first"), faults: k.bound("faults") } }
pub fn start(_w: World) -> Vec<State> { [State { file: kit.kept(File.None), records: 0, a: .Idle, b: .Idle, left_alone: false, faults: 0 }] }
fn a_begins(mut s: State, _w: World) -> kit.Did { begin(mut s.a) }
fn a_writes(mut s: State, w: World) -> kit.Did { write_file(mut s.a, mut s.file, w) }
fn a_records(mut s: State, _w: World) -> kit.Did { record(mut s.a, mut s.records) }
pub fn steps() -> Vec<kit.Step<State, World>> { [${[...NORMAL, ...FAULTS].map((id) => `kit.step("${id}", ${id})`).join(', ')}] }
pub fn rules() -> Vec<kit.Rule<State>> { [kit.rule("recorded_is_there", { s => s.records > 0 && s.file.seen != File.Whole && !working(s) }), kit.rule("a_once", { s => s.records > 1 && s.b == Job.Idle })] }
pub fn done(s: State) -> bool { !working(s) }
pub fn show(s: State, mut v: kit.View) {
    v.name("file", s.file.seen); v.name("saved", s.file.safe); v.num("records", s.records); v.name("a", s.a); v.name("b", s.b); v.flag("alone", s.left_alone); v.num("faults", s.faults)
}
`
  const rule = (id: string, forbidden: string[]) => ({ ...doc().rules[0]!, id, allowed: ['a_begins'], forbidden })
  const map = doc({
    steps: [...NORMAL.map((id) => step(id, id === 'a_cleans_up' ? { repairs: true } : {})), ...FAULTS.map((id) => step(id, { kind: 'fault', ...(id === 'a_dies_cleaning' ? { cuts: ['a_cleans_up'] } : {}) }))],
    rules: [rule('recorded_is_there', ['a_begins', 'a_writes', 'a_records', 'power_cut_empty']), rule('a_once', ['a_begins', 'a_writes', 'a_records_unheard', 'a_tries_again', 'a_records'])],
    safeguards: ['synced', 'one_at_a_time', 'asks_first'].map((id) => ({ id, label: id, refs: [] })), assumptions: [], bounds: [{ id: 'faults', label: 'faults', value: 2, why: 'one for the work, one for its repair' }],
  })
  const dir = writeMap(map, blood), report = await checkMap(dir)
  assert.deepEqual([report.problems, report.uncut], [[], { uncut: [], unmarked: [] }])
  const r = await exploreMap(dir, { withoutApproval: true, runDir: null })
  assert.notEqual(r.explorations[0]!.verdict, 'BROKEN_MAP')
  assert.deepEqual(r.explorations[0]!.steps.filter((s) => s.changedState === 0), [])
  assert.deepEqual(r.safeguardTable.filter((s) => s.noEffect), [])
  assert.equal(r.safeguardTable.find((s) => s.safeguard === 'asks_first' && s.rule === 'a_once')?.alarm, true)
})

test('update-script: five bugs today, none with the fix, and every part of the fix is needed', () => {
  const r = JSON.parse(readFileSync(join(example, 'result.json'), 'utf8')) as Result, [now, fixed] = r.explorations
  const ways = Object.fromEntries(r.findings.map((f) => [f.ruleId, f.path.map((p) => p.step)]))
  assert.deepEqual(Object.fromEntries(Object.entries(ways).map(([k, w]) => [k, w.length])), { fits_at_rest: 5, not_older: 8, way_back_ends: 8, finished_stays: 12, stuck: 4 })
  assert.deepEqual(ways.way_back_ends!.slice(-3), ['w_removes_marker', 'u_dies', 'w_dies_inside'], 'the repair itself is cut')
  assert.deepEqual([now!.verdict, fixed!.verdict], ['POSSIBLE_BUG', 'NO_BUG_PATH'])
  for (const g of r.map.safeguards) assert.ok(r.safeguardTable.some((s) => s.safeguard === g.id && s.alarm), `nothing breaks without ${g.id}`)
})

test('update-script: what a fault says it cuts, it really can cut, with and without the fix', async () => {
  const map = JSON.parse(readFileSync(join(example, 'map.json'), 'utf8')) as MapDoc
  const both = await Promise.all([[], map.safeguards.filter((g) => g.planned).map((g) => g.id)].map(async (fixes) => parseTransitions(await exportTransitions(example, { fixes }))))
  // At the same moment: the step is next, and so is the fault.
  const meet = (at: typeof both[number], a: string, b: string) => [...at.next.values()].some((row) => [a, b].every((id) => row.get(id)?.some((r) => r.accepted)))
  for (const f of map.steps) for (const id of f.cuts ?? []) {
    assert.ok(meet(both[0]!, f.id, id), `${f.id} never meets ${id}`)
    // With the fix the marker is renamed into place, so nothing can cut the inside of that write.
    if (id !== 'u_writes_marker' || !/inside|empty/.test(f.id)) assert.ok(meet(both[1]!, f.id, id), `${f.id} never meets ${id} with the fix`)
  }
})

/**
 * The scripts themselves, unchanged, with stand-ins for their commands first in PATH. A stand-in notes every
 * call; at the place asked for it writes `reached` and strikes its parent, the script, with kill -9.
 */
const STAND_IN = `#!/bin/sh
me=\${0##*/}
PATH=/usr/bin:/bin
echo "$me $*" >> "$APP/calls"
work() {
  case $me in
    migrate) echo "$2" > "$1" ;;
    healthy) [ "$(cat data.db)" = "$(basename "$(readlink current)")" ] ;;
    restart | sync) ;;
    flock) perl -e 'open(my $f, ">&=", 9) or die; exit(flock($f, 6) ? 0 : 1)' ;;
    *) "$me" "$@" ;;
  esac
}
hold() { : > "$APP/reached-$me"; while [ ! -e "$APP/go-$me" ]; do sleep 0.02; done; }
case \${CUT:-} in
  "$me before") : > "$APP/reached-$me"; kill -9 $PPID ;;
  "$me after") work "$@"; : > "$APP/reached-$me"; kill -9 $PPID ;;
  "$me half") printf 'ha' > "$2"; : > "$APP/reached-$me"; kill -9 $PPID ;;
  "$me alone") kill -9 $PPID; hold; work "$@"; : > "$APP/ended-$me" ;;
  "$me hold") hold; work "$@" ;;
  *) work "$@" ;;
esac
`
type Ended = { signal: string | null; code: number | null; said: string }
function machine(version: 'code' | 'code-fixed') {
  const app = tempDir(), bin = join(app, 'bin'), at = (f: string) => join(app, f), read = (f: string) => readFileSync(at(f), 'utf8').trim()
  cpSync(join(example, version), app, { recursive: true })
  mkdirSync(bin)
  for (const name of ['migrate', 'healthy', 'restart', 'sync', 'flock', 'basename', 'cp', 'rm', 'mv']) { writeFileSync(join(bin, name), STAND_IN); chmodSync(join(bin, name), 0o755) }
  for (const v of ['1', '2', '3']) mkdirSync(at(`releases/${v}`), { recursive: true })
  symlinkSync('releases/2', at('current')); symlinkSync('releases/1', at('previous'))
  writeFileSync(at('data.db'), '2\n'); writeFileSync(at('backup.db'), '1\n')
  let runs = 0
  const start = (script: string, cut = '') => {
    const out = at(`out-${++runs}`)
    const child = spawn('/bin/sh', ['-c', 'exec /bin/sh "$0" 3 > "$OUT" 2>&1', script], { cwd: app, stdio: 'ignore', env: { PATH: `${bin}:/usr/bin:/bin`, APP: app, CUT: cut, OUT: out } })
    return new Promise<Ended>((done) => child.on('exit', (code, signal) => done({ code, signal, said: readFileSync(out, 'utf8') })))
  }
  const until = async (file: string) => { for (let i = 0; !existsSync(at(file)); i++) { assert.ok(i < 500, `${file} never came: the cut did not happen, so this run says nothing`); await new Promise((r) => setTimeout(r, 20)) } }
  return {
    dir: app, start, until, read, has: (f: string) => existsSync(at(f)), go: (name: string) => writeFileSync(at(`go-${name}`), ''),
    program: () => readlinkSync(at('current')).slice('releases/'.length),
    /** Five minutes later. */
    age: () => { const t = Date.now() / 1000 - 600; utimesSync(at('updating'), t, t) },
    /** The script was killed, at the place that was asked for. */
    struck: async (run: Promise<Ended>, name: string) => { const e = await run; await until(`reached-${name}`); assert.equal(e.signal, 'SIGKILL') },
    calls: () => read('calls').split('\n'),
  }
}
const real = { skip: process.platform === 'win32' ? 'shell scripts' : false, timeout: 60_000 }

test('real scripts: without a cut both versions install', real, async () => {
  for (const v of ['code', 'code-fixed'] as const) {
    const m = machine(v), e = await m.start('update.sh')
    assert.match(e.said, /version 3 is installed/, v)
    assert.deepEqual([m.program(), m.read('data.db'), m.has('updating')], ['3', '3', false], v)
  }
})

test('real scripts, stuck: killed while it writes the marker', real, async () => {
  const old = machine('code')
  await old.struck(old.start('update.sh', 'basename before'), 'basename')
  assert.equal(old.read('updating'), '')
  old.age()
  assert.equal((await old.start('watchdog.sh')).code, 0)
  assert.match((await old.start('update.sh')).said, /an update is running/)
  const fixed = machine('code-fixed')
  await fixed.struck(fixed.start('update.sh', 'basename before'), 'basename')
  assert.equal(fixed.has('updating'), false)
  assert.match((await fixed.start('update.sh')).said, /version 3 is installed/)
})

test('real scripts, not_older: the way back goes two versions back', real, async () => {
  for (const [v, want] of [['code', '1'], ['code-fixed', '2']] as const) {
    const m = machine(v)
    await m.struck(m.start('update.sh', 'migrate before'), 'migrate')
    assert.deepEqual([m.program(), m.read('data.db'), m.read('updating')], ['2', '2', '2'], 'right after the cut')
    m.age()
    await m.start('watchdog.sh')
    assert.equal(m.program(), want, v)
  }
})

test('real scripts, way_back_ends: the repair is killed while it copies the database', real, async () => {
  for (const [v, want] of [['code', 'ha'], ['code-fixed', '2']] as const) {
    const m = machine(v)
    await m.struck(m.start('update.sh', 'migrate after'), 'migrate')
    m.age()
    await m.struck(m.start('watchdog.sh', 'cp half'), 'cp')
    assert.deepEqual([m.read('data.db'), m.has('updating')], ['ha', v === 'code-fixed'], 'right after the second cut')
    if (m.has('updating')) m.age()
    await m.start('watchdog.sh')
    assert.deepEqual([m.program(), m.read('data.db')], ['2', want], v)
  }
})

test('real scripts, finished_stays: a slow update and the watchdog at the same time', real, async () => {
  const old = machine('code'), update = old.start('update.sh', 'rm hold')
  await old.until('reached-rm')
  old.age()
  const watchdog = old.start('watchdog.sh', 'cp hold')
  await old.until('reached-cp')
  old.go('rm')
  assert.match((await update).said, /version 3 is installed/)
  assert.equal(old.read('data.db'), '3')
  old.go('cp')
  await watchdog
  assert.equal(old.read('data.db'), '2', 'installed, and undone')

  const fixed = machine('code-fixed'), slow = fixed.start('update.sh', 'rm hold')
  await fixed.until('reached-rm')
  fixed.age()
  assert.equal((await fixed.start('watchdog.sh')).code, 0)
  fixed.go('rm')
  assert.match((await slow).said, /version 3 is installed/)
  assert.deepEqual([fixed.program(), fixed.read('data.db')], ['3', '3'])
})

test('real scripts: the shell is gone and the migration goes on; the lock of the fix waits for it', real, async () => {
  for (const [v, want] of [['code', '3'], ['code-fixed', '2']] as const) {
    const m = machine(v), e = await m.start('update.sh', 'migrate alone')
    await m.until('reached-migrate')
    assert.deepEqual([e.signal, m.read('data.db')], ['SIGKILL', '2'], 'the script is dead, the migration is not over')
    m.age()
    await m.start('watchdog.sh')
    m.go('migrate')
    await m.until('ended-migrate')
    if (v === 'code-fixed') assert.equal(m.has('updating'), true, 'the watchdog left it alone')
    // The lock goes with the last process, a moment after its last line.
    for (let i = 0; i < 100 && m.has('updating'); i++) { await m.start('watchdog.sh'); await new Promise((r) => setTimeout(r, 20)) }
    assert.equal(m.read('data.db'), want, v)
    assert.notEqual(m.program(), '3')
  }
})

/** No power is cut here. This shows the two halves: nothing is forced to the disk in time, and the state that may follow is never repaired. */
test('real scripts, fits_at_rest: the marker is not saved before the database changes, and without it nobody comes', real, async () => {
  const before = (m: ReturnType<typeof machine>) => { const c = m.calls(), i = c.findIndex((l) => l.startsWith('migrate')); return c.slice(c.findIndex((l) => l === 'sync backup.db') + 1, i).filter((l) => /^(sync|mv)/.test(l)) }
  const old = machine('code')
  await old.struck(old.start('update.sh', 'migrate after'), 'migrate')
  assert.deepEqual(before(old), [])
  rmSync(join(old.dir, 'updating'))
  await old.start('watchdog.sh')
  assert.deepEqual([old.program(), old.read('data.db')], ['2', '3'])
  const fixed = machine('code-fixed')
  await fixed.struck(fixed.start('update.sh', 'migrate after'), 'migrate')
  assert.deepEqual(before(fixed), ['sync updating.new', 'mv updating.new updating', 'sync .'])
})
