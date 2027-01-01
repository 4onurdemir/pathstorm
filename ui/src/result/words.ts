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
}
export const WORDS: Record<LangCode, Words> = { en, tr }

export const when = (iso: string, lang: LangCode) => { const d = new Date(iso); return !iso || isNaN(+d) ? '' : new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(d) }
