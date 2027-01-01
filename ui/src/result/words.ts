/** Words of the result pages that the program does not send. Both languages have the same shape; TypeScript names what is missing. */
import type { Look } from '../order.tsx'
import type { LangCode } from './data.ts'

const en = {
  made: 'Result of', plain: (id: string) => `This result cannot be drawn here. As plain text it opens with: pathstorm open --plain ${id}`, strange: 'This page holds no result',
  /** What the author of a plan or a test said, and nobody checked. */
  assumed: 'Taken for granted', untried: 'Not tried, or not known', also: 'Also open', missing: 'Why nobody can say',
  play: { play: 'Play', pause: 'Pause', back: 'Back', next: 'Next', pieces: 'Steps', step: (n: number, of: number) => `Step ${n} of ${of}` },
  holds: {
    state: { lost: 'Lost its work', asks: 'Held, but somebody lost work' } as Partial<Record<Look, string>>,
    short: { held: 'held', broken: 'broke', lost: 'lost work', stuck: 'work undone', 'stuck-before': 'undone as before', asks: 'held, work lost', 'not-counted': 'does not count', 'not-tried': 'not tried', 'ruled-out': 'cannot happen' } as Record<Look, string>,
    lossAsk: 'Work of somebody else gets lost here. Is that right?', lossYou: 'That is for you to decide, not for whoever wrote the test.',
    lossLine: 'loses what it wrote when it comes right after', lossWhy: 'The reason given in the test',
    reported: 'The reported order', topBad: 'The reported order, and what broke', hidden: (n: number) => `${n} more went wrong. They are the open doors in the table.`,
    meet: 'Who comes right after which write', meetLead: (tried: number, of: number) => (tried === of ? `All ${of} encounters were tried on the new code.` : `${tried} of ${of} encounters were tried on the new code.`),
    writes: 'The writes, in their order', dies: 'The process dies', after: 'Right after', keys: 'Arrow keys go from door to door.', others: 'Other bad moments', siblings: 'Orders played for this encounter',
    heldWhy: (n: number) => `The old code broke in the reported order, the new code stood. ${n === 1 ? 'One other order was tried.' : `${n} other orders were tried.`}`,
    lostWhy: (n: number) => `In ${n} ${n === 1 ? 'order' : 'orders'} somebody lost what it wrote.`,
  },
  /** Both for `plan` and for `follow`. */
  steps: {
    dies: 'The process dies and starts again', dead: 'death', inside: 'the process dies in it',
    stop: { 'after-answer': 'the process dies in the middle of it: what it does outside is done, nothing is written yet', 'after-write': 'the process dies in the middle of it: everything is written, nothing has gone out yet' },
    nothing: 'Nothing changes', answer: (a: string) => `answer: ${a}`, sentences: 'The sentences of the plan', whole: 'Show the whole storm', silent: 'The plan is silent here', clash: 'Two sentences of the plan contradict each other here', parted: 'The real code left the plan here', broken: (s: string) => `Broken promise: ${s}`, names: 'What the names of the plan file are called here',
  },
  plan: {
    question: 'Does the plan hold?', word: { holds: 'Holds', breaks: 'Breaks', hole: 'Has a hole', disagree: 'Contradicts itself', 'never-ends': 'Never ends', unsure: 'Unknown' }, among: 'in every order that was tried',
    counts: { breaks: (n: number) => (n === 1 ? 'one promise breaks' : `${n} promises break`), hole: (n: number) => (n === 1 ? 'the plan is silent at one place' : `the plan is silent at ${n} places`), disagree: (n: number) => (n === 1 ? 'two sentences contradict each other' : `sentences contradict each other at ${n} places`), 'never-ends': () => 'some work never comes to an end' },
    situations: (n: number) => (n === 1 ? 'One situation was looked at.' : `${n} different situations were looked at.`),
    state: { broken: 'Broke', asks: 'The plan is silent', stuck: 'Never ends', held: 'Held', 'not-counted': 'Unclear', 'not-tried': 'Not tried' } as Partial<Record<Look, string>>, contradicts: 'Contradicts',
    ask: (step: string) => `At this moment: ${step}. What should happen?`, askDies: 'At this moment the process dies and starts again. What should happen?',
    askYou: 'The plan has no sentence for it. The answer is yours; it goes into the plan as a sentence.', places: (n: number) => `The same question comes up in ${n} situations. This is the shortest way to one of them.`,
    now: 'At this moment', atStart: 'At the very start, before anything happens', heads: ['What happens', 'What changes'],
    brokenEnd: (n: string) => `${n} is broken`, silentEnd: 'No sentence says what happens now', disagreeEnd: 'Here the two say different things', sameTwice: 'One sentence, written down in two ways', circle: 'The same steps come back for ever', circleEnd: (k: number) => `Back to step ${k}, and so on for ever`,
    near: 'Sentences that speak of this step at other moments', nearNone: 'No other sentence of the plan speaks of this step.',
    tried: 'What was tried for this sentence', triedLead: 'The data, read back in words. Whether it means the same as the sentence, only you can say.', notTried: 'Nothing in the data comes from this sentence, so nobody tried it.', unclear: 'What is not known about it', fine: 'Nothing against this sentence was found in the orders that were tried.', halfway: 'The search stopped at its limit, so nobody looked at the rest.',
    lead: 'Each door is one sentence of the plan. The plan itself was tried; nobody has looked at the code.', found: 'Found', kept: 'Held', open: 'Unclear', untried: 'Not tried', behind: 'What lies behind the things that were found was not fully tried.',
    finding: (i: number, n: number) => `Found ${i} of ${n}`, prev: 'The one before', next: 'The next one', loose: 'Wrong answers that people would notice and no promise forbids',
  },
  follow: {
    question: 'Does the code do what the plan says?', word: { same: 'The same', differs: 'They part', unknown: 'Unknown' }, among: 'in the moves that were played',
    played: (p: number, m: number) => (p === m ? `All ${m} moves of the plan were played on the real code.` : `${p} of ${m} moves of the plan were played on the real code.`),
    kills: (n: number) => (n === 0 ? 'No process was killed, so this says nothing about dying halfway.' : n === 1 ? 'The process was really killed once.' : `The process was really killed ${n} times.`),
    unproved: 'But nobody has seen yet that this exam finds a real mistake. Give it a wrong version of the code, and it shows.',
    state: { broken: 'They part', held: 'The same', 'not-tried': 'Not reached', 'not-counted': 'Parted once only' } as Partial<Record<Look, string>>,
    heads: ['What the plan says', 'What the code did'], agrees: 'the same', here: 'Here it does something else', answer: 'answer',
    title: (n: number, step: string) => (n === 1 ? `They part at the first step: ${step}` : `They part at step ${n}: ${step}`), place: (i: number, n: number) => `Way ${i} of ${n} on which they part`,
    decide: 'Which of the two is right is for you to say: repair the code, or change the plan first. If both are right, the driver looks at the wrong thing.',
    weak: 'Seen, but it does not count, because the driver gave the same value every time.', once: 'The code did something else here once, and not when it was played again. So it counts neither way.',
    moves: 'The moves that were played', lead: 'Each door is one sentence of the plan, with the moves that come from it.', deaths: 'The process dies between two steps', kinds: 'The moves of this sentence',
    count: (n: number) => (n === 1 ? '1 move' : `${n} moves`), some: (m: number, parted: number, left: number) => [m === 1 ? '1 move' : `${m} moves`, parted && `${parted} part`, left && `${left} not reached`].filter(Boolean).join(', '), allSame: 'all the same',
    old: 'This result does not say how many moves each sentence has.', partly: 'Partly reached', same: 'The same', left: 'Not reached', parted: 'They part', odd: 'Parted once only',
    exam: 'What this exam is worth', needs: 'Does it need the code?', finds: 'Can it find a mistake?', rest: 'Not tried',
    needsCode: { yes: (f: string) => `Yes. In a copy of the project it noticed when the content of ${f} was deleted.`, no: (f: string) => `No. With the content of ${f} deleted it said the same.`, unclear: () => 'It was tried, and nothing can be said.', 'not-tried': () => 'Nobody looked this time. That is done only for a result that would be SAME.' },
    findsOne: { yes: (w: string, p: string, c: string) => `Yes. In the code that is known to be wrong it found one: ${w}, the plan says ${p}, the code did ${c}.`, no: 'Not shown. In the code that is known to be wrong it found nothing.', line: (f: string, l: number) => `A small one. With line ${l} of ${f} taken out it noticed. No code that is known to be wrong was given.`, none: 'Not shown. No code that is known to be wrong was given.', lines: (n: number) => `Not shown. ${n} lines of the code were taken out one at a time, and it noticed none of them.` },
  },
}
export type Words = typeof en
const tr: Words = {
  made: 'Sonuç:', plain: (id) => `Bu sonuç burada çizilemiyor. Düz yazı olarak şöyle açılır: pathstorm open --plain ${id}`, strange: 'Bu sayfada bir sonuç yok',
  assumed: 'Doğru varsayılanlar', untried: 'Denenmeyen ya da bilinmeyen', also: 'Ayrıca açık kalan', missing: 'Neden bilinmiyor',
  play: { play: 'Oynat', pause: 'Durdur', back: 'Geri', next: 'İleri', pieces: 'Adımlar', step: (n, of) => `Adım ${n} / ${of}` },
  holds: {
    state: { lost: 'İşi kayboldu', asks: 'Tuttu, ama bir iş kayboldu' },
    short: { held: 'tuttu', broken: 'bozuldu', lost: 'işi kayboldu', stuck: 'iş ortada', 'stuck-before': 'eskisi gibi ortada', asks: 'tuttu, iş kayboldu', 'not-counted': 'sayılmaz', 'not-tried': 'denenmedi', 'ruled-out': 'olamaz dendi' },
    lossAsk: 'Burada başkasının yazdığı kayboluyor. Bu doğru mu?', lossYou: 'Kararı testi yazan değil, sen verirsin.',
    lossLine: 'şunun hemen ardından gelirse yazdığı kayboluyor', lossWhy: 'Testte yazan gerekçe',
    reported: 'Bildirilen sıra', topBad: 'Bildirilen sıra ve bozulanlar', hidden: (n) => `${n} bozuk sıra daha var. Tabloda açık duran kapılar onlar.`,
    meet: 'Kim, hangi yazmanın hemen ardından', meetLead: (tried, of) => (tried === of ? `${of} karşılaşmanın hepsi yeni kodda denendi.` : `${of} karşılaşmadan ${tried} tanesi yeni kodda denendi.`),
    writes: 'Yazmalar, oluş sırasıyla', dies: 'Süreç ölür', after: 'Şunun hemen ardından', keys: 'Ok tuşları kapıdan kapıya geçer.', others: 'Öteki kötü anlar', siblings: 'Bu karşılaşma için oynatılan sıralar',
    heldWhy: (n) => `Eski kod bildirilen sırada bozuldu, yeni kod dayandı. ${n === 1 ? 'Bir sıra daha denendi.' : `${n} sıra daha denendi.`}`,
    lostWhy: (n) => `${n} sırada araya giren, yazdığını kaybetti.`,
  },
  steps: {
    dies: 'Süreç ölür ve yeniden başlar', dead: 'ölüm', inside: 'süreç ortasında ölür',
    stop: { 'after-answer': 'süreç bunun ortasında ölür: dışarıdaki işi oldu, daha hiçbir şey yazılmadı', 'after-write': 'süreç bunun ortasında ölür: her şey yazıldı, dışarıya daha hiçbir şey gitmedi' },
    nothing: 'Hiçbir şey değişmez', answer: (a) => `cevap: ${a}`, sentences: 'Planın cümleleri', whole: 'Bütün fırtınayı göster', silent: 'Plan burada susuyor', clash: 'Planın iki cümlesi burada çelişiyor', parted: 'Gerçek kod burada plandan ayrılıyor', broken: (s) => `Bozulan söz: ${s}`, names: 'Plan dosyasındaki adların buradaki karşılığı',
  },
  plan: {
    question: 'Plan tutuyor mu?', word: { holds: 'Tutuyor', breaks: 'Bozuluyor', hole: 'Eksik', disagree: 'Çelişiyor', 'never-ends': 'Hiç bitmiyor', unsure: 'Bilmiyorum' }, among: 'denenen bütün sıralarda',
    counts: { breaks: (n) => `${n} söz bozuluyor`, hole: (n) => `${n} yerde plan susuyor`, disagree: (n) => `${n} yerde iki cümle çelişiyor`, 'never-ends': () => 'bir iş hiç bitmiyor' },
    situations: (n) => `${n} ayrı duruma bakıldı.`,
    state: { broken: 'Bozuldu', asks: 'Plan susuyor', stuck: 'Hiç bitmiyor', held: 'Tuttu', 'not-counted': 'Belirsiz', 'not-tried': 'Denenmedi' }, contradicts: 'Çelişiyor',
    ask: (step) => `Tam bu anda: ${step}. Ne olmalı?`, askDies: 'Tam bu anda süreç ölür ve yeniden başlar. Ne olmalı?',
    askYou: 'Planda bunun için bir cümle yok. Cevabı sen verirsin, plana bir cümle olarak yazılır.', places: (n) => `Aynı soru ${n} durumda çıkıyor. Bu, birine giden en kısa yol.`,
    now: 'Bu anda', atStart: 'Daha hiçbir şey olmadan, en başta', heads: ['Ne oluyor', 'Ne değişiyor'],
    brokenEnd: (n) => `${n} bozuldu`, silentEnd: 'Şimdi ne olacağını hiçbir cümle söylemiyor', disagreeEnd: 'Burada ikisi ayrı şey söylüyor', sameTwice: 'Tek cümle, iki ayrı biçimde yazılmış', circle: 'Aynı adımlar sonsuza dek yineleniyor', circleEnd: (k) => `${k}. adıma döner, hep böyle sürer`,
    near: 'Bu adımdan başka anlar için söz eden cümleler', nearNone: 'Planda bu adımdan söz eden başka bir cümle yok.',
    tried: 'Bu cümle için denenen', triedLead: 'Verinin sözle geri okunuşu. Cümleyle aynı şeyi söyleyip söylemediğini yalnız sen bilebilirsin.', notTried: 'Veride bu cümleden gelen hiçbir şey yok, yani kimse denemedi.', unclear: 'Hakkında bilinmeyen', fine: 'Denenen sıralarda bu cümleye aykırı bir şey bulunmadı.', halfway: 'Arama sınırında durdu, gerisine kimse bakmadı.',
    lead: 'Her kapı planın bir cümlesi. Denenen, planın kendisi; koda daha bakılmadı.', found: 'Bulunanlar', kept: 'Tuttu', open: 'Belirsiz', untried: 'Denenmedi', behind: 'Bulunanların ardında kalan anlar tam denenmedi.',
    finding: (i, n) => `Bulunan ${i} / ${n}`, prev: 'Önceki', next: 'Sonraki', loose: 'İnsanların fark edeceği, hiçbir sözün yasaklamadığı yanlış cevaplar',
  },
  follow: {
    question: 'Kod planın dediğini yapıyor mu?', word: { same: 'Aynı', differs: 'Ayrılıyor', unknown: 'Bilmiyorum' }, among: 'oynatılan hareketlerde',
    played: (p, m) => (p === m ? `Planın ${m} hareketinin hepsi gerçek kodda oynatıldı.` : `Planın ${m} hareketinden ${p} tanesi gerçek kodda oynatıldı.`),
    kills: (n) => (n === 0 ? 'Hiçbir süreç öldürülmedi; bu sonuç yarıda ölme hakkında bir şey söylemez.' : `Süreç ${n} kez gerçekten öldürüldü.`),
    unproved: 'Ama bu sınavın gerçek bir hatayı bulduğunu daha kimse görmedi. Kodun hatalı bir sürümünü de verirsen görülür.',
    state: { broken: 'Ayrıldı', held: 'Aynı', 'not-tried': 'Sıra gelmedi', 'not-counted': 'Yalnız bir kez ayrıldı' },
    heads: ['Planın dediği', 'Kodun yaptığı'], agrees: 'aynısı', here: 'Burada başka bir şey yapıyor', answer: 'cevap',
    title: (n, step) => `${n}. adımda ayrılıyor: ${step}`, place: (i, n) => `Ayrıldığı yol ${i} / ${n}`,
    decide: 'Hangisi doğru, sen karar verirsin: ya kodu düzelt ya da önce planı değiştir. İkisi de doğruysa sürücü yanlış yere bakıyordur.',
    weak: 'Görüldü ama sayılmadı, çünkü sürücü her seferinde aynı değeri verdi.', once: 'Kod burada bir kez başka bir şey yaptı, yeniden oynatılınca yapmadı. Bu yüzden iki yana da sayılmadı.',
    moves: 'Oynatılan hareketler', lead: 'Her kapı planın bir cümlesi; içinde o cümleden gelen hareketler var.', deaths: 'Süreç iki adım arasında ölür', kinds: 'Bu cümlenin hareketleri',
    count: (n) => `${n} hareket`, some: (m, parted, left) => [`${m} hareket`, parted && `${parted} tanesi ayrıldı`, left && `${left} tanesine sıra gelmedi`].filter(Boolean).join(', '), allSame: 'hepsi aynı',
    old: 'Hangi cümlenin kaç hareketi olduğu bu kayıtta yazmıyor.', partly: 'Bir kısmına sıra gelmedi', same: 'Aynı', left: 'Sıra gelmedi', parted: 'Ayrıldı', odd: 'Yalnız bir kez ayrıldı',
    exam: 'Bu sınav neye değer', needs: 'Koda bakıyor mu?', finds: 'Hata bulabiliyor mu?', rest: 'Denenmeyenler',
    needsCode: { yes: (f) => `Evet. Projenin kopyasında ${f} dosyasının içi silinince fark etti.`, no: (f) => `Hayır. ${f} dosyasının içi silinince de aynı şeyi söyledi.`, unclear: () => 'Denendi, bir şey söylenemiyor.', 'not-tried': () => 'Bu kez bakılmadı. Yalnız sonuç AYNI çıkacakken bakılır.' },
    findsOne: { yes: (w, p, c) => `Evet. Hatalı olduğu bilinen kodda buldu: ${w}; planın dediği ${p}, kodun yaptığı ${c}.`, no: 'Gösterilemedi. Hatalı olduğu bilinen kodda hiçbir şey bulmadı.', line: (f, l) => `Küçük bir hatayı buldu. ${f} dosyasının ${l}. satırı çıkarılınca fark etti. Hatalı olduğu bilinen bir kod verilmedi.`, none: 'Gösterilmedi. Hatalı olduğu bilinen bir kod verilmedi.', lines: (n) => `Gösterilemedi. Kodun ${n} satırı tek tek çıkarıldı, hiçbirini fark etmedi.` },
  },
}
export const WORDS: Record<LangCode, Words> = { en, tr }

export const when = (iso: string, lang: LangCode) => { const d = new Date(iso); return !iso || isNaN(+d) ? '' : new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(d) }
