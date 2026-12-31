import assert from 'node:assert/strict'
import { readdirSync, rmSync } from 'node:fs'
import { test } from 'node:test'
import { exampleNames } from '../../src/cli/example.ts'
import { languageCode, projectSettings, userSettings } from '../../src/cli/language.ts'
import { Project } from '../../src/cli/project.ts'
import type { MapDoc } from '../../src/contract.ts'
import { problemsOf } from '../../src/engine/mapFile.ts'
import { reasonText } from '../../src/report/reasons.ts'
import { wordless } from '../../src/words.ts'
import { agreed, existsSync, join, project, readFileSync, root, writeFileSync, type Bench } from './helpers.ts'

const fresh = (...a: Parameters<typeof project>): Bench => { const b = project(...a); rmSync(userSettings(b.home)); return b }
const saved = (b: Bench) => JSON.parse(readFileSync(userSettings(b.home), 'utf8')).language
const setup = (b: Bench, ...more: string[]) => b.cli('setup', '--no-engine', '--agent', 'claude', ...more)

test('setup without a language: asks at the terminal, else stops and tells the agent to ask', async () => {
  const b = fresh()
  for (const more of [[], ['--yes'], ['--dry-run']]) {
    const r = await setup(b, ...more)
    assert.equal(r.code, 2)
    assert.match(r.err, /Ask the user which one; do not guess/)
  }
  assert.equal(existsSync(userSettings(b.home)) || existsSync(join(b.home, '.claude.json')), false, 'nothing was written')

  const asked: string[] = [], answers = ['', 'klingon language', 'Türkçe', 'e']
  b.ctx.ask = async (q) => { asked.push(q); return answers.shift()! }
  const r = await setup(b)
  assert.equal(r.code, 0)
  assert.equal(saved(b), 'tr')
  assert.match(asked.at(-1)!, /Yapayım mı/, 'speaks the chosen language from then on')
  assert.match(r.out, /Değişenler/)
})

test('setup asks once: later runs keep the choice, --language changes it, --undo takes it back', async () => {
  const b = fresh()
  assert.match((await setup(b, '--language', 'tr', '--dry-run')).out, /haritaların ve raporların dili: Türkçe/)
  assert.equal(existsSync(userSettings(b.home)), false, 'a dry run stores nothing')
  await setup(b, '--language', 'tr', '--yes')
  assert.match((await setup(b, '--yes')).out, /Her şey zaten kurulu/)
  await setup(b, '--language=de', '--yes')
  assert.equal(saved(b), 'de')
  assert.equal((await setup(b, '--language', 'xx', '--yes')).code, 2)
  assert.equal((await b.cli('setup', '--undo', '--yes')).code, 0)
  assert.equal(existsSync(userSettings(b.home)), false)
})

test('language shows and changes the choice; a project may differ; --lang only moves the frame', async () => {
  const b = fresh()
  assert.equal((await b.cli('language')).code, 6)
  assert.equal((await b.cli('language', 'tr', '--json')).json.name, 'Türkçe')
  assert.match((await b.cli('language', 'en', '--this-project')).out, /only for this project/)
  assert.deepEqual([(await b.cli('language', '--json')).json.language, (await b.cli('language', '--json')).json.from], ['en', 'project'])
  rmSync(projectSettings(new Project(b.dir)))
  assert.match((await b.cli('language')).out, /^Dil: Türkçe/)
  assert.match((await b.cli('language', '--lang', 'en')).out, /^Language: Türkçe/)
  assert.match((await b.cli('language', 'de')).out, /own sentences are in English/)
  writeFileSync(userSettings(b.home), '{ broken')
  assert.match((await b.cli('language')).err, /Repair it with/)
  assert.equal((await b.cli('language', 'en')).code, 0, 'the command that repairs it still works')
})

