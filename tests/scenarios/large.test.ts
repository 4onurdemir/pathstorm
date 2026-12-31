/** Large maps: read without running out of memory, and answered in part, openly, when they do not fit at all. */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { parseTransitions, type ReadMap } from '../../src/bind/transitions.ts'
import type { MapDoc } from '../../src/contract.ts'
import { exportMap, exportTransitions } from '../../src/engine/index.ts'
import { doc, source, writeMap } from '../engine/helpers.ts'
import { agreed, project, root } from '../cli/helpers.ts'

/** The order of the engine tests, and beside it `free` things that happen once at any time and `idle` ones that never can. */
function large(free: number, idle: number): { map: MapDoc; blood: string } {
  const flips = Array.from({ length: free }, (_, i) => `free_${i}`), never = Array.from({ length: idle }, (_, i) => `idle_${i}`), all = [...flips, ...never]
  const blood = source({
    // Paying twice is possible, so there is something to find.
    pay: '    if s.paid >= 2 { return .No }\n    s.paid += 1\n    .Yes',
    fields: ', pub bits: u32', startFields: ', bits: 0', extraSteps: all,
    extra: [...flips.map((id, i) => `fn ${id}(mut s: State, _w: World) -> kit.Did {\n    if (s.bits >> ${i}) & 1 == 1 { return .No }\n    s.bits = s.bits | (1 << ${i})\n    .Yes\n}`), ...never.map((id) => `fn ${id}(mut _s: State, _w: World) -> kit.Did { .No }`)].join('\n'),
  }).replace(/(pub fn show\(s: State, mut v: kit\.View\) \{\n)/, (x) => `${x}    v.num("bits", s.bits)\n${never.map((id) => `    v.flag("a long name for what is shown of ${id}", s.shipped)`).join('\n')}\n`)
  return { map: doc({ id: 'coupon', planned: undefined } as Partial<MapDoc>, all), blood }
}
async function placed(free: number, idle: number) {
  const b = project({}, true), { map, blood } = large(free, idle), file = 'CouponController.php'
  for (const x of [...map.steps, ...map.safeguards]) x.refs = [{ file, line: 1 }]
  writeFileSync(join(b.map, 'map.json'), JSON.stringify(map)); writeFileSync(join(b.map, 'map.blood'), blood)
  await agreed(b)
  return { run: (...args: string[]) => spawnSync(process.execPath, ['--max-old-space-size=300', join(root, 'src/cli/main.ts'), ...args, '--lang', 'en'], { cwd: b.dir, encoding: 'utf8', env: { ...process.env, LANG: 'en_US.UTF-8' } }) }
}

test('the map in memory says the same as its lines', async () => {
  for (const dir of [join(root, 'examples/double-charge'), join(root, 'tests/scenarios/retry'), join(root, 'engine/template')]) {
    const map = JSON.parse(readFileSync(join(dir, 'map.json'), 'utf8')) as MapDoc
    for (const off of [[], ...[...map.safeguards.filter((g) => !g.planned), ...map.assumptions].map((g) => [g.id])]) {
      const lines = parseTransitions(await exportTransitions(dir, { off })), read = await exportMap(dir, { off })
      assert.deepEqual([{ type: 'head', ...read.head }, read.transitions, read.atBound, read.states.size, read.marks!.size], [lines.head, lines.transitions, lines.atBound, lines.states.size, lines.marks!.size])
      // The keys differ, so both are walked side by side.
      const pairs = new Map([[lines.start, read.start]]), say = (m: ReadMap, key: string) => [m.states.get(key), m.marks!.get(key)]
      for (const [a, b] of pairs) {
        assert.deepEqual(say(read, b), say(lines, a))
        for (const step of lines.head.steps) {
          const one = lines.next.get(a)!.get(step)!, two = read.next.get(b)!.get(step)!
          assert.deepEqual(two.map((r) => [r.accepted, r.bound]), one.map((r) => [r.accepted, r.bound]))
          one.forEach((r, i) => { assert.equal(pairs.get(r.to) ?? two[i]!.to, two[i]!.to); pairs.set(r.to, two[i]!.to) })
        }
      }
      assert.equal(pairs.size, lines.states.size)
      assert.equal(read.next.get(read.start)!.get('no such step'), undefined)
    }
  }
})

test('many states and many steps that are refused fit into 300 MB', async () => {
  const { run } = await placed(10, 40)
  for (const command of ['scenarios', 'tests']) {
    const r = run(command, 'coupon')
    assert.equal(r.status, 0, r.stderr.slice(0, 500))
    assert.doesNotMatch(r.stdout, /PARTIAL|Not examined/)
  }
  // The lines are for replaying. Where they do not fit, that is said in a sentence.
  const { map, blood } = large(10, 40), dir = writeMap(map, blood), code = `import { exportTransitions } from ${JSON.stringify(join(root, 'src/engine/index.ts'))}; await exportTransitions(process.argv[1])`
  const lines = spawnSync(process.execPath, ['--max-old-space-size=200', '--input-type=module', '-e', code, dir], { encoding: 'utf8' })
  assert.match(lines.stderr, /TooLarge.*: the list of all transitions of this map does not fit into the memory/)
})

test('a map that does not fit gives its shortest bad orders, called partial', async () => {
  const { run } = await placed(15, 0)
  const brief = run('scenarios', 'coupon', '--json'), said = JSON.parse(brief.stdout)
  assert.equal(brief.status, 4, brief.stderr.slice(0, 500))
  assert.match(said.partial, /PARTIAL RESULT\. .*more than 100000 states[\s\S]*smaller/)
  assert.deepEqual([said.undecided, said.neverPossible, said.unexamined, said.without], [undefined, [], [], []])
  assert.deepEqual(said.breaks.map((x: { rule: string; order: string[] }) => [x.rule, x.order]), [['paid_once', ['pay', 'pay']]])
  const text = run('scenarios', 'coupon'), table = run('scenarios', 'coupon', '--format', 'table'), csv = run('scenarios', 'coupon', '--format', 'csv'), tests = run('tests', 'coupon'), open = run('questions', 'coupon')
  for (const r of [text, table, tests]) { assert.equal(r.status, r === tests ? 0 : 4); assert.match(r.stdout, /^PARTIAL RESULT/) }
  assert.match(csv.stderr, /PARTIAL RESULT/)
  assert.doesNotMatch(csv.stdout, /PARTIAL/)
  assert.equal(open.status, 4)
  assert.match(open.stderr, /too large for this list.*pathstorm scenarios coupon/)
  for (const r of [text, table, csv, tests, open]) assert.doesNotMatch(r.stderr, /FATAL|heap/)
})
