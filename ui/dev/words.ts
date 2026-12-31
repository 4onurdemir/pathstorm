import type { MapDoc } from '../src/types.ts'
import type { Words } from './explore.ts'

type L = 'en' | 'tr'
export const words: Record<L, Words> = {
  en: {
    steps: {
      start: 'Starts an upload', chunk: 'Receives a piece', check: 'Checks: is it still active?', stop: 'Sees the cancel and stops',
      save: 'Saves the file', complete: 'Marks the upload complete', discard: 'Sees the cancel and deletes its own file',
      cancel: 'Cancels the upload', cleanup: 'Deletes files of cancelled uploads', restart: 'Restarts and picks the work up again',
    },
    vars: { row: 'record', server: 'server', chunks: 'pieces received', file: 'file', restarts: 'restarts so far' },
    row: ['none', 'active', 'cancelled', 'complete'], server: ['idle', 'receiving', 'has checked', 'has saved', 'finished'],
    file: ['not stored', 'stored'], upload: (n) => `Upload ${n}`,
  },
  tr: {
    steps: {
      start: 'Yükleme başlatır', chunk: 'Bir parça alır', check: 'Bakar: hâlâ etkin mi?', stop: 'İptali görür ve durur',
      save: 'Dosyayı kaydeder', complete: 'Yüklemeyi tamamlandı yapar', discard: 'İptali görür, kendi dosyasını siler',
      cancel: 'Yüklemeyi iptal eder', cleanup: 'İptal edilenlerin dosyalarını siler', restart: 'Yeniden başlar, işi baştan ele alır',
    },
    vars: { row: 'kayıt', server: 'sunucu', chunks: 'alınan parça', file: 'dosya', restarts: 'yeniden başlama' },
    row: ['yok', 'etkin', 'iptal', 'tamamlandı'], server: ['boşta', 'alıyor', 'kontrol etti', 'kaydetti', 'bitirdi'],
    file: ['yok', 'duruyor'], upload: (n) => `Yükleme ${n}`,
  },
}

