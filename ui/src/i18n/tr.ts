import type { Messages } from './en.ts'
const n = (v: number) => v.toLocaleString('tr-TR')

const tr: Messages = {
  code: 'tr', n, written: (language) => `Bu denemenin metinleri şu dilde: ${language}.`, yes: 'evet', no: 'hayır',
  nav: { overview: 'Özet', bugs: 'Hatalar', rules: 'Kurallar', changes: 'Kod değişiklikleri', unchecked: 'Denetlenmeyenler', map: 'Harita', runs: 'Tüm denemeler', search: 'Ara', main: 'Deneme bölümleri' },
  opening: {
    replay: (t) => `Bitmiş bir denemenin tekrarı. Gerçeği ${t} sürdü.`,
    reached: 'farklı duruma ulaşıldı', skip: 'Geç', skipHint: 'Herhangi bir tuş ya da tıklama geçer',
    shortest: (k) => `Buraya götüren en kısa olay sırası: ${n(k)} adım`,
    again: 'Düzeltilmiş harita yeniden deneniyor', againPlanned: 'Planlanan düzeltmeyle harita', tried: (v) => `${v} adım denendi`,
  },
  hands: {
    group: 'Fırtınada gezin', nearer: 'Yaklaş', farther: 'Uzaklaş', reset: 'İlk görünüşe dön', bigger: 'Pencereyi kapla', smaller: 'Metnin yanına dön',
    mouse: 'Çevirmek için sürükle. Yaklaşmak için tekerleği kullan. Kaydırmak için sağ tuşla sürükle.', touch: 'Çevirmek için yana kaydır. Yaklaşmak ve taşımak için iki parmağını kullan.',
    keys: 'W, A, S, D çevirir, artı ve eksi yaklaştırır, Shift ile W, A, S, D kaydırır, R ilk görünüşe döner',
  },
  situation: { title: 'Bir durum', close: 'Kapat', fine: 'Burada bozulan kural yok.', how: 'Buraya nasıl gelinir', more: 'Tamamı için tıkla' },
  plate: {
    shape: 'Dışa doğru: daha çok adım atıldı. Daha yüksek ve parlak: daha çok farklı durum var.', shapeFlat: 'Dışa doğru: daha çok adım atıldı. Daha parlak: daha çok farklı durum var.',
    before: 'Düzeltmeden önce', after: 'Düzeltmeden sonra', planned: 'Planlanan düzeltmeyle', both: 'Yan yana', only: 'Deneme', show: 'Hangi deneme gösterilsin',
    situations: (v) => `${n(v)} durum`, broke: (v) => (v ? `${n(v)} tanesi kuralı bozuyor` : 'hiçbiri kuralı bozmuyor'), stopped: 'kesik çizginin ötesi bilinmiyor', brokenNote: 'kullanılamaz',
    replay: 'Yeniden oynat', few: 'Az durum', many: 'çok', exact: 'Kesin sayılar', exactHelp: 'Her halka 360 eşit dilime bölünür. Sayılar bir dilime kaç durum düştüğünü söyler.', hot: 'Kuralı bozuyor', rings: 'Her beş adımda bir ince halka var.',
    honest: (shown, total) => `Renkler her halkadaki kesin sayıdan gelir. Nokta ve çizgiler, ${total} durumdan seçilen ${shown} gerçek durumdur.`,
    tip: (d) => (d === 0 ? 'Başlangıç. Henüz bir şey olmadı.' : `Başlangıçtan ${n(d)} adım sonra`),
    tipLast: 'Son adım', tipBreaks: 'Bozduğu kural', canvas: (what) => `Denemenin fırtına görüntüsü: ${what}`, notInSample: 'Bu yol çizilen noktalar arasında yok. Adımların tamamı burada.',
  },
  headline: {
    fixed: (k) => (k === 1 ? 'Bir hata gerçek kodda kanıtlandı ve düzeltildi.' : `${n(k)} hata gerçek kodda kanıtlandı ve düzeltildi.`),
    someFixed: (k, f) => `${n(k)} hata gerçek kodda kanıtlandı. Şimdiye kadar ${n(f)} tanesi düzeltildi.`,
    confirmed: (k) => (k === 1 ? 'Bir hata gerçek kodda kanıtlandı. Henüz düzeltilmedi.' : `${n(k)} hata gerçek kodda kanıtlandı. Henüz düzeltilmedi.`),
    possible: (k) => (k === 1 ? 'Bir olası hata var. Gerçek kodun bunu yaptığı henüz gösterilmedi.' : `${n(k)} olası hata var. Gerçek kodun bunu yaptığı henüz gösterilmedi.`),
    possibleNoFinding: 'Haritada bir olay sırası kuralı bozuyor.',
    cleanUnbound: 'Haritada kuralı bozan yol yok. Harita gerçek kodla karşılaştırılmadı.',
    clean: (c, t) => `Haritada kuralı bozan yol yok. Gerçek kodla ${n(t)} noktadan ${n(c)} tanesi karşılaştırıldı.`,
    partial: 'Deneme yarıda kaldı. Ötesi bilinmiyor.', sampled: 'Yalnız bazı yollar denendi. Bu, hata olmadığını göstermez.',
    undecided: 'Karar yok. En az bir kural sınanamadı.', broken: 'Harita bozuk. Bu deneme kod hakkında bir şey söylemez.',
  },
  three: { map: 'Haritadaki sonuç', code: 'Gerçek kodla bağı', findings: 'Bulgular' },
  verdict: { POSSIBLE_BUG: 'Kuralı bozan yol var', NO_BUG_PATH: 'Kuralı bozan yol yok', PARTIAL: 'Yarıda kaldı', SAMPLED: 'Yalnız bazı yollar denendi', UNDECIDED: 'Karar yok', BROKEN_MAP: 'Harita bozuk' },
  beforeAfter: (b, a) => `Düzeltmeden önce: ${b}. Sonra: ${a}.`,
  todayPlanned: (b, a) => `Bugün: ${b}. Planlanan düzeltmeyle: ${a}. Kod değiştirilmedi.`,
  doubt: {
    control: 'Denetim kuralı yakalanmadı, bu denemeye güvenilmez.', untested: 'Hiç sınanmayan bir kural var, bu yüzden temiz sayılmaz.', 'idle-step': 'Hiçbir şeyi değiştirmeyen bir adım var, bu yüzden temiz sayılmaz.',
    stuck: 'Bazı sıralarda iş sonsuza dek takılıyor.', 'broken-rule': 'Bu denemede bozulan bir kural var.',
  },
  gate: {
    'map-json': 'Harita dosyasında hata var.', compile: 'Harita kurulamadı.', 'ids-differ': 'Haritanın iki parçası uyuşmuyor.', 'no-start': 'Haritanın başlangıç durumu yok.', crash: 'Haritanın kendisi çöktü.',
    'engine-mismatch': 'Deneme motoru beklenen sürümde değil.', 'control-not-caught': 'Denetim kuralı yakalanmadı, bu denemeye güvenilmez.', 'allowed-example': 'İzinli olması gereken bir örnek haritada mümkün değil.',
    stopped: 'Deneme durduruldu.', killed: 'Deneme dışarıdan sonlandırıldı.', memory: 'Bellek yetmedi.', 'state-limit': 'Durum sınırına gelindi.', 'step-never-changes': 'Hiçbir şeyi değiştirmeyen adım var',
    'when-never-true': 'Bir kuralın konusu olan durum hiç oluşmadı', 'rule-cannot-fail': 'Hiç bozulamayacak bir kural var, bir şey sınamıyor', 'silent-bound': 'Bir sayı, haber vermeden denemeyi kesti', 'bound-check-cut': 'Daha büyük sayılarla deneme bitmedi',
    'engine-changed': 'Harita onaylandıktan sonra deneme motoru değişti.', 'claim-wrong': 'Bu haritada bozulamaz denilen bir kural bozulabiliyor', 'claim-unproven': 'Bu haritanın bir kuralı bozamayacağı gösterilemedi',
    'stuck-check-empty': 'Takılan iş denetiminde bakılacak bir şey yoktu.', 'stuck-at-bound': 'İş yalnız bir sayı dolduğu için takıldı.', 'fix-refuses-allowed': 'Düzeltme, izinli olması gereken bir şeyi engelliyor',
  },
  binding: { UNBOUND: 'Gerçek kodla karşılaştırılmadı', BOUND_SEQUENTIAL: (c, t) => `${n(t)} adımdan ${n(c)} tanesi tek tek karşılaştırıldı`, BOUND_RACE: (c, t) => `${n(t)} kesişmeden ${n(c)} tanesi gerçek kodda çalıştırıldı` },
  findings: (c, p, o) => (c + p + o === 0 ? 'Yok' : [c ? `${n(c)} kanıtlanmış` : '', p ? `${n(p)} olası` : '', o ? `${n(o)} diğer` : ''].filter(Boolean).join(', ')),
  status: { possible: 'Olası hata', confirmed: 'Kanıtlanmış hata', masked: 'Başka bir önlem örtüyor', 'env-insufficient': 'Burada denenemedi', 'map-wrong': 'Harita yanlıştı', 'rule-wrong': 'Kural yanlıştı', accepted: 'Bilerek kabul edildi', unknown: 'Bilinmiyor' },
  statusLong: {
    possible: 'Haritada bulundu. Gerçek kodun bunu yaptığı henüz görülmedi.', confirmed: 'Gerçek kod bu sırayla çalıştırıldı ve kuralı bozdu.', masked: 'Şimdilik başka bir önlem zararı kesiyor.', 'env-insufficient': 'Test ortamı bu sırayı kuramadı.',
    'map-wrong': 'Kod bunu yapamaz. Harita düzeltildi.', 'rule-wrong': 'Bu davranış doğru. Kural düzeltildi.', accepted: 'Böyle kalmasına sen karar verdin.', unknown: 'Gerçek kodun bunu yapıp yapmadığı bilinmiyor.',
  },
  fixState: { fixed: 'Düzeltildi', 'not-shown': 'Değiştirildi, işe yaradığı gösterilmedi', none: 'Düzeltilmedi' },
  origin: { map: 'Yollar denenirken bulundu', reading: 'Kod okunurken bulundu', test: 'Bir testle bulundu', reviewer: 'Gözden geçiren buldu' },
  overview: {
    unchecked: 'Neler denetlenmedi', allUnchecked: 'Denetlenmeyenlerin tamamı', effort: 'Ne kadar denendi',
    effortLine: (states, edges) => `${edges} adım denenerek ${states} farklı duruma ulaşıldı.`, byHand: (d) => `Elle, saniyede bir adım denense ${d} sürerdi.`,
    more: 'Büyük deneme daha güvenli demek değildir. Yalnız haritadakini kapsar.', decisions: 'Kararını bekleyenler', loosened: 'Sen tamam dedikten sonra gevşetilen kurallar', assumptions: 'Yalnız şu doğruysa geçerli', bounds: 'Kullanılan sayılar', took: (t) => `Deneme ${t} sürdü.`,
  },
  bug: {
    name: (k) => `Hata ${n(k)}`, which: (k, of) => `Hata ${n(k)} / ${n(of)}`, previousBug: 'Önceki hata', nextBug: 'Sonraki hata', titleBug: 'Bu hata nasıl oluyor', titleAfter: 'Düzeltmeden sonra aynı sıra', titlePlanned: 'Planlanan düzeltmeyle aynı sıra', tellings: 'Olayların hangi hâli gösterilsin', viewBug: 'Nasıl bozuluyor', viewAfter: 'Düzeltmeden sonra', viewPlanned: 'Planlanan düzeltmeyle', saysAfter: 'Aynı olay sırası, düzeltilmiş haritada', refused: 'artık mümkün değil', instead: 'bunun yerine olabilir', differs: 'burada iş değişiyor', differsAt: (k) => `${n(k)}. adımdan sonra durum farklı`, without: 'Düzeltme olmadan', withIt: 'Düzeltmeyle', because: 'Farkı yaratan', gone: 'Düzeltmeyle bu sıra artık hiç oluşmuyor.', moved: 'Düzeltme hatayı yalnız başka yere taşıdı. Aynı sıra şimdi şunu bozuyor:', stopsHere: 'Sıra burada duruyor.', endsWell: 'Sıranın tamamı hâlâ işliyor ama başka türlü bitiyor ve kural bozmuyor.', heldEverywhere: (v) => `Düzeltmeyle kural ${v} durumun hepsinde tuttu. Bu yüzden bu sıra artık hataya varamaz.`, notHeld: 'Düzeltmeyle bu kuralın tuttuğu gösterilmedi.', notReplayed: 'Sıranın hangi adımda durduğu bu denemede kaydedilmemiş.', lastly: (k, label) => `${n(k)}. adımdan (“${label}”) sonra değişenler:`, withFix: 'Yalnız planlanan düzeltmeyle ortaya çıkıyor.', list: 'Bu denemedeki hatalar', none: 'Bu denemede hata yok', noneBody: 'Buna güvenmeden önce neyin denetlenmediğine bak.', happens: 'Olan', should: 'Olması gereken', prev: 'Önceki', next: 'Sonraki', play: 'Oynat', pause: 'Durdur',
    of: (a, b) => `${b} adımın ${a}. adımı`, start: 'Başlangıç', scrub: 'Adımlar arasında gez', state: 'Bu adımın değiştirdikleri', was: 'Adımdan önce', now: 'Adımdan sonra', unknownBefore: 'kaydedilmedi', nothing: 'Bu adımda bir şey değişmedi.',
    rest: (k) => `Aynı kalan ${n(k)} değeri göster`, restHide: 'Aynı kalanları gizle', ruleBreaks: 'İşler burada bozuluyor', rule: 'Kural', where: 'Koddaki yeri', proof: 'Gerçek koddaki kanıt', noProof: 'Gerçek kod bu sırayla çalıştırılmadı.',
    runs: { overlappedOld: 'Eski kod, olaylar iç içe', serialOld: 'Eski kod, olaylar tek tek', overlappedFixed: 'Düzeltilmiş kod, olaylar iç içe' }, colour: { red: 'Kural bozuldu', green: 'Kural tuttu', invalid: 'Karşılaştırılamadı', unstable: 'Her seferinde farklı sonuç' },
    meaning: { good: 'Eski kodu yalnız olayların iç içe geçmesi bozuyor. Aynı durum düzeltilmiş kodu artık bozmuyor.', unfixed: 'Olaylar iç içe geçince eski kod bozuluyor. Düzeltmenin bunu önlediği gösterilmedi.', plain: 'Eski kod olaylar tek tek gelince de bozuluyor. Bu sıradan bir hata.', weak: 'Bu koşular hatayı kanıtlamıyor.' },
    output: 'Üç koşunun çıktısı', change: 'Düzeltme', allows: 'Düzeltmenin yeni izin verdikleri', refuses: 'Düzeltmenin artık izin vermedikleri', triedFirst: 'Kod değişmeden önce haritada denendi.', notTried: 'Kod değişmeden önce haritada denenmedi.', noFix: 'Henüz düzeltme yok.', noPath: 'Bu bulgu için adım kaydı yok.', keys: 'Ok tuşları adımlarda gezer, boşluk oynatır, N ve P hatayı değiştirir', fromStuck: 'Hiç bitemeyen iş',
  },
  rules: {
    harm: 'Bozulursa', apart: 'Bu haritanın sınayamadığı kurallar', apartBody: 'Bu haritada bu kuralları bozabilecek bir şey yok. Bu yüzden tutmaları bir şey söylemez.', cannot: 'Bu haritada bozulamaz, bu yüzden bir şey söylemez', title: 'Kurallar', broken: 'Bozuldu', held: 'Tuttu', untested: 'Sınanmadı', before: 'Düzeltmeden önce', after: 'Düzeltmeden sonra', only: 'Haritada', seen: (w) => `Şu durumda sınandı: ${w}.`, notSeen: (w) => `Hiç sınanmadı, çünkü şu hiç olmadı: ${w}.`,
    source: { user: 'Senin sözün', doc: 'Belgeden', test: 'Testten', code: 'Koddan' }, allowed: 'İzinli', forbidden: 'Yasak', open: 'Yolu göster', showOn: 'Fırtınada göster', safeguards: 'Hangi önlem hangi kuralı tutuyor', safeguardsBody: 'Her önlem haritada kapatıldı ve onsuz hangi kuralın bozulduğuna bakıldı.', alarm: 'onsuz bozuluyor', quiet: 'yine tutuyor', already: 'zaten bozuluyor', noEffect: 'kapatmak bir şeyi değiştirmedi', noTable: 'Bu denemede önlemler tek tek kapatılmadı.',
  },
  changes: { title: 'Kod değişiklikleri', none: 'Bu denemede kod değişmedi', noneBody: 'Hata varsa Hatalar bölümünde.', before: 'Önce', after: 'Sonra', forBug: 'Düzelttiği' },
  unchecked: {
    title: 'Neler denetlenmedi', body: 'Deneme yalnız haritayı, bu sayılar ve varsayımlarla kapsar. Başka hiçbir şeyi değil.', outside: 'Haritaya alınmayanlar', nothingListed: 'Deneme bir şey yazmadı. Bu, her şeyin denetlendiği anlamına gelmez.', code: 'Gerçek kodla karşılaştırma', bounds: 'Kullanılan sayılar',
    hit: (k) => `Bu sayıya ${n(k)} kez dayanıldı. Daha büyüğü denenmedi.`, notHit: 'Deneme bu sayıya dayandığını bildirmedi. Daha büyüğü denenmedi.', raised: (k, v) => `${n(k)} ile: ${v.toLocaleLowerCase('tr')}.`, noEffect: 'Kaldırmak bir şeyi değiştirmedi.', hopeless: 'Hiç bitemeyen iş', hopelessLine: (k) => `${n(k)} durum ilerleyebiliyor ama hiçbir zaman sona varamıyor.`, assumptions: 'Doğru kabul edilenler', without: (v) => `Bu olmazsa: ${v.toLocaleLowerCase('tr')}`, notTried: 'Bu olmadan denenmedi.', untested: 'Sınanmayan kurallar', otherHit: (id, k) => `“${id}” sınırına ${n(k)} kez gelindi.`, decisions: 'Kararını bekleyenler', reason: 'Neden bitti',
  },
  map: {
    title: 'Harita', goal: 'Amaç', kinds: { person: 'kişi', service: 'servis', job: 'arka plan görevi', store: 'depo', external: 'dış servis' }, fault: 'ters giden bir şey', changed: (k) => `${n(k)} kez bir şeyi değiştirdi`, idle: 'hiçbir şeyi değiştirmedi', body: 'Fırtınada görmek için bir adım seç.', willTry: 'Özellikle denenenler', agreed: 'Denemeden önce tamam denilen harita.',
  },
  runs: {
    fixed: (k) => `${n(k)} hata kanıtlandı ve düzeltildi`, someFixed: (k, f) => `${n(k)} hata kanıtlandı, ${n(f)} tanesi düzeltildi`,
    confirmed: (k, changed) => `${n(k)} hata kanıtlandı, ${changed ? 'düzeltmenin işe yaradığı gösterilmedi' : 'kod değiştirilmedi'}`,
    possible: (k, changed) => `${n(k)} olası hata, ${changed ? 'gerçek kodda gösterilmedi' : 'kod değiştirilmedi'}`,
    clean: 'Hata yolu yok', cleanUnbound: 'Hata yolu yok, gerçek kodla karşılaştırılmadı', also: (k) => `${n(k)} olası hata`,
    planned: (v) => `Planlanan düzeltmeyle: ${v}`, afterFix: (v) => `Düzeltmeden sonra: ${v}`, title: 'Denemeler', empty: 'Henüz deneme yok', emptyBody: (bin) => `Ajanından bir kod parçasını denetlemesini iste ya da küçük örnekle dene: “${bin} selftest”.`, running: 'Şu an sürüyor', interrupted: 'Yarıda kesildi', finished: 'Bitti', open: 'Aç', situations: (v) => `${n(v)} durum` },
  live: {
    title: 'Yollar deneniyor', states: 'duruma ulaşıldı', edges: 'Denenen adım', depth: 'Adım derinliği', bad: 'Şimdiye kadar kuralı bozan', exactNote: 'Biten halkaların sayısı kesin, dış halka hâlâ büyüyor. Noktalar raporla gelir.', found: (r, k) => `${n(k)} adımda olası hata: ${r}`, note: 'Halkalar ilerleme mesajlarından tahmin ediliyor. Kesin sayılar ve noktalar raporla gelir.', lost: 'Bağlantı koptu. Yeniden deneniyor.', interrupted: 'Bu deneme yarıda kesildi', interruptedBody: 'Hiç bitmedi, bu yüzden ulaşmadığı yollar hakkında bir şey söylemez. Bulduğu olası hatalar geçerli.', waiting: 'İlk mesaj bekleniyor', partial: 'Deneme bitmeden hiçbir şey kesin değil.', open: 'Raporu aç',
    phases: { explore: 'Bütün yollar deneniyor', safeguards: 'Önlemler tek tek kapatılıyor', assumptions: 'Varsayımlar sınanıyor', bind: 'Gerçek kodla karşılaştırılıyor', prove: 'Gerçek kodda kanıtlanıyor', fix: 'Düzeltiliyor', recheck: 'Düzeltilmiş harita deneniyor', report: 'Rapor yazılıyor' },
  },
  search: { title: 'Git', placeholder: 'Hata, kural, adım, dosya', none: (q) => `“${q}” ile eşleşen bir şey yok.`, kinds: { page: 'Sayfa', bug: 'Hata', rule: 'Kural', step: 'Adım', file: 'Dosya', gap: 'Denetlenmedi' }, keys: '1–6 tuşları sayfaları açar.' },
  errors: {
    offline: 'Yerel sunucu yanıt vermiyor', offlineBody: (bin) => `“${bin} open” ile yeniden başlat, sonra tekrar dene.`, denied: 'Bu bağlantı artık geçerli değil', deniedBody: (bin) => `Yenisini almak için “${bin} open” çalıştır.`, missing: 'Böyle bir deneme yok', missingBody: 'Silinmiş olabilir.', 'bad-data': 'Bu rapor okunamıyor', 'bad-dataBody': (bin) => `Sonuç dosyası bozuk ya da başka bir sürümden. “${bin} report” komutunu yeniden çalıştır.`, retry: 'Yeniden dene',
  },
}
export default tr
