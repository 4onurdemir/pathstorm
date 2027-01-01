/** Words of the page "did the fix hold?". Both languages have the same shape; TypeScript names what is missing. */
import type { DoorState } from '../../../src/holds/doors.ts'
import type { OrderKind } from '../../../src/holds/kinds.ts'
import type { SideKind } from '../../../src/holds/run.ts'

const en = {
  verdict: { held: 'Held', 'not-held': 'Did not hold', unknown: 'Unknown' }, among: 'in the orders that were tried', question: 'Did the fix hold?',
  never: 'Must not happen', shortHeld: 'Held in the orders that were tried',
  heldWhy: (n: number) => `The old code broke in the reported order, the new code stood. ${n === 1 ? 'One neighbouring order was tried and held.' : `${n} neighbouring orders were tried.`}`,
  closed: 'The reported order is closed.',
  badWhy: (before: number, fix: number, other: number) => [before && `${before} went wrong in the old code too, and the fix does not close ${before === 1 ? 'it' : 'them'}.`, fix && `${fix} held in the old code and ${fix === 1 ? 'goes' : 'go'} wrong since the fix.`, other && `${other} more ${other === 1 ? 'goes' : 'go'} wrong.`].filter(Boolean).join(' '),
  missing: 'Why nobody can say', also: 'Also open', stuckBefore: 'In one tried order the work still stays undone, as it did in the old code. That is not counted against the fix.',
  reasons: {
    oldNotRed: 'The old code was not shown to break in the reported order.', newNotGreen: 'The new code gives no clear answer in the reported order.', important: (x: string) => `Not tried: ${x}`,
    few: (n: number, of: number) => `Of ${of} further things that can happen here, ${n} were tried.`, noNeighbour: 'No neighbouring order was tried.', unclear: (x: string) => `A sign of trouble that does not count: ${x}`,
    writers: (f: string) => `These lines seem to write the same data, and nobody spoke of them: ${f}`, only: 'Only a part of the orders was run this time.', sample: 'This is the example that --init wrote, not your code.',
  },
  doors: 'Doors', doorsLead: 'Each door is one order of events. The guard tried them on the real code.', tried: 'Tried', untried: 'Not tried', out: 'Said to be impossible', outNote: 'Said by whoever wrote the test. The tool did not check it.', allTried: 'Nothing on the list was left out.',
  state: { held: 'Held', broken: 'Broke', stuck: 'Work stays undone', 'stuck-before': 'Stays undone, as before', 'not-counted': 'Does not count', 'not-tried': 'Not tried', 'ruled-out': 'Cannot happen, it is said' } as Record<DoorState, string>,
  since: { before: 'in the old code too', fix: 'since the fix', unknown: '' }, reported: 'The reported order',
  kind: { dies: 'Dies halfway and starts again', twice: 'The same work comes twice', 'second-writer': 'Another path writes in between', expires: 'The lock runs out', exhausted: 'The tries are used up', late: 'The answer comes late', leftover: 'A record of the old version' } as Record<OrderKind, string>,
  diesAt: (x: string) => `Dies right after: ${x}`, between: (x: string) => `Comes in between: ${x}`, points: (x: string, p: string) => `${x}. Not tried right after: ${p}`,
  old: 'Old code', new: 'New code', files: 'the files as they are now', onlyNew: 'The old code is played only when the new code goes wrong.', nothing: 'nothing here',
  play: 'Play', pause: 'Pause', back: 'Back', next: 'Next', step: (n: number, of: number) => `Step ${n} of ${of}`, pieces: 'Steps', inWords: 'The order in words',
  event: {
    begin: (w: string) => `starts: ${w}`, at: (w: string) => `stands still. Done so far: ${w}`, waited: 'waits for the other one', killed: 'dies', expired: 'loses its lock and still works', arrived: 'gets the late answer', exhausted: 'has used up its tries',
    end: (w: string) => `is through: ${w}`, left: (w: string) => `Left by the old version: ${w}`, holds: 'The rule holds', broken: 'The rule is broken', finished: 'The work is done', refused: 'The work was refused', 'handed-over': 'Somebody has to take over', stuck: 'The work stays undone',
  },
  theirs: { kept: 'The one in between: its work is still there', refused: 'The one in between was refused', lost: 'The one in between lost its work' } as Record<string, string>,
  repeats: (n: number) => n === 1 ? 'Run once. It does not count, so it was not repeated.' : `${n} runs, the same each time.`, differ: 'The runs differ.', calmOk: 'Without the disturbance everything was fine, so this order is the reason.', calmBad: 'Without the disturbance it does not work either, so this order is not shown to be the reason.',
  again: 'Play this order again', copy: 'Copy', copied: 'Copied', output: 'Last output', why: 'Why', doubt: (x: string) => `Look again: ${x} seems to speak of it.`,
  noReason: 'No order and no reason was given.', claim: 'This speaks only of the tried orders, on this computer. The steps are reported by the test itself. It does not say that the code is correct.', partly: { 'not-counted': 'What should have come in between did not happen, or the run gave no usable answer.' },
  side: { holds: 'Stood', broken: 'Broke', lost: 'Work lost', stuck: 'Work undone', 'stuck-before': 'Work undone', empty: 'Does not count', 'other-reason': 'Failed for another reason', hung: 'No answer', 'no-verdict': 'No usable answer', unstable: 'Unstable', 'always-broken': 'Broken in any order', 'no-control': 'Control run fails', 'not-run': 'Not run' } as Record<SideKind | 'lost', string>,
}
export type HoldsMessages = typeof en
const tr: HoldsMessages = {
  verdict: { held: 'Tuttu', 'not-held': 'Tutmadı', unknown: 'Bilmiyorum' }, among: 'denenen sıralarda', question: 'Düzeltme tuttu mu?',
  never: 'Ne olmamalı', shortHeld: 'Denenen sıralarda tuttu',
  heldWhy: (n) => `Eski kod bildirilen sırada bozuldu, yeni kod dayandı. ${n === 1 ? 'Bir komşu sıra denendi, tuttu.' : `${n} komşu sıra denendi.`}`,
  closed: 'Bildirilen sıra kapandı.',
  badWhy: (before, fix, other) => [before && `${before} sıra eski kodda da bozuktu, düzeltme bunu kapatmıyor.`, fix && `${fix} sıra eski kodda sorunsuzdu, düzeltmeyle bozuldu.`, other && `${other} sıra daha bozuluyor.`].filter(Boolean).join(' '),
  missing: 'Neden bilinmiyor', also: 'Ayrıca eksik kalan', stuckBefore: 'Denenen bir sırada iş hâlâ ortada kalıyor; eski kodda da öyleydi. Düzeltmenin aleyhine sayılmadı.',
  reasons: {
    oldNotRed: 'Eski kodun bildirilen sırada bozulduğu gösterilemedi.', newNotGreen: 'Yeni kod bildirilen sırada net bir cevap vermiyor.', important: (x) => `Denenmedi: ${x}`,
    few: (n, of) => `Burada olabilecek öteki ${of} şeyden ${n} tanesi denendi.`, noNeighbour: 'Hiçbir komşu sıra denenmedi.', unclear: (x) => `Sayılmayan bir sorun işareti: ${x}`,
    writers: (f) => `Şu satırlar aynı veriye yazıyor gibi, kimse onlardan söz etmedi: ${f}`, only: 'Bu kez sıraların yalnız bir kısmı koşuldu.', sample: 'Bu, --init komutunun yazdığı örnek; senin kodun değil.',
  },
  doors: 'Kapılar', doorsLead: 'Her kapı bir olay sırası. Bekçi bunları gerçek kodda denedi.', tried: 'Denendi', untried: 'Denenmedi', out: 'Olamaz denen', outNote: 'Bunu testi yazan söyledi; araç doğrulamadı.', allTried: 'Listedekilerden atlanan yok.',
  state: { held: 'Tuttu', broken: 'Bozuldu', stuck: 'İş ortada kaldı', 'stuck-before': 'İş eskisi gibi ortada', 'not-counted': 'Sayılmaz', 'not-tried': 'Denenmedi', 'ruled-out': 'Olamaz dendi' },
  since: { before: 'eskiden beri', fix: 'düzeltmeyle geldi', unknown: '' }, reported: 'Bildirilen sıra',
  kind: { dies: 'Yarıda ölüp yeniden başlama', twice: 'Aynı iş iki kez gelir', 'second-writer': 'Araya başka bir yol girer', expires: 'Kilidin süresi dolar', exhausted: 'Denemeler tükenir', late: 'Cevap geç gelir', leftover: 'Eski sürümden kalan kayıt' },
  diesAt: (x) => `Hemen ardından ölür: ${x}`, between: (x) => `Araya girer: ${x}`, points: (x, p) => `${x}. Şunun hemen ardında denenmedi: ${p}`,
  old: 'Eski kod', new: 'Yeni kod', files: 'dosyaların şimdiki hali', onlyNew: 'Eski kod yalnız yeni kod bozulursa oynatılır.', nothing: 'burada bir şey olmadı',
  play: 'Oynat', pause: 'Durdur', back: 'Geri', next: 'İleri', step: (n, of) => `Adım ${n} / ${of}`, pieces: 'Adımlar', inWords: 'Sıranın anlatımı',
  event: {
    begin: (w) => `başlar: ${w}`, at: (w) => `durur. Şu ana kadar: ${w}`, waited: 'ötekini bekler', killed: 'ölür', expired: 'kilidini kaybeder, çalışmaya devam eder', arrived: 'geç cevabı alır', exhausted: 'denemelerini tüketir',
    end: (w) => `biter: ${w}`, left: (w) => `Eski sürümden kalan: ${w}`, holds: 'Kural tutuyor', broken: 'Kural bozuldu', finished: 'İş yapıldı', refused: 'İş geri çevrildi', 'handed-over': 'İşi başkası devralacak', stuck: 'İş ortada kaldı',
  },
  theirs: { kept: 'Araya girenin yazdığı yerinde', refused: 'Araya giren geri çevrildi', lost: 'Araya girenin yazdığı kayboldu' },
  repeats: (n) => n === 1 ? 'Bir kez koşuldu. Sayılmadığı için yinelenmedi.' : `${n} koşu, hepsinde aynı.`, differ: 'Koşular birbirini tutmuyor.', calmOk: 'Araya bir şey girmeyince her şey yolunda, yani neden bu sıra.', calmBad: 'Araya bir şey girmeyince de çalışmıyor, yani nedenin bu sıra olduğu gösterilemedi.',
  again: 'Bu sırayı yeniden koş', copy: 'Kopyala', copied: 'Kopyalandı', output: 'Son çıktı', why: 'Neden', doubt: (x) => `Yeniden bak: ${x} bundan söz ediyor gibi.`,
  noReason: 'Ne sırası ne nedeni verildi.', claim: 'Bu sonuç yalnız denenen sıralar için ve bu bilgisayarda geçerli. Adımları testin kendisi bildirir. Kodun doğru olduğunu söylemez.', partly: { 'not-counted': 'Araya girmesi gereken şey olmadı ya da koşu işe yarar bir cevap vermedi.' },
  side: { holds: 'Dayandı', broken: 'Bozuldu', lost: 'İşi kayboldu', stuck: 'İş ortada', 'stuck-before': 'İş ortada', empty: 'Sayılmaz', 'other-reason': 'Başka nedenle hata', hung: 'Cevap yok', 'no-verdict': 'İşe yarar cevap yok', unstable: 'Kararsız', 'always-broken': 'Her sırada bozuk', 'no-control': 'Denetim koşusu bozuk', 'not-run': 'Koşulmadı' },
}
export const heldWords: Record<string, HoldsMessages> = { en, tr }
