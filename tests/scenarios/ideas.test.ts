/** Ideas tried on the map: the labels, the scenarios the tool adds, the first lines, the file format. */
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { before, test } from 'node:test'
import { parseTransitions, type TransitionMap } from '../../src/bind/transitions.ts'
import type { MapDoc } from '../../src/contract.ts'
import { exportTransitions } from '../../src/engine/index.ts'
import { entryOf, FORMATS, formatEntries, makeScenarios, mergedText, mergeIdeas, parseIdeas, scenarioWords, topRows, topText, type Idea, type Variant } from '../../src/scenarios/index.ts'
import { project } from '../cli/helpers.ts'

const root = join(import.meta.dirname, '../..'), w = scenarioWords.en
type Loaded = { doc: MapDoc; map: TransitionMap; without: Variant[] }
const maps = new Map<string, Loaded>()
before(async () => {
  for (const name of ['file-upload', 'double-charge']) {
    const dir = join(root, 'examples', name), doc = JSON.parse(readFileSync(join(dir, 'map.json'), 'utf8')) as MapDoc, without: Variant[] = []
    for (const g of [...doc.safeguards.filter((s) => !s.planned), ...doc.assumptions]) without.push({ id: g.id, map: parseTransitions(await exportTransitions(dir, { off: [g.id] })) })
    maps.set(name, { doc, map: parseTransitions(await exportTransitions(dir)), without })
  }
})
const idea = (id: string, steps: (string | undefined)[], more: Partial<Idea> = {}): Idea => ({
  id, title: `idea ${id}`, steps: steps.map((step, i) => ({ actor: 'Someone', text: `${id} does ${i}`, ...(step === undefined ? {} : { step }) })),
  values: [], expected: [{ text: 'all is well', from: 'rule' }], why: `because ${id}`, severity: 'high', ...more,
})
const merge = (l: Loaded, ideas: Idea[], limit?: number) => mergeIdeas(ideas, makeScenarios(l.map, l.doc, w, { without: l.without }), l.map, l.doc, w, l.without, limit)
const checks = (l: Loaded, ideas: Idea[]) => Object.fromEntries(merge(l, ideas).entries.filter((e) => e.from === 'idea').map((e) => [e.id, e.check]))

test('every idea gets the label the map gives it', () => {
  const l = maps.get('double-charge')!, c = checks(l, [
    idea('possible', ['b_asks', 'b_launches > job_b_finishes', '']),
    idea('breaks', ['b_asks > b_launches', 'job_a_finishes > job_b_finishes'], { before: 'a_asks > a_launches' }),
    idea('refused', ['a_asks', 'job_a_finishes', 'a_launches']),
    idea('guard', ['a_asks > a_launches', 'job_a_finishes', 'a_cancels']),
    idea('stopped', ['b_asks > b_launches', 'job_b_finishes'], { before: 'a_asks > a_launches > job_a_finishes' }),
    idea('outside', ['a_asks', undefined]),
    idea('again', ['b_asks', 'b_launches', 'job_b_finishes']),
    idea('bound', ['a_asks > a_cancels > a_asks > a_cancels', 'a_asks']),
  ])
  assert.deepEqual([c.possible!.result, c.possible!.tests, c.possible!.at], ['possible', [], undefined])
  assert.deepEqual([c.breaks!.result, c.breaks!.breaks, c.breaks!.at], ['breaks', ['charged_once'], { sentence: 2, step: 'job_b_finishes' }])
  // Refused by the map itself, not by a protection with a switch.
  assert.deepEqual([c.refused!.result, c.refused!.at, c.refused!.refusedBy], ['refused', { sentence: 2, step: 'job_a_finishes' }, undefined])
  assert.deepEqual([c.guard!.result, c.guard!.tests, c.guard!.sameTool], ['possible', [{ guard: 'cancel_checks', rule: 'cancelled_is_free' }], true])
  assert.deepEqual([c.stopped!.result, c.stopped!.at, c.stopped!.refusedBy, c.stopped!.tests], ['refused', { sentence: 1, step: 'b_launches' }, ['done_is_free'], [{ guard: 'done_is_free', rule: 'charged_once' }]])
  assert.deepEqual([c.outside!.result, c.outside!.tests, c.outside!.at], ['outside', [], undefined])
  assert.equal(c.again!.sameIdea, 'possible')
  assert.deepEqual([c.bound!.result, c.bound!.bound, c.bound!.tests], ['outside', 'asks', []])
})

