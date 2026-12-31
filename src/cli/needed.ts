/** "Is a map needed?" The agent answers fixed questions with file:line, fixed rules decide. */
import type { Project } from './project.ts'
import type { Lang } from './text.ts'

export type NeededVerdict = 'MAP' | 'MAP_AND_SIBLING' | 'SIBLING' | 'NORMAL_TEST' | 'NOT_ENOUGH_INFO'
export const RISKS = ['calculation', 'permissions', 'settings', 'parsing', 'memory-race', 'speed'] as const
export type Risk = (typeof RISKS)[number]
const ANSWERS = ['yes', 'no', 'unsure'] as const
/** Why the order does not matter. `guarded` is offered on purpose: a lock does not settle the question. */
const ORDER_REASONS = ['read-only', 'never-overlaps', 'independent-data', 'same-result', 'guarded'] as const

export type Answer = { answer: (typeof ANSWERS)[number]; why: string; evidence: string[] }
export type Answers = {
  writers: { paths: { name: string; evidence: string[] }[]; why?: string; evidence?: string[] }
  order: Answer & { reason?: (typeof ORDER_REASONS)[number] }
  harm: Answer
  known: Answer
  guard: Answer
  otherRisk: Answer & { risk?: Risk }
  /** The agent went back to the code and it is still unclear. */
  readAgain?: boolean
}
export type Needed = { verdict: NeededVerdict; because: string[]; problems: string[]; siblings: { risk: Risk | 'known-order'; method: string; promise: string }[]; writers: string[] }

