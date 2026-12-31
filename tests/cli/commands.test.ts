import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { test } from 'node:test'
import { bindingOf, type RaceResult } from '../../src/bind/index.ts'
import type { BindPart } from '../../src/cli/tools.ts'
import { realTools } from '../../src/cli/tools.ts'
import { agreed, join, project, readFileSync, writeFileSync, type Bench } from './helpers.ts'

const yes = { answer: 'yes', why: 'because', evidence: ['CouponController.php:3'] }, no = { ...yes, answer: 'no' }, unsure = { ...yes, answer: 'unsure' }
const base = { writers: { paths: [{ name: 'web', evidence: ['CouponController.php:19'] }] }, order: yes, harm: yes, known: no, guard: no, otherRisk: no }
const ask = async (b: Bench, answers: object) => (await b.cli('needed', '--answers', JSON.stringify({ ...base, ...answers }), '--json')).json

test('needed: five verdicts by fixed rules', async () => {
  const b = project(), calm = { ...no, reason: 'never-overlaps' }
  const table: [object, string][] = [
    [{}, 'MAP'],
    [{ otherRisk: { ...yes, risk: 'permissions' } }, 'MAP_AND_SIBLING'],
    [{ order: calm, otherRisk: { ...yes, risk: 'parsing' } }, 'SIBLING'],
    [{ known: yes }, 'SIBLING'],
    [{ order: calm, harm: no }, 'NORMAL_TEST'],
    [{ harm: no }, 'NORMAL_TEST'],
    [{ order: { ...no, reason: 'guarded' } }, 'MAP'],
    [{ order: calm, guard: yes }, 'MAP'],
    [{ order: unsure }, 'NOT_ENOUGH_INFO'],
    [{ order: unsure, readAgain: true }, 'MAP'],
    [{ known: unsure }, 'MAP'],
  ]
  for (const [answers, want] of table) assert.equal((await ask(b, answers)).verdict, want, JSON.stringify(answers))
})

test('needed: a no without evidence, a line that is not there and a contradiction are refused', async () => {
  const b = project()
  for (const bad of [
    { harm: { answer: 'no', why: 'small', evidence: [] } }, { harm: { answer: 'no', evidence: ['CouponController.php:1'] } },
    { order: { ...yes, evidence: ['CouponController.php:4000'] } }, { order: { ...yes, evidence: ['nowhere.php:1'] } }, { order: { ...yes, evidence: ['../../etc/hosts:1'] } },
    { order: no }, { writers: { paths: [] } }, { otherRisk: yes }, { guard: undefined },
    { order: { ...no, reason: 'never-overlaps' }, writers: { paths: [base.writers.paths[0], { name: 'job', evidence: ['CouponController.php:9'] }] } },
  ]) assert.equal((await ask(b, bad)).verdict, 'NOT_ENOUGH_INFO', JSON.stringify(bad))
  assert.equal((await b.cli('needed', '--answers', '{}')).code, 4)
  assert.match((await b.cli('needed', '--lang', 'tr')).out, /Aynı veriye yazan yollar/)
})

test('new makes a map from the template, check refuses the untouched example', async () => {
  const b = project()
  const made = await b.cli('new', 'orders', '--json')
  assert.equal(JSON.parse(readFileSync(join(made.json.dir, 'map.json'), 'utf8')).id, 'orders')
  assert.match((await b.cli('check', 'orders')).out, /unchanged example/)
  assert.equal((await b.cli('new', 'orders')).code, 2)
  assert.equal((await b.cli('new', '../x')).code, 2)
})

test('check never tells that a forbidden example is possible, and finds dead places in the code', async () => {
  const b = project(), ok = await b.cli('check', 'coupon', '--json')
  assert.equal(ok.code, 0)
  assert.doesNotMatch(ok.out, /possible|forbidden example of rule/)
  b.edit((d) => { d.steps[0]!.refs = [{ file: 'CouponController.php', line: 400 }] })
  const bad = await b.cli('check', 'coupon')
  assert.equal(bad.code, 5)
  assert.match(bad.out, /a_read: CouponController.php:400/)
  assert.equal((await b.cli('propose', 'coupon')).code, 5, 'no message for a map that is not ready')
})

