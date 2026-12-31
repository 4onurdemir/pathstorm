/** Builds the development data. Counts come from dev/explore.ts, proof output from really running dev/demo, the diff from `diff`. */
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import type { Exploration, Finding, Colour, Result, RunEvent } from '../src/types.ts'
import { explore, type Explored, fieldsOf, type Move, type Options, replay, RULE_IDS, STEP_ACTOR } from './explore.ts'
import { mapDoc, words } from './words.ts'

const here = import.meta.dirname
const out = join(here, '.fixtures')
rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true })

const oldSrc = readFileSync(join(here, 'demo/upload.old.mjs'), 'utf8').split('\n')
const newSrc = readFileSync(join(here, 'demo/upload.fixed.mjs'), 'utf8').split('\n')
const refIn = (needle: string) => {
  for (const [file, src] of [['demo/upload.old.mjs', oldSrc], ['demo/upload.fixed.mjs', newSrc]] as const) {
    const i = src.findIndex((l) => l.includes(needle)); if (i >= 0) return [{ file, line: i + 1 }]
  }
  throw new Error(`no line for ${needle}`)
}
const diff = spawnSync('diff', ['-u', '-L', 'a/demo/upload.mjs', '-L', 'b/demo/upload.mjs', 'demo/upload.old.mjs', 'demo/upload.fixed.mjs'], { cwd: here, encoding: 'utf8' }).stdout
const runs = (['old overlapped', 'old serial', 'fixed overlapped'] as const).map((a) => {
  const r = spawnSync('node', ['demo/prove.mjs', ...a.split(' ')], { cwd: here, encoding: 'utf8' })
  const colour: Colour = r.status === 1 && r.stdout.includes('FAIL') ? 'red' : r.status === 0 ? 'green' : 'invalid'
  return { colour, text: `$ node prove.mjs ${a}\n${r.stdout}` }
})
const proof = { overlappedOld: runs[0].colour, serialOld: runs[1].colour, overlappedFixed: runs[2].colour, output: runs.map((r) => r.text).join('\n') }

type L = 'en' | 'tr'
type Size = { uploads: number; chunks: number; restarts: number }
const clean = (e: Explored): Exploration => { const { progress: _p, found: _f, routes: _r, ...rest } = e; return rest }