const T = {
  en: {
    questions: [
      ['writers', 'Which paths write the same data? List all: web, API, queue, scheduled job, admin, script.'],
      ['order', 'Does the result depend on the order of things: overlap, stopping halfway, a repeat, what an earlier step left behind? The same request sent twice is overlap too.'],
      ['harm', 'If it goes wrong, are money, stock, data or permissions harmed, or does work stay stuck for ever?'],
      ['known', 'Is the one failing order already known exactly, so that a test can play it?'],
      ['guard', 'Does this change remove or narrow a protection that exists now?'],
      ['otherRisk', 'Is there also a risk that has nothing to do with order, for which ordinary tests are too few?'],
    ],
    how: 'Answer with a JSON file and pass it with --answers <file>, or - to read it from standard input. Every answer needs a reason and at least one "file:line" from this project, a "no" as well.',
    noAnswer: (k: string) => `"${k}" is not answered`,
    badAnswer: (k: string) => `"${k}": answer must be yes, no or unsure`,
    noWhy: (k: string) => `"${k}": the reason is missing`,
    noEvidence: (k: string) => `"${k}": no file:line is given`,
    badRef: (k: string, r: string) => `"${k}": "${r}" is not file:line`,
    noReason: `"order": a "no" needs a reason, one of: ${ORDER_REASONS.join(', ')}`,
    contradiction: (n: number) => `"order" says that nothing overlaps, but "writers" lists ${n} paths that write the same data`,
    noRisk: `"otherRisk": say which one: ${RISKS.join(', ')}`,
    unsure: (k: string) => `"${k}" is still open; read the code again. If it stays open, send "readAgain": true`,
    orderHarm: 'the order matters and something is harmed',
    openHarm: 'after a second reading it is still open, and harm is possible',
    guarded: 'a lock or a transaction does not settle the question: whether it protects this is what the map tests',
    guardGoes: 'a protection is removed or narrowed, and something would be harmed',
    noHarm: 'the order matters but nothing is harmed',
    noOrder: 'the order does not matter',
    isKnown: 'the failing order is known already',
    risk: (r: string) => `there is another risk: ${r}`,
    notChecked: 'This tool did not check that.',
    limits: 'The tool checked that the lines exist. It cannot check that the answers are right.',
    verdicts: { MAP: 'MAP', MAP_AND_SIBLING: 'MAP + ANOTHER METHOD', SIBLING: 'ANOTHER METHOD', NORMAL_TEST: 'ORDINARY TESTS ARE ENOUGH', NOT_ENOUGH_INFO: 'NOT ENOUGH INFORMATION' },
    writers: 'Paths that write this data', because: 'Why', other: 'Other method',
    methods: {
      calculation: ['property-based testing', 'Throws many made-up inputs at a calculation and looks for one that breaks a stated property.'],
      permissions: ['a full table of role, resource and action', 'Asks every combination once, so no permission is forgotten.'],
      settings: ['pairwise testing', 'Covers every pair of settings with few runs.'],
      parsing: ['fuzzing', 'Feeds broken input to a parser until it crashes or answers wrongly.'],
      'memory-race': ['a race detector', 'Watches threads that touch the same memory without protection.'],
      speed: ['measurement', 'Runs the real thing under load and reads the clock.'],
      'known-order': ['a failing test for that order', 'Plays the known order on the real code and turns green with the fix.'],
    } as Record<string, [string, string]>,
  },
  tr: {
    questions: [
      ['writers', 'Aynı veriye yazan yollar hangileri? Hepsini yaz: web, API, kuyruk, zamanlanmış iş, yönetici, betik.'],
      ['order', 'Sonuç işlerin sırasına bağlı mı: çakışma, yarım kalma, tekrar, önceki adımın bıraktığı durum? Aynı isteğin iki kez gelmesi de çakışmadır.'],
      ['harm', 'Bozulursa para, stok, veri ya da yetki zarar görür mü, ya da iş sonsuza dek takılır mı?'],
      ['known', 'Hataya götüren tek sıra zaten tam olarak belli mi, yani bir test onu oynatabilir mi?'],
      ['guard', 'Bu değişiklik var olan bir önlemi kaldırıyor ya da daraltıyor mu?'],
      ['otherRisk', 'Sırayla ilgisi olmayan ve normal testin az kaldığı başka bir risk de var mı?'],
    ],
    how: 'Cevapları bir JSON dosyasına yaz, --answers <dosya> ile ver; - yazarsan standart girdiden okunur. Her cevap bir neden ve bu projeden en az bir "dosya:satır" ister, "hayır" da ister.',
    noAnswer: (k: string) => `"${k}" cevapsız`,
    badAnswer: (k: string) => `"${k}": cevap yes, no ya da unsure olmalı`,
    noWhy: (k: string) => `"${k}": neden yazılmamış`,
    noEvidence: (k: string) => `"${k}": dosya:satır verilmemiş`,
    badRef: (k: string, r: string) => `"${k}": "${r}" dosya:satır biçiminde değil`,
    noReason: `"order": "no" bir neden ister, şunlardan biri: ${ORDER_REASONS.join(', ')}`,
    contradiction: (n: number) => `"order" hiçbir şey çakışmaz diyor, ama "writers" aynı veriye yazan ${n} yol sayıyor`,
    noRisk: `"otherRisk": hangisi olduğunu yaz: ${RISKS.join(', ')}`,
    unsure: (k: string) => `"${k}" hâlâ belirsiz; kodu yeniden oku. Belirsiz kalırsa "readAgain": true gönder`,
    orderHarm: 'sıra önemli ve zarar var',
    openHarm: 'ikinci okumadan sonra da belirsiz ve zarar olabilir',
    guarded: 'kilit ya da transaction olması soruyu kapatmaz: gerçekten koruyup korumadığını harita dener',
    guardGoes: 'bir önlem kalkıyor ya da daralıyor ve bozulursa zarar var',
    noHarm: 'sıra önemli ama zarar yok',
    noOrder: 'sıra önemli değil',
    isKnown: 'hataya götüren sıra zaten belli',
    risk: (r: string) => `başka bir risk var: ${r}`,
    notChecked: 'Bunu bu araç denetlemedi.',
    limits: 'Araç satırların var olduğuna baktı. Cevapların doğru olduğunu denetleyemez.',
    verdicts: { MAP: 'HARİTA', MAP_AND_SIBLING: 'HARİTA + KARDEŞ YÖNTEM', SIBLING: 'KARDEŞ YÖNTEM', NORMAL_TEST: 'NORMAL TEST YETER', NOT_ENOUGH_INFO: 'BİLGİ YETMİYOR' },
    writers: 'Bu veriye yazan yollar', because: 'Neden', other: 'Kardeş yöntem',
    methods: {
      calculation: ['özellik testi', 'Bir hesaba çok sayıda uydurma girdi verir ve yazılı bir özelliği bozanı arar.'],
      permissions: ['rol, kaynak ve eylem tablosunun tamamı', 'Her birleşimi bir kez sorar, unutulan yetki kalmaz.'],
      settings: ['ikili birleşim testi', 'Ayarların her ikilisini az sayıda denemeyle kapsar.'],
      parsing: ['bozuk girdi testi', 'Ayrıştırıcıya, çökene ya da yanlış cevap verene kadar bozuk girdi verir.'],
      'memory-race': ['yarış dedektörü', 'Aynı belleğe önlemsiz dokunan iş parçacıklarını izler.'],
      speed: ['ölçüm', 'Gerçek sistemi yük altında çalıştırıp süreye bakar.'],
      'known-order': ['o sıra için kırmızı test', 'Bilinen sırayı gerçek kodda oynatır, onarımla yeşile döner.'],
    } as Record<string, [string, string]>,
  },
} satisfies Record<Lang, unknown>

export function questionsText(lang: Lang): string {
  const t = T[lang]
  return [...t.questions.map(([id, q], i) => `${i + 1}. [${id}] ${q}`), '', t.how, '', JSON.stringify(example, null, 2)].join('\n')
}
export const questions = (lang: Lang) => T[lang].questions.map(([id, text]) => ({ id: id!, text: text! }))

export const example = {
  writers: { paths: [{ name: '...', evidence: ['src/orders.php:41'] }] },
  order: { answer: 'yes | no | unsure', reason: `only for "no": ${ORDER_REASONS.join(' | ')}`, why: '...', evidence: ['src/orders.php:41'] },
  harm: { answer: '...', why: '...', evidence: ['...'] },
  known: { answer: '...', why: '...', evidence: ['...'] },
  guard: { answer: '...', why: '...', evidence: ['...'] },
  otherRisk: { answer: '...', risk: `only for "yes": ${RISKS.join(' | ')}`, why: '...', evidence: ['...'] },
  readAgain: false,
}