type RefOf = (needle: string) => MapDoc['steps'][number]['refs']
export function mapDoc(l: L, id: string, size: { uploads: number; chunks: number; restarts: number }, ref: RefOf): MapDoc {
  const tr = l === 'tr'
  const t = (en: string, trText: string) => (tr ? trText : en)
  const w = words[l].steps
  const step = (sid: string, actor: string, needle: string, kind: 'normal' | 'fault' = 'normal') =>
    ({ id: sid, label: w[sid], actor, kind, refs: needle ? ref(needle) : [] })
  return {
    schema: 1, id, language: l,
    title: t('Upload, cancel and clean up', 'Yükleme, iptal ve temizlik'),
    goal: t('A person can cancel an upload at any moment without leaving anything behind.', 'Kişi yüklemeyi istediği anda, arkada bir şey kalmadan iptal edebilmeli.'),
    actors: [
      { id: 'user', label: t('User', 'Kullanıcı'), kind: 'person' },
      { id: 'server', label: t('Upload server', 'Yükleme sunucusu'), kind: 'service' },
      { id: 'job', label: t('Cleanup job', 'Temizlik görevi'), kind: 'job' },
    ],
    steps: [
      step('start', 'user', ''), step('cancel', 'user', 'export async function cancelUpload'),
      step('chunk', 'server', ''), step('check', 'server', 'await rows.get(id)'), step('stop', 'server', "return 'stopped'"),
      step('save', 'server', 'files.put'), step('complete', 'server', "{ status: 'complete' }"),
      { ...step('discard', 'server', ''), offReason: t('This step only exists after the fix.', 'Bu adım yalnız düzeltmeden sonra var.') },
      step('cleanup', 'job', 'export async function cleanUp'), step('restart', 'server', '', 'fault'),
    ],
    rules: [
      { id: 'cancel-wins', harm: t('A person cancels, and the file is kept anyway.', 'Kişi iptal ediyor ama dosyası yine de saklanıyor.'), text: t('A cancelled upload never comes back as complete.', 'İptal edilen yükleme sonradan tamamlandı görünmez.'),
        source: [{ kind: 'user', quote: t('If they cancel, it is cancelled. Full stop.', 'İptal ettiyse iptaldir, nokta.') }],
        allowed: ['start', 'chunk', 'cancel', 'stop'], forbidden: ['start', 'chunk', 'check', 'cancel', 'save', 'complete'],
        when: t('an upload is cancelled', 'bir yükleme iptal edildiğinde') },
      { id: 'no-leftover', harm: t('Files nobody wanted stay in storage for ever.', 'Kimsenin istemediği dosyalar depoda sonsuza dek kalıyor.'), text: t('After cleanup, no file of a cancelled upload is left in storage.', 'Temizlikten sonra iptal edilen yüklemenin dosyası depoda kalmaz.'),
        source: [{ kind: 'doc', quote: t('Cancelled uploads are removed by the hourly job.', 'İptal edilen yüklemeleri saatlik görev siler.'), ref: { file: 'docs/storage.md', line: 18 } }],
        allowed: ['start', 'cancel', 'cleanup'], forbidden: ['start', 'chunk', 'check', 'cancel', 'cleanup', 'save', 'complete'],
        when: t('an upload is cancelled', 'bir yükleme iptal edildiğinde') },
      { id: 'complete-has-file', harm: t('A person opens a finished upload and gets nothing.', 'Kişi bitmiş yüklemeyi açıyor, karşısına bir şey çıkmıyor.'), text: t('An upload shown as complete always has its file.', 'Tamamlandı görünen her yüklemenin dosyası vardır.'),
        source: [{ kind: 'code', quote: 'return 201 // file is ready to download', ref: { file: 'api/uploads.ts', line: 57 } }],
        allowed: ['start', 'chunk', 'check', 'save', 'complete'], forbidden: ['start', 'chunk', 'check', 'save', 'cancel', 'cleanup', 'complete'],
        when: t('an upload completes', 'bir yükleme tamamlandığında') },
      { id: 'not-cancelled-kept', harm: t('A person loses a file they kept.', 'Kişi sakladığı dosyayı kaybediyor.'), text: t('Cleanup never deletes the file of an upload nobody cancelled.', 'Temizlik, kimsenin iptal etmediği yüklemenin dosyasını silmez.'),
        source: [{ kind: 'user', quote: t('Never touch files people kept.', 'İnsanların tuttuğu dosyalara dokunma.') }],
        allowed: ['start', 'chunk', 'check', 'save', 'complete'], forbidden: ['start', 'chunk', 'check', 'save', 'cleanup'],
        when: t('an upload completes', 'bir yükleme tamamlandığında') },
    ],
    safeguards: [
      { id: 'conditional', label: t('Completing only when the record is still active', 'Yalnız kayıt hâlâ etkinken tamamlamak'), refs: ref('updateWhere(id, { status: \'active\' }, { status: \'complete\' })') },
      { id: 'discard', label: t('The server deletes its own file when it loses', 'Geç kalan sunucunun kendi dosyasını silmesi'), refs: ref('if (!won)') },
    ],
    assumptions: [
      { id: 'one-restart', text: t(`The server restarts at most ${size.restarts} time(s) during these uploads.`, `Sunucu bu yüklemeler sırasında en çok ${size.restarts} kez yeniden başlar.`) },
      { id: 'atomic-row', text: t('Changing one database record happens all at once.', 'Tek bir veritabanı kaydı tek seferde değişir.') },
    ],
    bounds: [
      { id: 'uploads', label: t('Uploads at the same time', 'Aynı andaki yükleme'), value: size.uploads, why: t('Enough for uploads to get in each other’s way.', 'Yüklemelerin birbirine karışması için yeterli.') },
      { id: 'chunks', label: t('Pieces per upload', 'Yükleme başına parça'), value: size.chunks, why: t('Leaves room for a cancel in the middle.', 'Ortada iptale yer bırakır.') },
      { id: 'restarts', label: t('Server restarts', 'Sunucunun yeniden başlaması'), value: size.restarts, why: t('One interrupted attempt has to be survived.', 'Yarıda kalan bir denemeye dayanmalı.') },
    ],
    willTry: [t('Cancelling at every possible moment', 'Olabilecek her anda iptal etmek'), t('The server restarting halfway', 'Sunucunun yarıda yeniden başlaması')],
    notCovered: [],
  }
}