function build(runId: string, l: L, size: Size, kind: 'fixed' | 'possible' | 'unbound' | 'partial' | 'broken' | 'undecided', startedAt: string) {
  const tr = l === 'tr'
  const t = (en: string, trText: string) => (tr ? trText : en)
  const map = mapDoc(l, runId.replace(/-\d+$/, ''), size, refIn)
  const old: Options = { ...size, conditional: false, discard: false }
  const fixed: Options = { ...size, conditional: true, discard: true }
  const w = words[l]
  const before = kind === 'fixed' ? explore(old, w, 'before') : null
  const es: Explored[] =
    before ? [before, explore({ ...fixed, keep: before.routes[0] ?? [] }, w, 'after')]
    : kind === 'possible' ? [explore(old, w, 'before')]
    : kind === 'partial' ? [explore({ ...fixed, maxStates: 20000 }, w, 'before')]
    : kind === 'broken' ? [explore({ ...fixed, uploads: 1, controlWorks: false }, w, 'before')]
    : kind === 'undecided' ? [explore({ ...fixed, chunks: 1, uploads: 2 }, w, 'before')]
    : [explore(fixed, w, 'before')]
  const first = es[0]
  if (kind !== 'fixed' && kind !== 'possible') map.steps.forEach((s) => { if (s.id === 'discard') delete s.offReason })
  if (kind === 'unbound') {
    const cannotBreak = t('The map has only one person, so nobody else can be mixed up with them.', 'Haritada tek kişi var, başka biriyle karışması mümkün değil.')
    map.rules.unshift({ id: 'own-files', text: t('A person never sees the files of someone else.', 'Kişi başkasının dosyalarını hiç görmez.'), harm: t('Private files are shown to a stranger.', 'Özel dosyalar yabancı birine görünür.'),
      source: [{ kind: 'doc', quote: t('Uploads are private.', 'Yüklemeler özeldir.') }], allowed: ['start'], forbidden: [], cannotBreak })
    first.rules.unshift({ id: 'own-files', outcome: 'untested', whenSeen: null, cannotBreak })
  }
  if (kind === 'partial') first.reason = t('The limit of 20,000 situations was reached.', '20.000 durum sınırına gelindi.')
  if (kind === 'broken') first.reason = t('A deliberately broken control rule was not caught, so nothing in this run can be trusted.', 'Bilerek bozuk yazılan denetim kuralı yakalanmadı. Bu yüzden bu denemenin hiçbir sonucuna güvenilmez.')
  if (kind === 'undecided') { first.verdict = 'UNDECIDED'; first.reason = t('The rule about kept files never had a chance to be tested.', 'Tutulan dosyalarla ilgili kural hiç sınanamadı.'); first.rules[3].outcome = 'untested'; first.rules[3].whenSeen = false }

  // These tables are answered by really exploring a one-upload variant of the same model.
  const small = { uploads: 1, chunks: size.chunks, restarts: size.restarts }
  const table = kind === 'broken' ? [] : (['conditional', 'discard'] as const).flatMap((g) => {
    const e = explore({ ...small, conditional: true, discard: true, [g]: false }, w, 'after')
    return RULE_IDS.map((rule, k) => ({ safeguard: g, rule, alarm: e.rules[k].outcome === 'broken' }))
  })
  const more = explore({ ...small, restarts: size.restarts + 3, conditional: kind !== 'possible', discard: kind !== 'possible' }, w, 'after')

  map.fields = fieldsOf(size, w)
  const named = (m: Move) => ({ step: m.step, actor: STEP_ACTOR[m.step], label: size.uploads > 1 ? `${w.steps[m.step]} (${w.upload(m.u + 1).toLowerCase()})` : w.steps[m.step] })
  const afterFix = (k: number): Finding['afterFix'] => {
    if (!before?.routes[k]) return undefined
    const again = replay(fixed, before.routes[k])
    return { path: path(k).slice(0, again.done.length), refused: again.refused && named(again.refused), instead: again.instead.map(named), breaks: [] }
  }
  const path = (k: number) => first.rules[k].path ?? []
  const fix = {
    summary: t('Finishing now only counts if the record is still active. The late side deletes its own file.', 'Bitirme artık yalnız kayıt hâlâ etkinse geçerli. Geç kalan taraf kendi dosyasını siler.'),
    diff, testedOnMapFirst: true,
    newlyAllowed: [t('The server can save a file and delete it again when a cancel came in between.', 'Araya iptal girerse sunucu kaydettiği dosyayı geri silebilir.')],
  }
  const findings: Finding[] = kind !== 'fixed' && kind !== 'possible' ? [] : [
    { id: 'cancelled-upload-returns', ruleId: 'cancel-wins', status: kind === 'fixed' ? 'confirmed' : 'possible', origin: 'map',
      harm: t('Someone cancels an upload, and it still shows up as complete.', 'Kişi yüklemeyi iptal ediyor ama yükleme yine de tamamlandı görünüyor.'),
      expected: t('Once cancelled, the upload stays cancelled and its file is gone.', 'İptal edilen yükleme iptal kalır, dosyası da silinir.'),
      actual: t('The server had already checked the record. It overwrites the cancel with “complete”.', 'Sunucu kayda önceden bakmıştı. İptalin üstüne “tamamlandı” yazıyor.'),
      path: path(0), afterFix: afterFix(0), summary: t('A person cancels an upload, but the server finishes it anyway.', 'Kişi yüklemeyi iptal ediyor, sunucu yine de tamamlıyor.'), refs: refIn("{ status: 'complete' }"), ...(kind === 'fixed' ? { proof, fix } : {}) },
    { id: 'complete-without-file', ruleId: 'complete-has-file', status: 'possible', origin: 'map',
      harm: t('An upload is listed as complete, but opening it finds no file.', 'Yükleme listede tamamlandı görünüyor ama açınca dosya yok.'),
      expected: t('Everything listed as complete can be opened.', 'Tamamlandı görünen her şey açılabilir.'),
      actual: t('The cleanup job deletes the file just before the server writes “complete”.', 'Temizlik görevi dosyayı, sunucu “tamamlandı” yazmadan hemen önce siliyor.'),
      path: path(2), afterFix: afterFix(2), summary: t('The cleanup job deletes the file, and the server then lists the upload as complete.', 'Temizlik görevi dosyayı siliyor, sunucu sonra yüklemeyi tamamlandı gösteriyor.'), refs: refIn('for (const row of await rows.where') },
  ]
  const spent = es.reduce((a, e) => a + e.elapsedMs, 0)
  const result: Result = {
    schema: 1, runId, map, mapHash: createHash('sha256').update(JSON.stringify(map)).digest('hex'),
    startedAt, finishedAt: new Date(Date.parse(startedAt) + spent).toISOString(),
    explorations: es.map(clean),
    binding: kind === 'fixed' ? { state: 'BOUND_RACE', checked: 1, total: 2 } : { state: 'UNBOUND', checked: 0, total: map.steps.length },
    safeguardTable: table,
    assumptionTable: kind === 'broken' ? [] : [{ assumption: 'one-restart', withoutIt: more.verdict, brokenRules: more.rules.filter((r) => r.outcome === 'broken').map((r) => r.id) }],
    findings,
    loosened: [], 
    pendingDecisions: kind === 'fixed' ? [t('Should a person be able to cancel an upload that is already complete? The code ignores it today.', 'Tamamlanmış bir yükleme iptal edilebilsin mi? Kod bugün bunu yok sayıyor.')] : [],
    notCovered: [
      t('What happens when storage is full.', 'Depo dolduğunda ne olduğu.'),
      t('Two cleanup jobs running at the same time.', 'İki temizlik görevinin aynı anda çalışması.'),
      t(`More than ${size.uploads} uploads at once.`, `Aynı anda ${size.uploads} yüklemeden fazlası.`),
      t('Speed, and how the page looks.', 'Hız ve sayfanın görünüşü.'),
    ],
  }
  const file = join(out, `${runId}.json`)
  writeFileSync(file, JSON.stringify(result))
  return { result, first, file }
}

