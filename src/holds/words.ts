/** Sentences of `holds`, in English and Turkish. A reason is a key with its parts, so --json stays the same in both. */
import type { Lang } from '../cli/text.ts'

const en = {
  verdict: { held: 'HELD, in the orders that were tried', 'not-held': 'DID NOT HOLD', unknown: 'UNKNOWN' },
  rule: 'Must not happen', breaking: 'The order that broke it', neighbours: 'Neighbouring orders on the new code', none: 'none given',
  old: 'old code', new: 'new code', shortest: 'Shortest order that breaks the new code', seen: 'What the run wrote', again: 'Run it again', calmToo: 'without the disturbance',
  still: (ids: string) => `NOTE: the rule holds, but work is still left with nobody in: ${ids}. The old code did the same, so this is not counted against the fix.`,
  notCovered: (ids: string) => `Went wrong on the old code too, and the fix does not close it: ${ids}`, fresh: (ids: string) => `Held on the old code, and goes wrong since the fix: ${ids}`,
  because: 'Why', alsoOpen: 'Also open', gaps: 'Not tried', ruledOut: 'Ruled out by the author of the test; this tool did not check it', beforeToo: 'Was already so in the old code, so it is not counted against the fix', output: 'Last output',
  state: {
    holds: 'holds', broken: 'BROKEN', stuck: 'the rule holds, but the work is STUCK', empty: 'does not count, the disturbance did not happen', 'other-reason': 'failed for another reason', hung: 'gave no answer',
    'no-verdict': 'said nothing usable', unstable: 'UNSTABLE', 'always-broken': 'broken also without the disturbance, so this order is not the reason', 'no-control': 'broken, but the control run without the disturbance does not work', 'stuck-before': 'stuck, as in the old code', 'not-run': 'not run this time',
  },
  runs: (n: number) => `${n} runs alike`, onceOnly: 'not repeated', mixed: (parts: string) => `runs differ (${parts})`, brokenSeen: 'the rule was seen broken in a run that does not count',
  onOld: (s: string) => `the old code in this order: ${s}`,
  why: {
    nothingBegan: () => 'no "begin" line', neverAt: (p: string) => `nobody stood still at "${p}"`, neverEnded: (n: string) => `no "end" line for ${n}`, writerNeverBegan: (w: string) => `no "begin <name> ${w}" line`,
    noOverlap: () => 'the other one did not get anywhere while the first stood still (no end, at or waited line in between)', notKilled: () => 'nobody was killed', endedAnyway: () => 'the killed one had already ended',
    notADeath: (h: string) => `"${h}" is not a death: cleanup code still runs`, noRestart: () => 'nothing started again after the death and came to its end', notExpired: () => 'nothing expired', nobodyAfterExpiry: () => 'nobody else worked between the expiry and the end of the first one',
    neverArrived: () => 'the late answer was never delivered', notLate: () => 'nothing ended between the wait and the late answer', onceOnly: () => 'the same work did not begin twice', notExhausted: () => 'no "exhausted" line',
    tooFewTries: (n: string, of: string) => `${n} tries instead of ${of}`, nothingLeft: () => 'no old record was there before the start', notCalm: () => 'with PATHSTORM_CALM=1 the disturbance still happened',
    hung: () => 'no line was written before the time was up', hungAfter: (l: string) => `time was up; the last line was "${l}"`, badLine: (l: string) => `line not understood: "${l}"`, failedBeforeRule: (e: string) => `ended with ${e} before the rule was looked at`,
    manyRules: () => 'more than one "rule" line', noRule: () => 'no "rule" line', ruleTooEarly: () => 'the rule was looked at before everything had ended', brokenButGreen: () => 'the rule is broken but the test ended green', noWork: () => 'no "work" line: did the work get done?', holdsButRed: (e: string) => `the rule holds but the test ended with ${e}`,
  },
  reasons: {
    oldNotRed: (s: string) => `the old code was not shown to break: ${s}`, newNotGreen: (s: string) => `the breaking order gives no clear answer on the new code: ${s}`, important: (k: string) => `an important neighbour was not tried: ${k}`,
    few: (n: number, of: number) => `of ${of} further kinds that can happen here, ${n} were tried`, noNeighbour: () => 'no neighbouring order was tried', unclear: (id: string, s: string) => `"${id}" gave a sign of trouble that does not count: ${s}`,
    writers: (f: string) => `these lines seem to write the same data and are neither in "writers" nor in "notWriters": ${f}`, sample: () => 'this is the example that --init wrote, not your code; put your code in, then take "sample" out of the settings', only: () => 'only a part of the orders was run',
  },
  doubt: (at: string) => `LOOK AGAIN: ${at} seems to speak of it`,
  gap: { noReason: 'no order and no reason given', failed: (id: string, s: string) => `"${id}" was run but does not count: ${s}`, otherPoints: (w: string, p: string) => `${w} came in between only at some points, not at: ${p}` },
  kinds: { dies: 'dies and starts again', twice: 'the same work comes twice', 'second-writer': 'another path writes in between', expires: 'the lock or lease runs out', exhausted: 'the tries are used up', late: 'the answer comes late', leftover: 'a record the old version left' },
  sideBySide: (n: number, why: string) => `Up to ${n} orders ran side by side, because, as the settings say: ${why}`,
  show: (command: string) => `To show the result on a page: ${command}`,
  whichLanguage: (all: string) => `--init "<language>": one of ${all}. For another language, take the one closest to it as a pattern.`,
  initDone: (files: string, command: string) => `Written:\n  ${files}\n\nIt runs as it is, on a small example, and then says UNKNOWN because it is not your code:\n  ${command}\nNext: change the three places marked CHANGE in the test, put your own old and new code, places and orders into the settings, take out "sample", delete the sample folder.`,
  claim: 'This speaks only of the orders above, on this computer. The lines of evidence are written by the test, so read the test too. It does not say that the code is correct.',
  hint: 'Next: remove the reasons above and run it again. Until then do not say that the fix holds.',
  hintBroken: 'Next: repair the code for this order, keep the order in the test, and run all orders again.',
}
type Words = typeof en
const tr: Words = {
  verdict: { held: 'TUTTU, denenen sıralarda', 'not-held': 'TUTMADI', unknown: 'BİLMİYORUM' },
  rule: 'Ne olmamalı', breaking: 'Hatayı çıkaran sıra', neighbours: 'Yeni kodda komşu sıralar', none: 'verilmemiş',
  old: 'eski kod', new: 'yeni kod', shortest: 'Yeni kodu bozan en kısa sıra', seen: 'Koşunun yazdıkları', again: 'Yeniden koşmak için', calmToo: 'araya bir şey girmeden',
  still: (ids) => `DİKKAT: kural tutuyor ama şu sırada iş hâlâ ortada kalıyor: ${ids}. Eski kod da aynısını yapıyordu, bu yüzden düzeltmenin aleyhine sayılmadı.`,
  notCovered: (ids) => `Eski kodda da bozuktu, düzeltme bunu kapatmıyor: ${ids}`, fresh: (ids) => `Eski kodda sorunsuzdu, düzeltmeyle bozuldu: ${ids}`,
  because: 'Neden', alsoOpen: 'Ayrıca eksik kalan', gaps: 'Denenmedi', ruledOut: 'Testi yazan "olamaz" dedi; araç bunu denetlemedi', beforeToo: 'Eski kodda da böyleydi, düzeltmenin aleyhine sayılmadı', output: 'Son çıktı',
  state: {
    holds: 'tutuyor', broken: 'BOZULDU', stuck: 'kural tutuyor ama iş ORTADA KALDI', empty: 'sayılmaz, araya girmesi gereken şey olmadı', 'other-reason': 'başka bir nedenle hata verdi', hung: 'cevap vermedi',
    'no-verdict': 'işe yarar bir şey söylemedi', unstable: 'KARARSIZ', 'always-broken': 'araya bir şey girmeden de bozuk, yani neden bu sıra değil', 'no-control': 'bozuldu ama araya bir şey girmeyen denetim koşusu çalışmıyor', 'stuck-before': 'iş ortada kalıyor, eski kodda da öyle', 'not-run': 'bu kez koşulmadı',
  },
  runs: (n) => `${n} koşu da aynı`, onceOnly: 'yinelenmedi', mixed: (p) => `koşular farklı (${p})`, brokenSeen: 'sayılmayan bir koşuda kuralın bozulduğu görüldü',
  onOld: (s) => `aynı sırada eski kod: ${s}`,
  why: {
    nothingBegan: () => '"begin" satırı yok', neverAt: (p) => `kimse "${p}" noktasında durmadı`, neverEnded: (n) => `${n} için "end" satırı yok`, writerNeverBegan: (w) => `"begin <ad> ${w}" satırı yok`,
    noOverlap: () => 'ilki dururken öteki hiçbir yere varmadı (arada end, at ya da waited satırı yok)', notKilled: () => 'kimse öldürülmedi', endedAnyway: () => 'öldürülen zaten bitmişti',
    notADeath: (h) => `"${h}" ölüm sayılmaz: temizlik kodu yine çalışır`, noRestart: () => 'ölümden sonra yeniden başlayıp biten olmadı', notExpired: () => 'hiçbir süre dolmadı', nobodyAfterExpiry: () => 'süre dolduktan sonra, ilki bitmeden başka kimse çalışmadı',
    neverArrived: () => 'geç cevap hiç teslim edilmedi', notLate: () => 'bekleme ile geç cevap arasında hiçbir şey bitmedi', onceOnly: () => 'aynı iş iki kez başlamadı', notExhausted: () => '"exhausted" satırı yok',
    tooFewTries: (n, of) => `${of} yerine ${n} deneme yapıldı`, nothingLeft: () => 'başlamadan önce ortada eski kayıt yoktu', notCalm: () => 'PATHSTORM_CALM=1 iken de araya girme oldu',
    hung: () => 'süre dolana kadar hiç satır yazılmadı', hungAfter: (l) => `süre doldu; son satır "${l}"`, badLine: (l) => `anlaşılmayan satır: "${l}"`, failedBeforeRule: (e) => `kurala bakılmadan ${e} ile bitti`,
    manyRules: () => 'birden çok "rule" satırı var', noRule: () => '"rule" satırı yok', ruleTooEarly: () => 'kurala her şey bitmeden bakıldı', brokenButGreen: () => 'kural bozuldu ama test yeşil bitti', noWork: () => '"work" satırı yok: iş yapıldı mı?', holdsButRed: (e) => `kural tutuyor ama test ${e} ile bitti`,
  },
  reasons: {
    oldNotRed: (s) => `eski kodun bozulduğu gösterilemedi: ${s}`, newNotGreen: (s) => `hatayı çıkaran sıra yeni kodda net bir cevap vermiyor: ${s}`, important: (k) => `önemli bir komşu sıra denenmedi: ${k}`,
    few: (n, of) => `burada olabilecek öteki ${of} türden ${n} tanesi denendi, en az yarısı gerekir`, noNeighbour: () => 'hiçbir komşu sıra denenmedi', unclear: (id, s) => `"${id}" sayılmayan bir sorun işareti verdi: ${s}`,
    writers: (f) => `şu satırlar aynı veriye yazıyor gibi, ama ne "writers" ne "notWriters" içinde: ${f}`, sample: () => 'bu, --init komutunun yazdığı örnek, senin kodun değil; kendi kodunu koy, sonra ayardan "sample" satırını çıkar', only: () => 'sıraların yalnız bir kısmı koşuldu',
  },
  doubt: (at) => `YENİDEN BAK: ${at} bundan söz ediyor gibi`,
  gap: { noReason: 'ne sırası ne nedeni verilmiş', failed: (id, s) => `"${id}" koşuldu ama sayılmaz: ${s}`, otherPoints: (w, p) => `${w} araya yalnız bazı noktalarda girdi, şuralarda girmedi: ${p}` },
  kinds: { dies: 'ölüp yeniden başlama', twice: 'aynı işin iki kez gelmesi', 'second-writer': 'başka bir yolun araya girip yazması', expires: 'kilidin ya da kiranın süresinin dolması', exhausted: 'denemelerin tükenmesi', late: 'cevabın geç gelmesi', leftover: 'eski sürümün bıraktığı kayıt' },
  sideBySide: (n, why) => `En çok ${n} sıra yan yana koşuldu; ayara göre nedeni: ${why}`,
  show: (command) => `Sonucu sayfada göstermek için: ${command}`,
  whichLanguage: (all) => `--init "<dil>": şunlardan biri: ${all}. Başka bir dil için en yakın olanı örnek al.`,
  initDone: (files, command) => `Yazıldı:\n  ${files}\n\nOlduğu gibi, küçük bir örnek üstünde çalışır ve senin kodun olmadığı için BİLMİYORUM der:\n  ${command}\nSırada: testte CHANGE yazan üç yeri değiştir, ayara kendi eski ve yeni kodunu, yerlerini ve sıralarını yaz, "sample" satırını çıkar, sample klasörünü sil.`,
  claim: 'Bu sonuç yalnız yukarıdaki sıralar için ve bu bilgisayarda geçerlidir. Kanıt satırlarını testin kendisi yazar, bu yüzden testi de okuyun. Kodun doğru olduğunu söylemez.',
  hint: 'Sırada: yukarıdaki nedenleri gider ve yeniden koş. O zamana kadar düzeltme tuttu deme.',
  hintBroken: 'Sırada: kodu bu sıra için onar, sırayı testte bırak ve bütün sıraları yeniden koş.',
}
export const holdsWords: Record<Lang, Words> = { en, tr }
export type Why = [keyof Words['why'], ...string[]]
export const whyText = (w: Words, why: Why) => (w.why[why[0]] as (...a: string[]) => string)(...(why.slice(1) as string[]))
export type HoldsWords = Words