test('no idea is lost, and the tool adds exactly what the ideas miss', () => {
  const l = maps.get('double-charge')!, ideas = [idea('out', [undefined]), idea('guard', ['a_asks > a_launches', 'job_a_finishes', 'a_cancels'])], m = merge(l, ideas)
  assert.deepEqual(m.entries.filter((e) => e.from === 'idea').map((e) => e.id).sort(), ['guard', 'out'])
  assert.deepEqual(m.summary.guards, { byIdeas: ['cancel_checks'], onlyByTool: ['done_is_free', 'queued_jobs_finish'], harmless: [], unexamined: [] })
  const broke = m.entries.filter((e) => e.from === 'tool').flatMap((e) => e.covers.filter((t) => t.includes('#')))
  assert.ok(broke.includes('job_b_finishes#charged_once') && !broke.includes('~cancel_checks#cancelled_is_free'))
  const guard = m.entries.find((e) => e.id === 'guard')!
  assert.deepEqual(guard.expected.map((e) => e.rule), [undefined, 'cancelled_is_free'])
  assert.match(mergedText(m, l.doc, w).join('\n'), /Covered by ideas: 1, only by the tool: 2\.\nThe ideas missed: "A page that was converted before/)
  // A limit takes from the end and says what it took.
  const few = merge(l, ideas, 2)
  assert.deepEqual([few.entries.length, few.summary.dropped.length], [2, m.entries.length - 2])
  assert.deepEqual(few.entries, m.entries.slice(0, 2))
})

for (const name of ['file-upload', 'double-charge']) test(`${name}: the tool's own scenarios, read back as ideas, get the same findings and leave nothing to add`, () => {
  const l = maps.get(name)!, set = makeScenarios(l.map, l.doc, w, { without: l.without }), entries = set.scenarios.map(entryOf)
  const m = merge(l, parseIdeas(entries.map((e) => JSON.stringify(e)).join('\n'), l.doc))
  assert.equal(m.summary.added, 0)
  for (const e of entries) {
    const c = m.entries.find((x) => x.id === e.id)!.check
    for (const t of e.check.tests) assert.ok(c.tests.some((x) => x.guard === t.guard && x.rule === t.rule), `${e.id} ${t.guard}`)
    assert.deepEqual([c.result, c.breaks, c.sameTool], [e.check.result, e.check.breaks, true], e.id)
  }
  const line = (x: typeof m) => x.entries.map((e) => ({ id: e.id, check: e.check, before: e.before, start: e.start }))
  assert.deepEqual(line(merge(l, parseIdeas(formatEntries(m, l.doc, w, 'json'), l.doc))), line(m))
})

test('the sentence at the start stands for ordinary steps only, in the words of the map', () => {
  for (const { doc, map, without } of maps.values()) for (const s of makeScenarios(map, doc, w, { level: 'pair', without }).scenarios) {
    if (!s.start) continue
    const head = s.start.before.split(' > ')
    assert.deepEqual(head, s.steps.slice(0, head.length).map((x) => x.step))
    assert.ok(head.length <= s.steps.length - 2 && new Set(head).size === head.length)
    for (const [i, id] of head.entries()) assert.deepEqual([doc.steps.find((x) => x.id === id)!.kind, s.steps[i]!.result], ['normal', 'accepted'])
    const own = [...Object.values(doc.fields ?? {}).flatMap((f) => [f.label, ...Object.values(f.values ?? {}).map((v) => `${f.label}: ${v}`)]), ...doc.steps.map((x) => x.label)]
    for (const part of s.start.text.replace(/^(At the beginning|Already done): /, '').split('; ')) assert.ok(own.includes(part), part)
  }
})

test('the first lines: one kind of damage after another, nothing believed without evidence', () => {
  const l = maps.get('double-charge')!, m = merge(l, [
    idea('guess', ['b_asks > b_launches', 'job_a_finishes > job_b_finishes'], { before: 'a_asks > a_launches', known: 'new', often: 'daily' }),
    idea('longer', ['a_asks > a_launches', 'job_a_finishes', 'a_cancels'], { known: 'has-test', often: 'twice a week', evidence: 'tests/x.ts' }),
    idea('out', [undefined], { known: 'known' }), idea('small', [undefined, undefined], { severity: 'low' }),
  ]), rows = topRows(m.entries, l.doc, w, 10), row = (id: string) => rows.find((r) => r.scenario === id)
  assert.deepEqual([rows[0]!.scenario, rows[0]!.basis, rows[0]!.happens, rows[0]!.known, rows[0]!.often], ['guess', 'breaks', 'The customer pays twice for one page.', 'unknown', 'unknown'])
  assert.deepEqual([row('longer')!.basis, row('longer')!.known, row('longer')!.often], ['protection', 'has-test', 'twice a week'])
  assert.deepEqual([row('out')!.basis, row('out')!.happens, row('out')!.known], ['outside', 'because out', 'unknown'])
  const order = ['breaks', 'protection', 'outside', 'order'], at = rows.map((r) => order.indexOf(r.basis))
  assert.deepEqual(at, at.toSorted((a, b) => a - b))
  assert.equal(topRows(m.entries, l.doc, w, 2).length, 2)
  assert.match(topText(rows, w), /^# The \d+ lines to read first\n\n## A rule breaks on the map today\n\n1\. \*\*The customer pays twice/)
  for (const f of FORMATS) assert.match(formatEntries(m, l.doc, w, f), /guess/)
})

test('mistakes in the file are named together, each with its line', () => {
  const { doc } = maps.get('double-charge')!, good = JSON.stringify(idea('a', ['a_asks']))
  assert.throws(() => parseIdeas([good, '{', good, JSON.stringify(idea('b', ['a_asks > nope'])), JSON.stringify({ ...idea('c', []), severity: 'huge' })].join('\n'), doc), (e: Error) => {
    assert.deepEqual(e.message.split('\n').map((x) => x.split(':')[0]), ['line 2', 'line 3', 'line 4', 'line 5', 'line 5'])
    return e.message.includes('the map has no step "nope"')
  })
  assert.throws(() => parseIdeas('\n', doc), /no idea/)
})

test('the command reads ideas from a file and shows the first lines before the list', async () => {
  const b = project({}, true), file = join(b.dir, 'ideas.jsonl')
  await b.cli('example', 'double-charge')
  writeFileSync(file, `${JSON.stringify(idea('mine', ['a_asks > a_launches', 'job_a_finishes', 'a_cancels']))}\n`)
  const r = await b.cli('scenarios', 'double-charge', '--ideas', 'ideas.jsonl', '--top', '2')
  assert.equal(r.code, 0)
  assert.match(r.out, /^# The 2 lines to read first[\s\S]*\| No \| Severity \| On the map \|[\s\S]*\| mine \| high \| possible; the tool finds this order too \|[\s\S]*Covered by ideas: 1, only by the tool: 2/)
  const json = (await b.cli('scenarios', 'double-charge', '--ideas', file, '--json')).json
  assert.deepEqual([json.summary.ideas, json.top.length > 0], [1, true])
  for (const bad of [['--ideas', 'none.jsonl'], ['--top', '0']]) assert.equal((await b.cli('scenarios', 'double-charge', ...bad)).code, 2)
  writeFileSync(file, '{}')
  assert.match((await b.cli('scenarios', 'double-charge', '--ideas', file)).err, /line 1: needs an id/)
})