test('propose: the exact message, one assumption, and only what is new later', async () => {
  const b = project()
  await b.cli('language', 'tr')
  b.edit((d) => { d.language = 'tr'; d.assumptions.push({ id: 'two', text: 'İkinci varsayım.' }) })
  const first = await b.cli('propose', 'coupon')
  assert.equal(first.out, [
    'Haritayı çıkardım, haberin olsun.', 'Taraflar: Request A, Request B, Staff', 'Kurallar:',
    '- If one coupon gives two discounts, that is a bug.', '- If a request is refused although nobody got the discount, that is a bug.',
    'Deneyeceklerim:', '- the same request twice', '- two requests in every order', '- a crash between the two writes',
    'Şöyle varsaydım: Nobody sets a used coupon back by hand. (1 tane daha raporda)',
    'Değiştirmek istediğin bir şey varsa yaz, yoksa "tamam" de, başlayayım.',
  ].join('\n'))
  b.edit((d) => { d.assumptions = [] })
  const again = await b.cli('propose', 'coupon', '--json')
  assert.doesNotMatch(again.json.message, /varsaydım/)
  assert.equal((await b.cli('approve', 'coupon', '--reply', 'tamam', '--message', again.json.messageId)).code, 0)
  await b.cli('language', 'en')
  b.edit((d) => { d.language = 'en'; d.goal = 'more'; d.rules[1]!.text = 'If nobody got the discount, refusing is a bug.' })
  const later = (await b.cli('propose', 'coupon')).out
  assert.match(later, /Rules:\n- \(changed\) If nobody got the discount, refusing is a bug\.\n- 1 stored rule stays as it is\./)
  assert.doesNotMatch(later, /two discounts/)
  assert.match(later, /^I have drawn the map, so you know\.\n[\s\S]*say "ok" and I will start\.$/)
})

test('a partial run is never clean; what it found counts', async () => {
  const b = project({ dieAfter: {} })
  await agreed(b)
  const cut = await b.cli('explore', 'coupon', '--json')
  assert.equal(cut.json.explorations[0].verdict, 'PARTIAL', 'the engine returned a clean result, but its last line is missing')
  assert.equal(cut.code, 4)
  assert.match((await b.cli('report')).out, /PARTIAL: the exploration did not finish\. This is not a clean result/)
  assert.equal((await b.cli('report', '--final')).code, 6)
  b.engine.script.dieAfter = { found: [], withFix: ['one_discount'] }
  const onlyFix = await b.cli('explore', 'coupon')
  assert.match(onlyFix.out, /Code as it is: PARTIAL[\s\S]*the run saw the fix itself break: one_discount/)
  b.engine.script.dieAfter = { found: ['one_discount'] }
  const found = await b.cli('explore', 'coupon', '--json')
  assert.equal(found.json.explorations[0].verdict, 'POSSIBLE_BUG')
  assert.equal(found.json.explorations[0].rules.find((r: { id: string }) => r.id === 'refused_only_if_used').outcome, 'untested')
})

test('the agent can describe a finding, but neither confirm nor accept it', async () => {
  const b = project({ outcome: (id) => (id === 'one_discount' ? 'broken' : 'held') })
  await agreed(b)
  await b.cli('explore', 'coupon')
  const file = join(b.dir, 'words.json'), say = async (w: object) => { writeFileSync(file, JSON.stringify(w)); return b.cli('report', '--words', file) }
  assert.equal((await say({ findings: [{ id: 'F1', status: 'confirmed' }] })).code, 2)
  assert.equal((await say({ findings: [{ id: 'F1', status: 'accepted' }] })).code, 2)
  const r = await say({ findings: [{ id: 'F1', harm: 'The shop loses money.' }], pendingDecisions: ['Refund or keep?'] })
  assert.match(r.out, /The shop loses money\./)
  assert.ok(r.out.indexOf('Refund or keep?') < r.out.indexOf('## Assumptions'))
})

const start = { stock: 1 }, end = { stock: 0 }
function fakeBind(o: { replay?: 'match' | 'difference'; fits?: boolean; race?: Partial<RaceResult>; unknown?: string[]; old?: string; serial?: string; fixed?: string; got?: any[] }): BindPart {
  const colour = (c = 'green') => ({ colour: c, runs: 5, counts: {}, reasons: [] })
  return {
    replay: async (options: unknown) => { o.got?.push(options); return { outcome: o.replay ?? 'match', binding: { state: o.replay === 'difference' ? 'UNBOUND' : 'BOUND_SEQUENTIAL', checked: 3, total: 9 }, callsTried: 3, notes: [], writeLog: { unknown: (o.unknown ?? []).map((write) => ({ call: 'buy', write, statement: null, path: [] })), split: [], neverSeen: [], statements: 4 } } },
    Bench: { open: async () => ({ close: async () => {} }) }, race: async () => ({ outcome: 'green', ending: 'overlapped', start, end, ...o.race }), parseTransitions: () => ({}), bindingOf, raceFitsMap: () => ({ fits: o.fits ?? true, actual: end, allowed: [] }),
    prove: async (options: unknown) => { o.got?.push(options); return { verdict: 'proven', why: 'w', overlappedOld: colour(o.old), serialOld: colour(o.serial), overlappedFixed: colour(o.fixed), sweepFixed: [] } },
  } as unknown as BindPart
}
const race = { a: 'buy', b: 'buy', holdA: { before: 'update' }, rule: { id: 'one_discount', text: '', holds: [] } }
const settings = { driver: { command: ['x'] }, database: { host: '127.0.0.1', port: 1, user: '', password: 'pw-not-stored', database: 'd' }, calls: { buy: { steps: ['a_read', 'a_write'], when: { a: 'Idle' } } }, skip: ['a_dies'], notObserved: ['request A'] }
const use = (b: Bench, bind: BindPart) => { b.ctx.tools = { ...b.ctx.tools, bind: async () => bind } }