export function judgeNeeded(input: unknown, project: Project, lang: Lang): Needed {
  const t = T[lang], problems: string[] = [], a = (typeof input === 'object' && input !== null ? input : {}) as Partial<Answers>
  const checkRefs = (key: string, refs: unknown) => {
    const list = Array.isArray(refs) ? refs : []
    if (list.length === 0) problems.push(t.noEvidence(key))
    for (const ref of list) {
      const m = /^(.+):(\d+)$/.exec(String(ref))
      if (!m) { problems.push(t.badRef(key, String(ref))); continue }
      const wrong = project.refProblem(m[1]!, Number(m[2]))
      if (wrong) problems.push(`"${key}": ${wrong}`)
    }
  }
  const paths = Array.isArray(a.writers?.paths) ? a.writers.paths : []
  if (!a.writers) problems.push(t.noAnswer('writers'))
  else if (paths.length === 0) { if (!a.writers.why?.trim()) problems.push(t.noWhy('writers')); checkRefs('writers', a.writers.evidence) }
  else for (const p of paths) checkRefs(`writers: ${p?.name ?? '?'}`, p?.evidence)
  for (const key of ['order', 'harm', 'known', 'guard', 'otherRisk'] as const) {
    const one = a[key]
    if (!one) { problems.push(t.noAnswer(key)); continue }
    if (!ANSWERS.includes(one.answer)) { problems.push(t.badAnswer(key)); continue }
    if (typeof one.why !== 'string' || one.why.trim() === '') problems.push(t.noWhy(key))
    checkRefs(key, one.evidence)
  }
  if (a.order?.answer === 'no') {
    if (!ORDER_REASONS.includes(a.order.reason!)) problems.push(t.noReason)
    else if (a.order.reason === 'never-overlaps' && paths.length > 1) problems.push(t.contradiction(paths.length))
  }
  if (a.otherRisk?.answer === 'yes' && !RISKS.includes(a.otherRisk.risk!)) problems.push(t.noRisk)

  const writers = paths.map((p) => `${p?.name} (${(Array.isArray(p?.evidence) ? p.evidence : []).join(', ')})`)
  if (problems.length > 0) return { verdict: 'NOT_ENOUGH_INFO', because: [], problems, siblings: [], writers }

  const { order, harm, known, guard, otherRisk } = a as Answers, because: string[] = []
  const settled = order.answer !== 'unsure' && order.reason !== 'guarded'
  const risk = otherRisk.answer === 'yes' ? otherRisk.risk! : null
  const end = (verdict: NeededVerdict, more: 'known-order'[] = []): Needed => {
    if (risk) because.push(t.risk(risk))
    return { verdict, because, problems, writers, siblings: [...more, ...(risk ? [risk] : [])].map((r) => ({ risk: r, method: t.methods[r]![0], promise: t.methods[r]![1] })) }
  }
  const map = () => end(risk ? 'MAP_AND_SIBLING' : 'MAP')

  // A harmless failure needs no map, whatever the order does.
  if (harm.answer === 'no') { because.push(order.answer === 'no' && settled ? t.noOrder : t.noHarm); return end(risk ? 'SIBLING' : 'NORMAL_TEST') }
  if (order.answer === 'no' && order.reason === 'guarded') { because.push(t.guarded); if (harm.answer === 'yes') return map() }
  // An unknown failing order is what a map is for, and a protection only matters where the order seems settled.
  const asked = ['order', 'harm', 'otherRisk', ...(order.answer === 'yes' ? [] : ['guard' as const])] as const
  const open = asked.filter((k) => a[k]!.answer === 'unsure')
  if (open.length > 0 && !a.readAgain) return { verdict: 'NOT_ENOUGH_INFO', because, problems: open.map(t.unsure), siblings: [], writers }
  if (order.answer === 'no' && settled) {
    if (guard.answer !== 'no') { because.push(guard.answer === 'yes' ? t.guardGoes : t.openHarm); return map() }
    because.push(t.noOrder)
    return end(risk ? 'SIBLING' : 'NORMAL_TEST')
  }
  if (known.answer === 'yes' && order.answer === 'yes' && guard.answer === 'no') { because.push(t.isKnown); return end('SIBLING', ['known-order']) }
  because.push(order.answer === 'yes' && harm.answer === 'yes' ? t.orderHarm : t.openHarm)
  return map()
}

export function neededText(n: Needed, lang: Lang): string {
  const t = T[lang], out: string[] = [t.verdicts[n.verdict]]
  if (n.because.length) out.push(`${t.because}: ${n.because.join('; ')}.`)
  out.push(...n.problems.map((p) => `- ${p}`))
  for (const s of n.siblings) out.push(`${t.other}: ${s.method}. ${s.promise} ${t.notChecked}`)
  if (n.writers.length) out.push(`${t.writers}: ${n.writers.join('; ')}`)
  out.push(t.limits)
  return out.join('\n')
}