test('language codes: usual spellings are understood, inventions are not', () => {
  for (const [given, want] of [['TR', 'tr'], ['tr_TR', 'tr-TR'], ['İngilizce', 'en'], ['pt-br', 'pt-BR'], ['xx', null], ['', null], ['../x', null]] as const) assert.equal(languageCode(given), want, given)
})

test('new, check and propose need the choice; check refuses another language and reminds', async () => {
  const b = fresh()
  for (const c of [['new', 'x'], ['check', 'coupon'], ['propose', 'coupon']]) assert.equal((await b.cli(...c)).code, 6, c.join(' '))
  await b.cli('language', 'tr')
  const bad = await b.cli('check', 'coupon', '--json')
  assert.equal(bad.code, 5)
  assert.match(bad.json.problems[0], /haritada dil "en" yazıyor, seçilen dil "tr".*language <kod> --this-project/)
  assert.equal((await b.cli('propose', 'coupon')).code, 5)
  b.edit((d) => { d.language = 'tr' })
  assert.match((await b.cli('check', 'coupon')).out, /Hatırlatma: insanın okuyacağı her şey Türkçe \(tr\) yazılır/)
  await b.cli('propose', 'coupon')
  assert.ok(b.log.some((l) => /Türkçe \(tr\)/.test(l)))
  const made = await b.cli('new', 'orders', '--json')
  assert.equal(JSON.parse(readFileSync(join(made.json.dir, 'map.json'), 'utf8')).language, 'tr')
})

test('a language the tool has no sentences in: English frame, and the agent is told to translate it', async () => {
  const b = fresh()
  await b.cli('language', 'de')
  b.edit((d) => { d.language = 'de' })
  const r = await b.cli('propose', 'coupon', '--json')
  assert.match(r.json.message, /^I have drawn the map/)
  assert.match(r.json.next, /Translate them into Deutsch/)
})

test('fields: shape is checked, names and texts without words are listed', () => {
  const doc = JSON.parse(readFileSync(join(root, 'engine/template/map.json'), 'utf8')) as MapDoc
  assert.deepEqual(problemsOf(doc), [])
  const state = { discounts: 1, 'request A': 'Paid', extra: 'New' }
  assert.deepEqual(wordless(doc, [state]), ['extra', 'extra = New'])
  delete doc.fields!['request A']!.values!.Paid
  assert.deepEqual(wordless(doc, [state]), ['extra', 'extra = New', 'request A = Paid'])
  doc.fields = { a: { label: '' }, b: { label: 'B', values: { x: '' } } }
  assert.equal(problemsOf(doc).length, 2)
})

const bug = { outcome: (id: string) => (id === 'one_discount' ? 'broken' as const : 'held' as const) }
const sentences = (more: object = {}) => ({ findings: [{ id: 'F1', summary: 'A shop gives one discount twice.', actual: 'Both requests saw a free coupon.', expected: 'The second one is refused.', ...more }] })
const say = (b: Bench, w: object) => { const f = join(b.dir, 'w.json'); writeFileSync(f, JSON.stringify(w)); return f }

test('report --final waits for the sentences, and automatic ones are marked until they come', async () => {
  const b = project(bug)
  await agreed(b); await b.cli('explore', 'coupon')
  const file = join(b.dir, '.pathstorm/runs/run-001/result.json'), r = JSON.parse(readFileSync(file, 'utf8'))
  r.findings[0].automatic = ['actual', 'expected']; writeFileSync(file, JSON.stringify(r))
  const early = await b.cli('report', 'run-001', '--final')
  assert.equal(early.code, 4)
  assert.match(early.err, /F1: summary, actual, expected/)
  assert.match((await b.cli('report', 'run-001')).out, /What happens: a \(written by the tool, not yet for people\)/)
  const half = await b.cli('report', 'run-001', '--words', say(b, sentences({ expected: undefined })), '--final')
  assert.match(half.err, /F1: expected/)
  assert.doesNotMatch(half.err, /summary,/)
  const done = await b.cli('report', 'run-001', '--words', say(b, sentences()), '--final')
  assert.match(done.out, /In short: A shop gives one discount twice\./)
  assert.doesNotMatch(done.out, /not yet for people/)
  assert.ok(b.log.some((l) => /Now show it, once: pathstorm open run-001/.test(l)))
})