test('bind: numbers, choices and unmapped writes always stand beside the state', async () => {
  const b = project()
  await agreed(b)
  assert.equal((await b.cli('bind', 'coupon')).code, 6, 'there is no run yet')
  await b.cli('explore', 'coupon')
  assert.match((await b.cli('report')).out, /NOT TIED TO THE CODE \(0\/0\)\. The map was not compared with the real code/)
  writeFileSync(join(b.map, 'bind.json'), JSON.stringify({ ...settings, races: [{ name: 'two buyers', race }] }))
  use(b, fakeBind({ unknown: ['insert audit'] }))
  const r = await b.cli('bind', 'coupon')
  assert.equal(r.code, 1, 'an unknown write is a problem')
  // "Request A" is the word map.fields has for the value "request A".
  for (const part of ['TIED, ONE REQUEST AT A TIME (3/9)', '3 of 9 transitions', 'buy = a_read, a_write', 'buy: {"a":"Idle"}', 'a_dies', 'Request A', 'buy: insert audit']) assert.ok(r.out.includes(part), `${part}\n${r.out}`)
  assert.ok((await b.cli('report')).out.includes('buy: insert audit'))
  assert.doesNotMatch(readFileSync(join(b.dir, '.pathstorm/runs/run-001/binding.json'), 'utf8'), /pw-not-stored/)
})

test('bind: the race state is given only when every race fits the map; a contradiction unties', async () => {
  for (const [bind, want] of [
    [{ fits: true }, 'BOUND_RACE'], [{ fits: false }, 'UNBOUND'], [{ race: { outcome: 'invalid' as const } }, 'BOUND_SEQUENTIAL'], [{ replay: 'difference' as const }, 'UNBOUND'],
  ] as const) {
    const b = project()
    await agreed(b)
    await b.cli('explore', 'coupon')
    writeFileSync(join(b.map, 'bind.json'), JSON.stringify({ ...settings, races: [{ name: 'two buyers', race }] }))
    use(b, fakeBind(bind))
    assert.equal((await b.cli('bind', 'coupon', '--json')).json.binding.state, want, JSON.stringify(bind))
    // A later change of the map makes the comparison worthless for the new run.
    b.edit((d) => { d.bounds[0]!.value = 2 })
    assert.equal((await b.cli('explore', 'coupon', '--json')).json.binding.state, 'UNBOUND')
  }
})

test('prove: only red together and green one at a time confirms a bug', async () => {
  for (const [o, status] of [[{ old: 'red' }, 'confirmed'], [{ old: 'red', serial: 'red' }, 'possible'], [{ old: 'green' }, 'possible'], [{ old: 'unstable' }, 'possible'], [{ old: 'invalid' }, 'possible']] as const) {
    const b = project({ outcome: (id) => (id === 'one_discount' ? 'broken' : 'held') }), got: any[] = []
    await agreed(b)
    await b.cli('explore', 'coupon')
    use(b, fakeBind({ ...o, got }))
    assert.equal((await b.cli('prove', 'F1')).code, 6, 'the settings are missing')
    const file = join(b.map, 'prove.F1.json'), config = { ...settings, race, old: { repo: '.', ref: 'HEAD' } }
    writeFileSync(file, JSON.stringify({ ...config, race: { ...race, rule: { ...race.rule, id: 'other' } } }))
    assert.equal((await b.cli('prove', 'F1')).code, 2, 'the proof must be about the same rule')
    writeFileSync(file, JSON.stringify(config))
    const r = await b.cli('prove', 'F1', '--json')
    assert.equal(r.json.status, status, JSON.stringify(o))
    assert.equal(r.json.proof.overlappedFixed, 'invalid', 'without a fix nothing is said about one')
    assert.equal(got[0].old.repo, b.dir)
  }
})

test('report --html puts the result into the page, and labels cannot leave it', async (t) => {
  const { uiRoot } = await import('../../src/report/html.ts'), { existsSync } = await import('node:fs')
  if (!existsSync(join(uiRoot, 'report.html'))) return t.skip('the interface is not built')
  const b = project()
  b.edit((d) => { d.title = '</script><script>alert(1)</script> $& $1' })
  await agreed(b)
  await b.cli('explore', 'coupon')
  const file = join(b.dir, 'r.html')
  assert.equal((await b.cli('report', '--html', file)).code, 0)
  const html = readFileSync(file, 'utf8'), data = /id="embedded-result">([\s\S]*?)<\/script>/.exec(html)![1]!
  assert.equal(JSON.parse(data).map.title, '</script><script>alert(1)</script> $& $1')
  assert.doesNotMatch(html, /<script>alert/)
})

