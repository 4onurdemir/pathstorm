/** Test scenarios: checked against a second, plain count of the targets and against the map program itself. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { before, test } from 'node:test'
import { parseTransitions, type TransitionMap } from '../../src/bind/transitions.ts'
import type { MapDoc } from '../../src/contract.ts'
import { compileMap } from '../../src/engine/compile.ts'
import { exportTransitions, loadMap } from '../../src/engine/index.ts'
import { runProgram } from '../../src/engine/program.ts'
import { FORMATS, formatScenarios, LEVELS, makeScenarios, scenarioWords, type Scenario, type Variant } from '../../src/scenarios/index.ts'
import { agreed, project } from '../cli/helpers.ts'

const root = join(import.meta.dirname, '../..'), words = scenarioWords.tr
const maps = new Map<string, { doc: MapDoc; map: TransitionMap }>()
before(async () => {
  for (const name of ['file-upload', 'double-charge']) {
    const dir = join(root, 'examples', name)
    maps.set(name, { doc: JSON.parse(readFileSync(join(dir, 'map.tr.json'), 'utf8')) as MapDoc, map: parseTransitions(await exportTransitions(dir)) })
  }
})
const pathOf = (s: Scenario) => s.steps.map((x) => (x.result === 'refused' ? `!${x.step}` : x.step))

/** The targets counted from single transitions, joined where they meet; shares no code with the selection. */
function count(map: TransitionMap, doc: MapDoc, size: number): Set<string> {
  const bad = (k: string) => map.marks!.get(k)?.breaks ?? [], reached = new Set([map.start]), links: { from: string; step: string; to: string }[] = []
  for (const from of reached) for (const [step, results] of map.next.get(from)!) for (const r of results) if (r.accepted) { links.push({ from, step, to: r.to }); if (!bad(r.to).length) reached.add(r.to) }
  const into = new Map<string, typeof links>()
  for (const l of links) into.set(l.to, [...(into.get(l.to) ?? []), l])
  // Everything that can come before a transition, walked backwards.
  const heads = (at: string, n: number): string[] => n === 0 || bad(at).length ? [''] : ['', ...(into.get(at) ?? []).flatMap((l) => heads(l.from, n - 1).map((h) => `${h}${l.step}>`))]
  const memo = new Map<string, string[]>(), before = (at: string, n: number) => { const k = `${n} ${at}`; if (!memo.has(k)) memo.set(k, [...new Set(heads(at, n))]); return memo.get(k)! }
  const out = new Set<string>(), step = (id: string) => doc.steps.find((s) => s.id === id)!
  for (const l of links) {
    for (const h of before(l.from, size - 1)) if (bad(l.to).length) for (const r of bad(l.to)) out.add(`${h}${l.step}#${r}`); else out.add(`${h}${l.step}`)
    if (bad(l.to).length) continue
    for (const [id, results] of map.next.get(l.to)!) {
      if (results[0]!.accepted || results[0]!.bound || step(id).kind === 'fault' || !map.next.get(l.from)!.get(id)![0]!.accepted) continue
      if (id !== l.step && step(id).actor === step(l.step).actor) continue
      out.add(`!${id}`)
      if (size > 1) for (const h of before(l.from, size - 2)) out.add(`${h}${l.step}>!${id}`)
    }
  }
  return out
}