const report = (r: Result) => console.log(r.runId.padEnd(26), r.explorations.map((e) => `${e.variant} ${e.verdict} ${e.states} states ${e.edges} edges depth ${e.depth} ${e.elapsedMs}ms sample ${e.sample.nodes.length}`).join(' | '))
const day = (d: number, h: string) => `2026-12-${d}T${h}:00.000Z`
report(build('upload-millions-7', 'en', { uploads: 4, chunks: 3, restarts: 2 }, 'fixed', day(30, '21:40')).result)
report(build('yukleme-6', 'tr', { uploads: 3, chunks: 2, restarts: 1 }, 'fixed', day(30, '20:05')).result)
report(build('upload-possible-5', 'en', { uploads: 3, chunks: 2, restarts: 1 }, 'possible', day(30, '18:30')).result)
report(build('upload-unbound-4', 'en', { uploads: 3, chunks: 2, restarts: 1 }, 'unbound', day(29, '15:12')).result)
report(build('yukleme-yarim-3', 'tr', { uploads: 4, chunks: 2, restarts: 1 }, 'partial', day(29, '11:02')).result)
report(build('upload-broken-2', 'en', { uploads: 3, chunks: 2, restarts: 1 }, 'broken', day(28, '09:20')).result)
report(build('upload-undecided-1', 'en', { uploads: 3, chunks: 2, restarts: 1 }, 'undecided', day(28, '08:10')).result)

// Live and interrupted runs: the recorded events of a real search. The dev server plays them back slower.
const e = explore({ uploads: 4, chunks: 2, restarts: 1, conditional: false, discard: false }, words.en, 'before')
const map = mapDoc('en', 'upload-live', { uploads: 4, chunks: 2, restarts: 1 }, refIn)
const events: RunEvent[] = [{ t: 'started', runId: 'upload-live-8', mapHash: 'dev', at: day(31, '09:00') }, { t: 'phase', name: 'explore' }]
let f = 0
for (const p of e.progress) {
  while (f < e.found.length && e.found[f].atStates <= p.states) { const { ruleId, length } = e.found[f++]; events.push({ t: 'found', ruleId, length }) }
  events.push({ t: 'progress', ...p })
}
for (const name of ['safeguards', 'assumptions', 'bind', 'prove', 'report'] as const) events.push({ t: 'phase', name })
events.push({ t: 'finished', mapHash: 'dev', at: day(31, '09:01') })
map.notCovered = ['What happens when storage is full.', 'More than 4 uploads at once.']
const done = build('upload-live-8', 'en', { uploads: 4, chunks: 2, restarts: 1 }, 'possible', day(31, '09:00'))
renameSync(done.file, join(out, 'live-done.json'))
writeFileSync(join(out, 'live.json'), JSON.stringify({ map, events }))