test('the report shows stuck work, rules that cannot break, and who passed the ok on', async () => {
  const b = project(), real = b.engine.exploreMap
  b.engine.exploreMap = async (dir, o) => {
    const r = await real(dir, o), file = join(o.runDir!, 'result.json'), saved = JSON.parse(readFileSync(file, 'utf8'))
    saved.explorations[0].stuck = { count: 4 }
    saved.explorations[0].rules[1] = { id: 'refused_only_if_used', outcome: 'untested', whenSeen: null, cannotBreak: 'nobody is refused here' }
    saved.safeguardTable = [{ safeguard: 'lock', rule: 'stuck', alarm: true }]
    writeFileSync(file, JSON.stringify(saved))
    return r
  }
  await b.cli('propose', 'coupon')
  await b.cli('approve', 'coupon', '--reply', 'ok', '--relayed-by', 'the project lead')
  await b.cli('explore', 'coupon')
  const text = (await b.cli('report')).out
  for (const p of ['[stuck] BROKEN, 4 states where nothing can happen', 'cannot be broken on this map, so it says nothing (nobody is refused here)', 'without it breaks: Work that was started can always be finished', 'passed on by the project lead']) assert.ok(text.includes(p), `${p}\n${text}`)
})

test('unknown words, flags and maps end with exit code 2 and a plain sentence', async () => {
  const b = project()
  for (const argv of [['fly'], ['check', '--nope'], ['check', 'a', 'b'], ['check', 'nothere'], ['report', '../../etc']]) assert.equal((await b.cli(...argv)).code, 2, argv.join(' '))
  assert.equal((await b.cli('--help')).code, 0)
  mkdirSync(join(b.dir, 'deep/er'), { recursive: true })
  b.ctx.cwd = join(b.dir, 'deep/er')
  assert.equal((await b.cli('check', 'coupon')).code, 0, 'found from a folder below')
})

const mysqld = (await realTools.bind()).findMysqld()
test('real binding part: a PHP shop on a temporary MySQL server, bound and proved', { skip: mysqld ? false : 'no mysqld here', timeout: 120_000 }, async () => {
  const { shopSteps, exportMap } = await import('../bind/shopMap.ts'), { cpSync } = await import('node:fs'), { root } = await import('./helpers.ts')
  const b = project({ outcome: (id) => (id === 'one_discount' ? 'broken' : 'held') })
  b.edit((d) => { d.steps = shopSteps.map(([id]) => ({ id: id as string, label: id as string, actor: 'staff', kind: 'normal' as const, refs: [] })); for (const r of d.rules) { r.allowed = ['buy_ann']; r.forbidden = ['buy_bob'] } })
  b.engine.exportTransitions = async () => `${exportMap({ stock: 1, ann: 'none', bob: 'none' }, shopSteps).join('\n')}\n`
  await agreed(b)
  await b.cli('explore', 'coupon')
  const shop = join(root, 'tests/bind/shop/php')
  for (const twin of ['old', 'fixed']) { cpSync(join(shop, twin), join(b.dir, twin), { recursive: true }); for (const f of [join(shop, 'driver.php'), join(root, 'src/bind/drivers/pathstorm.php')]) cpSync(f, join(b.dir, twin, f.split('/').at(-1)!)) }
  writeFileSync(join(b.map, 'bind.json'), JSON.stringify({ driver: { command: ['php', 'driver.php'], cwd: 'fixed' }, database: 'temporary' }))
  const bound = await b.cli('bind', 'coupon', '--json')
  assert.equal(bound.json.binding.state, 'BOUND_SEQUENTIAL', bound.out)
  const hold = { a: 'buy_ann', b: 'buy_bob', holdA: { before: '^\\s*update items' }, rule: { id: 'one_discount', text: 'one item is never sold twice', holds: [{ left: { name: 'stock' }, op: '>=', right: { value: 0 } }, { left: { sum: ['accepted.a', 'accepted.b'] }, op: '<=', right: { value: 1 } }] } }
  writeFileSync(join(b.map, 'prove.F1.json'), JSON.stringify({ driver: { command: ['php', 'driver.php'] }, database: 'temporary', old: { folder: 'old' }, fixed: { folder: 'fixed' }, race: hold, repeats: 2, fix: { summary: 'the update checks the stock itself' } }))
  const proof = await b.cli('prove', 'F1', '--json')
  assert.equal(proof.json.verdict, 'proven', proof.out)
  assert.equal(proof.json.status, 'confirmed')
})