for (const name of ['file-upload', 'double-charge']) for (const level of LEVELS) {
  test(`${name}, ${level}: covers what a second count finds, without spare scenarios, the same every time`, () => {
    const { map, doc } = maps.get(name)!, size = LEVELS.indexOf(level) + 1, { scenarios, coverage } = makeScenarios(map, doc, words, { level })
    const want = count(map, doc, size)
    assert.ok(want.size > 20)
    assert.deepEqual([...new Set(scenarios.flatMap((s) => s.covers))].sort(), [...want].sort())
    assert.deepEqual([coverage.targets, coverage.covered, coverage.uncovered, coverage.missing], [want.size, want.size, 0, []])
    assert.deepEqual(makeScenarios(map, doc, words, { level }).scenarios, scenarios)
    const paths = scenarios.map((s) => `${pathOf(s).join('>')}>`)
    for (const [i, p] of paths.entries()) assert.ok(!paths.some((q, j) => i !== j && q.startsWith(p)), `${p} only begins another scenario`)
    // Each one covers something no other does, unless it is the shortest way to a broken rule.
    const times = new Map<string, number>(), rules = new Set(scenarios.flatMap((s) => (s.severity === 'high' ? s.expected.map((e) => e.rule!) : [])))
    for (const s of scenarios) for (const t of s.covers) times.set(t, (times.get(t) ?? 0) + 1)
    assert.ok(scenarios.filter((s) => s.covers.every((t) => times.get(t)! > 1)).length <= rules.size)
  })

  test(`${name}, ${level}: the map program walks every scenario as it is written`, async () => {
    const { map, doc } = maps.get(name)!, dir = join(root, 'examples', name), own = await loadMap(dir), compiled = await compileMap(own.source)
    assert.ok(compiled.ok)
    const { scenarios } = makeScenarios(map, doc, words, { level })
    const run = await runProgram(compiled.program, own.doc, { mode: 'examples', replays: scenarios.map((s) => ({ key: s.id, root: 0, steps: s.steps.map((x) => x.step) })) })
    assert.equal(run.replays.size, scenarios.length)
    for (const s of scenarios) {
      const r = run.replays.get(s.id)!, refused = s.steps.at(-1)!.result === 'refused'
      assert.deepEqual([r.played, r.full], [s.steps.length - (refused ? 1 : 0), null], s.id)
      assert.deepEqual(r.bad, s.severity === 'high' ? s.expected.map((e) => e.rule) : [], s.id)
    }
  })
}

test('broken rules come first, each by the shortest way the engine knows, and are expected to hold', () => {
  for (const [name, { map, doc }] of maps) {
    const { scenarios } = makeScenarios(map, doc, words, { level: 'pair' }), found = JSON.parse(readFileSync(join(root, 'examples', name, 'result.json'), 'utf8')).explorations[0].rules.filter((r: { path?: unknown }) => r.path)
    const rank = scenarios.map((s) => ['high', 'medium', 'low'].indexOf(s.severity))
    assert.deepEqual(rank, rank.toSorted((a, b) => a - b))
    for (const r of found) {
      const first = scenarios.slice(0, found.length).find((s) => s.expected.some((e) => e.rule === r.id))!
      assert.equal(first.steps.length, r.path.length)
      assert.deepEqual(first.expected.map((e) => [e.text, e.from]), [[doc.rules.find((x) => x.id === r.id)!.text, 'rule']])
    }
  }
})

test('what the map does today is never given as a rule', () => {
  for (const { map, doc } of maps.values()) for (const s of makeScenarios(map, doc, words, { level: 'pair' }).scenarios) {
    assert.ok(s.expected.length > 0)
    for (const e of s.expected) assert.equal(e.from === 'rule', doc.rules.some((r) => r.id === e.rule && r.text === e.text))
    if (s.steps.at(-1)!.result === 'refused') assert.equal(s.expected.at(-1)!.from, 'decision-needed')
  }
})

test('a count keeps the first ones and says what is left out', () => {
  const { map, doc } = maps.get('file-upload')!, all = makeScenarios(map, doc, words, { level: 'pair' }), few = makeScenarios(map, doc, words, { level: 'pair', count: 5 })
  assert.deepEqual(few.scenarios, all.scenarios.slice(0, 5))
  const covered = new Set(few.scenarios.flatMap((s) => s.covers)).size
  assert.deepEqual([few.coverage.covered, few.coverage.uncovered, few.coverage.missing.length], [covered, all.coverage.targets - covered, all.coverage.targets - covered])
})