test('explore names the next step and not the page', async () => {
  const b = project(bug)
  await agreed(b)
  const r = await b.cli('explore', 'coupon')
  assert.match(r.out, /Run: run-001\nNext: .*bind coupon --run run-001.*prove <finding> --run run-001/)
  assert.doesNotMatch(r.out, /pathstorm open/)
})

test('the reader gets words for names, values, yes and no', async () => {
  const b = project(bug)
  b.edit((d) => { d.fields = { x: { label: 'Discounts given', values: { 1: 'one' } } } })
  await agreed(b); await b.cli('explore', 'coupon')
  assert.match((await b.cli('report', 'run-001')).out, /Discounts given: one/)
})

test('every reason the engine can give has a Turkish form', () => {
  const source = readFileSync(join(root, 'src/engine/gates.ts'), 'utf8') + readFileSync(join(root, 'src/engine/explore.ts'), 'utf8')
  const codes = [...new Set([...source.matchAll(/(?:add\(gates\.\w+, |code: )'([a-z-]+)'/g)].map((m) => m[1]!))]
  assert.ok(codes.length > 20)
  for (const code of codes) {
    const text = reasonText({ verdict: 'UNDECIDED', reason: 'english', gates: [{ code, ids: ['x', 'y'], text: 'english' }], rules: [], stuck: { count: 0 } } as never, 'tr')!
    assert.ok(text && !/^english$|undefined/.test(text), code)
  }
})

test('examples: both languages have the same ids and every text is translated', () => {
  assert.deepEqual(exampleNames(), ['double-charge', 'file-upload', 'file-upload-large', 'update-script'])
  for (const name of exampleNames()) {
    const read = (f: string) => JSON.parse(readFileSync(join(root, 'examples', name, f), 'utf8'))
    const en = read('map.json') as MapDoc, tr = read('map.tr.json') as MapDoc
    assert.deepEqual([problemsOf(en), problemsOf(tr), en.language, tr.language], [[], [], 'en', 'tr'])
    const bones = (d: MapDoc) => ({ id: d.id, actors: d.actors.map((a) => [a.id, a.kind]), steps: d.steps.map((s) => [s.id, s.actor, s.kind, s.refs, !!s.offReason]), rules: d.rules.map((r) => [r.id, r.allowed, r.forbidden, !!r.when]), guards: d.safeguards.map((g) => [g.id, g.planned, g.refs]), a: d.assumptions.map((a) => a.id), b: d.bounds.map((b) => [b.id, b.value]), fields: Object.entries(d.fields!).map(([k, f]) => [k, Object.keys(f.values ?? {}).sort()]), n: [d.willTry.length, d.notCovered.length] })
    assert.deepEqual(bones(tr), bones(en), name)
    const texts = (d: MapDoc) => [d.title, d.goal, ...d.actors.map((a) => a.label), ...d.steps.flatMap((s) => [s.label, s.offReason]), ...d.rules.flatMap((r) => [r.text, r.harm, r.when, ...r.source.map((s) => s.quote)]), ...d.safeguards.map((g) => g.label), ...d.assumptions.map((a) => a.text), ...d.bounds.flatMap((b) => [b.label, b.why]), ...d.willTry, ...d.notCovered, ...Object.values(d.fields!).map((f) => f.label)]
    texts(en).forEach((t, i) => { if (t) assert.notEqual(texts(tr)[i], t, `${name}: "${t}" is not translated`) })
    const words = [read('words.json'), read('words.tr.json')]
    assert.deepEqual(Object.keys(words[0].findings), Object.keys(words[1].findings))
  }
})

test('example puts map, code and a finished run into an empty folder, in the chosen language', async () => {
  const b = fresh(bug)
  for (const x of ['.pathstorm', 'CouponController.php']) rmSync(join(b.dir, x), { recursive: true })
  assert.equal((await b.cli('example')).code, 6)
  await b.cli('language', 'tr')
  const r = await b.cli('example', 'file-upload-large', '--json'), doc = JSON.parse(readFileSync(join(r.json.dir, 'map.json'), 'utf8')) as MapDoc
  assert.equal(doc.title, 'Yükleme, iptal ve temizlik (üç yükleme)')
  for (const s of [...doc.steps, ...doc.safeguards]) for (const ref of s.refs) assert.equal(new Project(b.dir).refProblem(ref.file, ref.line), null)
  assert.match((await b.cli('report', r.json.runId)).out, /Bu, araçla gelen bir örnek/)
  assert.match((await b.cli('example', 'file-upload-large')).err, /zaten/)
  assert.match((await b.cli('example', 'nope')).err, /Olanlar: double-charge, file-upload, file-upload-large, update-script/)
  assert.match((await b.cli('example', 'double-charge', '--proof')).err, /kanıtı yok/)
  // The example is no way around the ok.
  assert.equal((await b.cli('explore', 'file-upload-large')).code, 3)
})

test('example without a name: lists in a project, works in an empty folder and there again', async () => {
  const b = project(bug), before = readdirSync(join(b.dir, '.pathstorm/maps')), names = exampleNames()
  const list = await b.cli('example'), data = await b.cli('example', '--json'), proof = await b.cli('example', '--proof')
  for (const r of [list, data, proof]) assert.equal(r.code, 0, r.err)
  for (const name of names) assert.match(list.out, new RegExp(`^${name}  \\S`, 'm'))
  assert.match(list.out, /Nothing was written\. pathstorm example <name>/)
  assert.deepEqual(data.json.examples.map((e: { id: string }) => e.id), names)
  assert.deepEqual([readdirSync(join(b.dir, '.pathstorm/maps')), existsSync(join(b.dir, '.pathstorm/examples'))], [before, false])
  // Only maps, no code: still somebody's project.
  rmSync(join(b.dir, 'CouponController.php'))
  assert.match((await b.cli('example')).out, /Nothing was written/)
  rmSync(join(b.dir, '.pathstorm'), { recursive: true })
  assert.equal((await b.cli('example', '--json')).json.example, 'file-upload')
  assert.match((await b.cli('example')).err, /is a map "file-upload" here already/)
})

test('the proof of an example never downloads without a yes', async () => {
  const b = project()
  await b.cli('example', 'file-upload')
  const r = await b.cli('example', 'file-upload', '--proof')
  assert.ok(r.code === 6 || (r.code === 2 && /Ask the user, then add --yes/.test(r.err)), r.err)
})

test('the report tells what the same order does with the fix', async () => {
  const b = project(bug)
  await agreed(b); await b.cli('explore', 'coupon')
  const file = join(b.dir, '.pathstorm/runs/run-001/result.json'), r = JSON.parse(readFileSync(file, 'utf8')), [f] = r.findings
  f.afterFix = { path: f.path, refused: null, instead: [], differs: { index: 0, fields: ['x'] }, because: ['Row lock'], breaks: ['refused_only_if_used'] }
  writeFileSync(file, JSON.stringify(r))
  assert.match((await b.cli('report', 'run-001')).out, /The same order with the fix: still runs\. From step 1 on it ends differently \(x: 1\)\. Because of: Row lock\. STILL BREAKS: If a request is refused/)
  f.afterFix = { path: [], refused: { step: 'a_read', actor: 'request_a', label: 'Reads' }, instead: [], replaced: true, breaks: [] }
  writeFileSync(file, JSON.stringify(r))
  assert.match((await b.cli('report', 'run-001')).out, /does not exist any more, the fix replaced the step "Reads"/)
})