/** A small reader of RFC 4180, so that the writer is not checked with itself. */
function readCsv(text: string): string[][] {
  const rows: string[][] = [[]]
  for (const m of text.matchAll(/("(?:[^"]|"")*"|[^,\r\n]*)(,|\r\n|$)/g)) { if (m.index === text.length) break; rows.at(-1)!.push(m[1]!.replace(/^"|"$/g, '').replace(/""/g, '"')); if (m[2] === '\r\n') rows.push([]) }
  return rows
}

test('every format holds every scenario, whatever stands in the labels', () => {
  const { map, doc: plain } = maps.get('double-charge')!, doc = structuredClone(plain)
  // A step that stays in the list; the first ones are told in one sentence.
  const shown = makeScenarios(map, plain, words, { level: 'pair' }).scenarios[0]!.steps.at(-1)!.step
  doc.steps.find((s) => s.id === shown)!.label = '=ask "now", a|b\nnext'
  for (const lang of ['en', 'tr'] as const) {
    const w = scenarioWords[lang], set = makeScenarios(map, doc, w, { level: 'pair' }), n = set.scenarios.length, out = Object.fromEntries(FORMATS.map((f) => [f, formatScenarios(set, doc, w, f)]))
    assert.deepEqual(out.json!.split('\n').map((l) => JSON.parse(l)), set.scenarios)
    const csv = readCsv(out.csv!)
    assert.deepEqual([csv.length, [...new Set(csv.map((r) => r.length))]], [n + 1, [6]])
    assert.match(csv[1]![2]!, /ask "now", a\|b next/)
    assert.deepEqual([out.table!.split('\n').length, [...new Set(out.table!.split('\n').map((l) => l.match(/(?<!\\)\|/g)!.length))]], [n + 2, [7]])
    const lines = out.gherkin!.split('\n'), keyword = new RegExp(`^(# language: ${lang}|${w.feature}: .+|  # .+|  @(high|medium|low)|  ${w.scenario}: S\\d+ .+|    (${[w.given, w.when, w.thenWord, w.and].join('|')}) .+|)$`)
    for (const l of lines) assert.match(l, keyword)
    assert.equal(lines.filter((l) => l.startsWith(`  ${w.scenario}:`)).length, n)
    assert.equal(lines.filter((l) => l.startsWith(`    ${w.thenWord} `)).length, n)
  }
})

test('the command waits for the ok, knows its words and needs none for an untouched example', async () => {
  const b = project({}, true)
  assert.equal((await b.cli('scenarios', 'coupon')).code, 3)
  await agreed(b)
  const r = await b.cli('scenarios', 'coupon', '--format', 'table', '--json')
  assert.equal(r.code, 0)
  assert.ok(r.json.scenarios.length > 0 && r.json.coverage.uncovered === 0)
  for (const bad of [['--level', 'all'], ['--format', 'xml'], ['--count', '0'], ['--count', 'x']]) assert.equal((await b.cli('scenarios', 'coupon', ...bad)).code, 2)
  assert.match((await b.cli('scenarios', 'coupon', '--level', 'x', '--lang', 'tr')).err, /şunlardan biri olmalı: step, pair, triple/)
  assert.equal((await b.cli('example', 'double-charge')).code, 1)
  b.log.length = 0
  const lines = (await b.cli('scenarios', 'double-charge', '--format', 'json', '--count', '3')).out.split('\n')
  assert.equal(lines.map((l) => JSON.parse(l)).length, 3)
  assert.match(b.log.join('\n'), /Not covered: \d+/)
  assert.match((await b.cli('scenarios', 'double-charge', '--format', 'table')).out, /\| S1 \| high \|[\s\S]*Covered: 27 of 27 targets\.\nProtections and assumptions, each switched off alone: 3 of 3/)
})

/** More maps to check this way: folders in PATHSTORM_TEST_MAPS, separated by colons. */
const guarded = [...['file-upload', 'double-charge'].map((n) => join(root, 'examples', n)), join(root, 'engine/template'), ...(process.env.PATHSTORM_TEST_MAPS?.split(':') ?? [])]
for (const dir of guarded) {
  test(`${basename(dir)}: without its protection every guard scenario breaks the rule in the map program, with it none does`, async (t) => {
    const { doc, source } = await loadMap(dir), compiled = await compileMap(source)
    assert.ok(compiled.ok)
    const guards = [...doc.safeguards.filter((s) => !s.planned), ...doc.assumptions].map((g) => g.id), full = parseTransitions(await exportTransitions(dir))
    const without: Variant[] = []
    for (const id of guards) without.push({ id, map: parseTransitions(await exportTransitions(dir, { off: [id] })) })
    const set = makeScenarios(full, doc, words, { without }), mine = set.scenarios.filter((s) => s.guards), about = set.coverage.guards!
    t.diagnostic(`${mine.length} guard scenarios of ${set.scenarios.length}, ${about.targets} targets, harmless: ${about.harmless.join(', ') || 'none'}`)
    assert.deepEqual([about.missing, about.unexamined], [[], []])
    assert.deepEqual([...new Set([...mine.flatMap((s) => s.guards!), ...about.harmless])].sort(), [...guards].sort())
    assert.ok(mine.every((s) => s.severity === 'high'))
    assert.equal(new Set(mine.map((s) => pathOf(s).join())).size, mine.length)
    const play = (off: string[], ways: { key: string; steps: string[] }[]) => runProgram(compiled.program, doc, { off, mode: 'examples', replays: ways.map((w) => ({ ...w, root: 0 })) })
    /** From where these steps lead, can the work still end? Asked of the program's own states, not of the exported map. */
    const canEnd = async (off: string[], steps: string[]) => {
      const { states, declared } = await runProgram(compiled.program, doc, { off, exportUpTo: 50_000 }), byId = new Map(states.map((s) => [s.id, s]))
      let at = states.find((s) => s.parent === null)!
      for (const step of steps) at = byId.get(at.moves[declared!.steps.indexOf(step)] as number)!
      const seen = new Set([at.id])
      for (const id of seen) { const s = byId.get(id)!; if (s.done) return true; for (const m of s.moves) if (typeof m === 'string') return true; else if (m !== null) seen.add(m) }
      return false
    }
    const steps = (s: Scenario) => s.steps.map((x) => x.step), taken = (s: Scenario) => s.steps.filter((x) => x.result === 'accepted').map((x) => x.step)
    const rulesOf = (s: Scenario) => [...new Set(s.expected.map((e) => e.rule!))].sort()
    for (const id of guards) {
      const own = mine.filter((s) => s.guards!.includes(id)), run = await play([id], own.map((s) => ({ key: s.id, steps: steps(s) })))
      for (const s of own) {
        const r = run.replays.get(s.id)!
        assert.deepEqual([r.played, r.full, r.bad.toSorted()], [s.steps.length, null, rulesOf(s).filter((x) => x !== 'stuck')], `${s.id} without ${id}`)
        assert.equal(await canEnd([id], steps(s)), !rulesOf(s).includes('stuck'), `${s.id} without ${id}`)
      }
    }
    // With everything in place: the accepted steps run and break nothing, and each refused one is refused where it stands.
    const kept = mine.filter((s) => taken(s).length), sound = await play([], kept.map((s) => ({ key: s.id, steps: taken(s) })))
    for (const s of kept) {
      const r = sound.replays.get(s.id)!
      assert.deepEqual([r.played, r.bad], [taken(s).length, []], s.id)
      if (rulesOf(s).includes('stuck')) assert.equal(await canEnd([], taken(s)), true, s.id)
    }
    const refusals = mine.flatMap((s) => s.steps.flatMap((x, i) => (x.result === 'refused' ? [{ key: `${s.id}-${i}`, steps: [...s.steps.slice(0, i).filter((y) => y.result === 'accepted').map((y) => y.step), x.step] }] : [])))
    const stopped = await play([], refusals)
    for (const r of refusals) assert.deepEqual([stopped.replays.get(r.key)!.played, stopped.replays.get(r.key)!.full], [r.steps.length - 1, null], r.key)
    // A refused step is never left to look as if it had to happen.
    for (const s of mine) for (const [i, x] of s.steps.entries()) if (x.result === 'refused') assert.ok(s.expected.at(-1)!.text.includes(`"${x.text}"`))
  })
}

test('a protection that cannot be examined is named, and a count says which protections it leaves out', async () => {
  const dir = join(root, 'examples/double-charge'), { map, doc } = maps.get('double-charge')!
  const without: Variant[] = [{ id: 'cancel_checks', map: parseTransitions(await exportTransitions(dir, { off: ['cancel_checks'] })) }, { id: 'done_is_free', reason: 'too large' }]
  const all = makeScenarios(map, doc, words, { without }), one = makeScenarios(map, doc, words, { without, count: 1 })
  assert.deepEqual(all.coverage.guards!.unexamined, [{ id: 'done_is_free', reason: 'too large' }])
  assert.deepEqual([one.scenarios[0]!.guards, one.coverage.guards!.missing], [undefined, ['~cancel_checks#cancelled_is_free']])
  assert.deepEqual(one.scenarios, all.scenarios.slice(0, 1))
})
