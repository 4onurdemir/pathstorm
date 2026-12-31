/** Every sentence of the commands, in English and Turkish. The report has its own list. */
import { product } from '../product.ts'

export type Lang = 'en' | 'tr'
const bin = product.bin

export function pickLang(flag: string | undefined, env: NodeJS.ProcessEnv): Lang {
  const of = (s: string | undefined): Lang | null => !s ? null : /^tr\b|^tr_/i.test(s) ? 'tr' : 'en'
  return of(flag) ?? of(env.PATHSTORM_LANG) ?? of(env.LC_ALL) ?? of(env.LC_MESSAGES) ?? of(env.LANG) ?? of(Intl.DateTimeFormat().resolvedOptions().locale) ?? 'en'
}

const en = {
  // language
  noLanguage: `No language is chosen yet. Ask the user in which language everything a person reads should be written. Do not guess. Then: ${bin} language <code>, for example ${bin} language tr`,
  setupNeedsLanguage: `Setup needs the user's language. Ask the user which one; do not guess it from the system or from the chat. Then add it: ${bin} setup --language <code>, for example --language tr. Nothing was written.`,
  askLanguage: 'In which language should maps and reports be written? For example en, tr, de: ',
  notALanguage: (s: string) => `"${s}" is not a language code. Examples: en, tr, de, pt-BR.`,
  languageIs: (name: string, code: string, own: boolean) => `Language: ${name} (${code})${own ? ', only for this project' : ''}.`,
  languageLine: (name: string) => `the language of maps and reports: ${name}`,
  frameInEnglish: 'The tool\'s own sentences are in English; the agent writes in the chosen language.',
  mapsStay: 'Maps that exist already keep their old language. Translate their texts before the next check; ids stay as they are.',
  writeIn: (name: string, code: string) => `Reminder: everything a person reads is written in ${name} (${code}): labels, rules, harm, fields, assumptions, notCovered, willTry, the words in the report. Ids stay English. No second language.`,
  translateFrame: (name: string) => `The fixed lines of this message are English. Translate them into ${name}, add nothing.`,
  otherLanguage: (has: string, want: string) => `the map says its language is "${has}", but the chosen language is "${want}". Write all its texts in "${want}" and set "language": "${want}" in map.json. If the user wants another language here: ${bin} language <code> --this-project`,
  uncut: 'Warning, not an error. These steps repair, undo or clean up, and nothing on the map interrupts them. Add a fault with "cuts" that names them, or say with "cannotBeCut" why it cannot happen:',
  unmarkedRepairs: 'Warning, not an error. These steps sound like a repair, an undo or a cleanup, and the map does not say so. Write "repairs": true (then a fault has to cut them) or "repairs": false:',
  wordless: 'Names and values that a reader sees without words. Put them under "fields" in map.json:',

  // example
  exampleReady: (dir: string) => `The example is in ${dir}, its code included.`,
  exampleExists: (id: string) => `There is a map "${id}" here already. Remove it or use another folder.`,
  noExample: (id: string, all: string) => `There is no example "${id}". There are: ${all}`,
  exampleNext: (id: string) => `Whole report: ${bin} report ${id}. Picture: ${bin} open ${id}.`,
  otherExamples: (all: string) => `Other examples: ${all}`,
  exampleOnlyEnglish: 'The examples exist in English and Turkish; this is the English one.',
  proofAsk: 'The proof needs MySQL on this computer (a server of its own is started and removed) and downloads the npm package mysql2 into a temporary folder that is removed afterwards. Go on? [y/N] ',
  proofNeedsYes: 'The proof downloads the npm package mysql2 into a temporary folder. Ask the user, then add --yes.',
  noProof: 'This example has no proof in real code.', noMysql: 'The proof needs the mysqld program (MySQL 8.4). The example itself is ready.',
  proofRuns: 'Checking the real code now. This takes about two minutes.',
  proofHint: (name: string) => `The same bugs in the real code, with a throwaway MySQL: ${bin} example ${name} --proof`,

  // report --final
  needSentences: (list: string) => `The report is not finished: some sentences for the reader are missing.\n${list}\nWrite them in the chosen language and pass them with --words: {"findings":[{"id":"F1","summary":"what goes wrong for whom, one plain sentence","actual":"what happens","expected":"what should happen"}]}`,

  // propose
  mapReady: 'I have drawn the map, so you know.',
  actors: 'Actors', rules: 'Rules', willTry: 'What I will try', assumed: 'I assumed',
  sayOk: 'If you want to change anything, write it. If not, say "ok" and I will start.',
  changedRule: (s: string) => `(changed) ${s}`, goneRule: (s: string) => `(removed) ${s}`,
  keptRules: (n: number) => n === 1 ? '1 stored rule stays as it is.' : `${n} stored rules stay as they are.`,
  sendAsIs: 'Send the user exactly this message, then wait for the answer. Do not start, and do not answer for the user.',
  announceOnly: 'The map and the rules are unchanged, only the code changed. No new answer is needed; I am exploring it again.',
  mapChanged: (n: number) => `The map changed since your ok (${n} ${n === 1 ? 'change' : 'changes'}); the report lists them.`,
  looserHere: 'Looser than what the user agreed to. This stands at the top of the report:',
  moreAssumed: (s: string, n: number) => `${s} (${n} more in the report)`,

  // approval
  notApproved: (id: string) => `Not started: the user has not agreed to map "${id}". Show the message of "${bin} propose ${id}" and wait for the answer.`,
  waiting: (id: string) => `Not started: a new message about map "${id}" was made and its answer is still out. Wait for the user, then record the reply with "${bin} approve ${id}".`,
  baselineLost: (id: string) => `Not started: the kept copy of the map the user agreed to is missing or was altered. Run "${bin} propose ${id}", show the message and wait for the answer.`,
  newGoal: (id: string) => `Not started: map "${id}" now has another goal than the user agreed to. That is new work: run "${bin} propose ${id}", show the message and wait for the answer.`,
  workClosed: (id: string) => `Not started: the work the user agreed to ended with its final report, and map "${id}" changed since. Run "${bin} propose ${id}", show the message and wait for the answer.`,
  messageName: (name: string) => `Name of this message: ${name}. When you record the answer to it, add --message ${name}.`,
  whichMessage: (list: string) => `This work had more than one message. Open now: ${list}. Say which one the user answered: --message <name>. If you cannot tell, propose again and wait.`,
  fitsNow: '(the map as it is now)',
  noSuchMessage: (m: string, list: string) => `No open message is named "${m}". Open: ${list}`,
  whichRun: (list: string) => `Say which run you mean: ${list}. The number stands at the end of what explore printed.`,
  newerOk: 'The work was not closed: the user has said ok again after this run began. Explore the newer map and close that run.',
  askingAgreed: (n: number) => `Asking ${n} changed ${n === 1 ? 'rule' : 'rules'} in the form the user agreed to first.`,
  alreadyApproved: 'This map is approved already. An old reply is not recorded twice.',
  notProposed: (id: string) => `Nothing was shown yet. Run "${bin} propose ${id}", send the message to the user and wait for the answer.`,
  changedSinceProposed: (id: string) => `Map "${id}" changed after the message was made. Run "${bin} propose ${id}" and show the new message.`,
  emptyReply: 'The reply is empty. No answer is not an ok; wait for the user.',
  replyIsNo: 'That reply is a no. Nothing was recorded. Change the map, propose again and wait.',
  approved: 'The reply is recorded for exactly this map. The tool cannot check who typed it.',
  notPlain: 'The reply is more than a plain "ok". If the user asked for a change, change the map and propose again before exploring.',
  needReply: `Pass the user's own words: ${bin} approve <map> --reply "<words>"`,

  // new, check
  made: (dir: string) => `The template is in ${dir}. Replace the example with your own map, then run "${bin} check".`,
  exists: (id: string) => `map "${id}" exists already`,
  checkOk: 'The map compiles, and every rule tells its allowed example from its forbidden one. No bug was looked for.',
  checkBad: 'The map is not ready:',
  stillTemplate: 'map.blood is still the unchanged example of the template',
  idIsFolder: (id: string, folder: string) => `the id in map.json is "${id}", but the folder is "${folder}"; both must be the same`,

  // explore
  partialNote: 'The run was stopped. What it found counts; what it did not find means nothing.',
  exploring: (s: number, d: number, sec: number) => `  ... ${s} states, depth ${d}, ${sec} s`,
  runAt: (id: string) => `run ${id}`,
  closed: 'The work is closed with this report. If the map changes after this, the user is asked again.',
  runName: (id: string) => `Run: ${id}`,
  nextBugs: (map: string, run: string, ids: string) => `Next: follow each way in the real code, compare the map with it (${bin} bind ${map} --run ${run}), then confirm ${ids} (${bin} prove <finding> --run ${run}). Nothing is confirmed or fixed yet.`,
  nextClean: (map: string, run: string) => `Next: compare the map with the real code (${bin} bind ${map} --run ${run}). Then the report.`,
  nextRepair: 'Next: repair what the reason names, then check and explore again.',

  // scenarios
  oneOf: (flag: string, all: string) => `${flag} must be one of: ${all}`,
  wholeNumber: (flag: string) => `${flag} must be a whole number above 0`,
  briefOnly: '--rule goes with the brief form, --ideas and --top with the other formats',
  noIdeas: (file: string) => `There is no file with ideas at ${file}`,

  // tests
  testsNeedStepped: (file: string) => `${file} needs "stepped" and "database": they say where a request can be held. docs/binding.md explains both.`,
  testsReading: 'Reading the map in every form it can have. This can take a minute.',
  testsNoSettings: 'There is no usable "stepped" in the settings, so which steps are one request is taken from the actors of the map.',
  testsNext: (id: string) => `Write the test the way this project tests, then: ${bin} testcheck ${id} --scenario <id> --command "<its command>" --fixed <folder|commit>`,
  noRecipe: (id: string) => `There is no recipe of map "${id}" as it is now. First: ${bin} tests ${id}`,
  needOne: (flag: string) => `${flag} is missing`,
  noScenario: (ids: string, all: string) => `There is no scenario ${ids}. There are: ${all}`,
  testsCount: (ok: number, bad: number, open: number, no: number, rest: number) => `${ok} passed, ${bad} failed, ${open} not certain, ${no} could not be set up. ${rest} other scenario(s) were not run.`,

  // bind, prove
  noRunForMap: (id: string) => `There is no finished run of map "${id}" as it is now. Explore it first.`,
  needConfig: (file: string, doc: string) => `${file} is missing. ${doc} says what goes into it.`,
  noFinding: (id: string, all: string) => `There is no finding "${id}" in this run. There are: ${all || 'none'}`,
  otherRule: (have: string, want: string) => `The proof checks rule "${have}", the finding is about rule "${want}".`,
  proofSaved: 'The proof is saved with the run.',
  cannotConfirm: 'Only "prove" can mark a finding as confirmed.',
  acceptNeedsWords: 'A bug is accepted by the user, not by the agent: "accepted" needs "userReply" with the user\'s own words.',

  // open
  opened: (url: string, how: string) => `Open ${how}: ${url}`,
  inWindow: 'in its own window', inTab: 'in the browser', notOpened: 'by hand (no window was opened)',
  openAtEnd: (id: string) => `Now show it, once: ${bin} open ${id}`,
  openEarly: (why: string) => `For the agent: this run is not done (${why}). The page belongs at the end, after ${bin} report --final. Open it earlier only if the user asked to watch, or if the work ends here.`,
  stillOpen: (ids: string) => `not confirmed: ${ids}`, notClosed: 'not closed', stillRuns: 'still running',
  shownThere: (url: string) => `Shown in the window that is open already: ${url}`,
  tellOpen: (open: boolean, run?: string) => `For the agent: ${open ? 'the page is open' : 'NO window is on the screen; do not say it was opened'}. In your last message, write one line for the user: the address above${open ? '' : ' and that it has to be opened by hand'}, and "${bin} open${run ? ` ${run}` : ''}" shows it again later.`,
  serverEnds: 'The local server ends by itself after 30 minutes without use.',

  // setup
  engineToInstall: (v: string, dir: string) => `the engine Blood ${v}, about 140 MB, into ${dir}`,
  willChange: 'This will change:', nothingToChange: 'Everything is set up already.', changed: 'Changed:', undone: 'Taken back:', nothingToUndo: 'There is nothing to take back.',
  addYes: 'Nothing was written. Run the same command with --yes to do it.',
  dryRun: 'Dry run: nothing was written.',
  ask: 'Do it? [y/N] ',
  noAgents: 'No supported coding agent was found. Name one with --agent claude,codex,cursor,gemini,qwen,opencode.',
  backups: (dir: string) => `Copies of the old files are in ${dir}. Take everything back with: ${bin} setup --undo`,
  reminder: 'These three lines help the agent to think of this tool. They go into your project only if you say so:',
  reminderHow: (file: string) => `To add them to ${file}: ${bin} setup --write-reminder`,
  restart: 'Restart the agents so that they see the change.',

  // doctor, selftest
  allGood: 'Everything needed is here.', fix: 'Fix', optional: 'optional',
  selftestGood: 'All planted faults were caught and the sound twins passed.', selftestBad: 'The self test FAILED. Do not trust any result of this installation.',

  engineCurrent: (v: string) => `Engine ${v} is the newest checked version.`,
  engineNewer: (a: string, b: string) => `A newer engine is available: ${b}. In use: ${a}.`,
  engineSwitched: (a: string, b: string) => `Now using engine ${b}, after its self test passed. Before: ${a}, which stays installed.`,
  engineKept: (a: string, b: string, why: string) => `Still using engine ${a}. Engine ${b} was not taken: ${why}`,
  toolTooOld: (v: string, needs: string) => `Engine ${v} is available, but it needs version ${needs} of this tool. Update the tool first.`,
  unknownCommand: (c: string) => `There is no command "${c}".`,
}
export type Text = typeof en

const tr: Text = {
  noLanguage: `Henüz bir dil seçilmedi. Kullanıcıya, insanın okuyacağı her şey hangi dilde yazılsın diye sor. Tahmin etme. Sonra: ${bin} language <kod>, örneğin ${bin} language tr`,
  setupNeedsLanguage: `Kurulum için kullanıcının dili gerekli. Hangisini istediğini sor; sistemden ya da sohbetten tahmin etme. Sonra ekle: ${bin} setup --language <kod>, örneğin --language tr. Hiçbir şey yazılmadı.`,
  askLanguage: 'Haritalar ve raporlar hangi dilde olsun? Örneğin tr, en, de: ',
  notALanguage: (s) => `"${s}" bir dil kodu değil. Örnekler: tr, en, de, pt-BR.`,
  languageIs: (name, code, own) => `Dil: ${name} (${code})${own ? ', yalnız bu projede' : ''}.`,
  languageLine: (name) => `haritaların ve raporların dili: ${name}`,
  frameInEnglish: 'Aracın kendi cümleleri İngilizce; ajan seçilen dilde yazar.',
  mapsStay: 'Eski haritalar eski dilinde duruyor. Bir sonraki check\'ten önce metinlerini çevir; id\'lere dokunma.',
  writeIn: (name, code) => `Hatırlatma: insanın okuyacağı her şey ${name} (${code}) yazılır: etiketler, kurallar, zarar, fields, varsayımlar, notCovered, willTry, rapordaki sözler. Id'ler İngilizce kalır. İkinci bir dil yok.`,
  translateFrame: (name) => `Bu mesajın sabit satırları Türkçe. Onları ${name} diline çevir, başka bir şey ekleme.`,
  otherLanguage: (has, want) => `haritada dil "${has}" yazıyor, seçilen dil "${want}". Bütün metinlerini "${want}" dilinde yaz ve map.json'da "language": "${want}" yap. Kullanıcı burada başka bir dil istiyorsa: ${bin} language <kod> --this-project`,
  uncut: 'Uyarı, hata değil. Bu adımlar kurtarıyor, geri alıyor ya da temizliyor ama haritada onları kesen bir şey yok. Adlarını "cuts" içinde yazan bir kesinti ekle ya da neden kesilemeyeceğini "cannotBeCut" ile söyle:',
  unmarkedRepairs: 'Uyarı, hata değil. Bu adımlar adına bakılırsa kurtarma, geri alma ya da temizlik; harita bunu söylemiyor. "repairs": true (o zaman bir kesinti de kesmeli) ya da "repairs": false yaz:',
  wordless: 'Okuyanın karşısına açıklamasız çıkan adlar ve değerler. map.json içinde "fields" altına yaz:',

  exampleReady: (dir) => `Örnek, koduyla birlikte ${dir} içinde.`,
  exampleExists: (id) => `Burada zaten "${id}" adında bir harita var. Onu kaldır ya da başka bir klasör kullan.`,
  noExample: (id, all) => `"${id}" diye bir örnek yok. Olanlar: ${all}`,
  exampleNext: (id) => `Raporun tamamı: ${bin} report ${id}. Görüntü: ${bin} open ${id}.`,
  otherExamples: (all) => `Öteki örnekler: ${all}`,
  exampleOnlyEnglish: 'Örnekler İngilizce ve Türkçe var; bu İngilizcesi.',
  proofAsk: 'Kanıt için bu bilgisayarda MySQL gerekiyor (ayrı bir sunucu açılır, iş bitince silinir). mysql2 paketi de geçici bir klasöre indirilir ve sonunda silinir. Devam edeyim mi? [e/H] ',
  proofNeedsYes: 'Kanıt, mysql2 paketini geçici bir klasöre indirir. Kullanıcıya sor, sonra --yes ekle.',
  noProof: 'Bu örneğin gerçek kodda kanıtı yok.', noMysql: 'Kanıt için mysqld programı (MySQL 8.4) gerekiyor. Örneğin kendisi hazır.',
  proofRuns: 'Şimdi gerçek koda bakıyorum. İki dakika kadar sürer.',
  proofHint: (name) => `Aynı hataları gerçek kodda, geçici bir MySQL ile görmek için: ${bin} example ${name} --proof`,

  needSentences: (list) => `Rapor bitmedi: okuyana gereken bazı cümleler eksik.\n${list}\nSeçilen dilde yaz ve --words ile ver: {"findings":[{"id":"F1","summary":"kimin için ne ters gidiyor, tek sade cümle","actual":"ne oluyor","expected":"ne olmalıydı"}]}`,

  mapReady: 'Haritayı çıkardım, haberin olsun.',
  actors: 'Taraflar', rules: 'Kurallar', willTry: 'Deneyeceklerim', assumed: 'Şöyle varsaydım',
  sayOk: 'Değiştirmek istediğin bir şey varsa yaz, yoksa "tamam" de, başlayayım.',
  changedRule: (s) => `(değişti) ${s}`, goneRule: (s) => `(kaldırıldı) ${s}`,
  keptRules: (n) => `Kayıtlı ${n} kural aynen duruyor.`,
  sendAsIs: 'Kullanıcıya tam olarak şu mesajı gönder ve cevabını bekle. Başlama, kullanıcının yerine cevap verme.',
  announceOnly: 'Harita ve kurallar aynı, yalnız kod değişti. Yeni bir "tamam" gerekmiyor, yeniden deniyorum.',
  mapChanged: (n) => `Harita "tamam"ından beri değişti (${n} değişiklik); raporda yazıyor.`,
  looserHere: 'Kullanıcının "tamam" dediği haline göre gevşeyenler. Raporun başında durur:',
  moreAssumed: (s, n) => `${s} (${n} tane daha raporda)`,

  notApproved: (id) => `Başlamadı: kullanıcı "${id}" haritasına tamam demedi. "${bin} propose ${id}" mesajını göster ve cevabını bekle.`,
  waiting: (id) => `Başlamadı: "${id}" haritası için yeni bir mesaj hazırlandı, cevabı henüz gelmedi. Kullanıcıyı bekle, sonra cevabını "${bin} approve ${id}" ile kaydet.`,
  baselineLost: (id) => `Başlamadı: kullanıcının "tamam" dediği haritanın kopyası yok ya da değiştirilmiş. "${bin} propose ${id}" çalıştır, mesajı göster ve cevabını bekle.`,
  newGoal: (id) => `Başlamadı: "${id}" haritasının amacı "tamam" denenden farklı. Bu yeni bir iş: "${bin} propose ${id}" çalıştır, mesajı göster ve cevabını bekle.`,
  workClosed: (id) => `Başlamadı: "tamam" denen iş son raporuyla kapandı ve "${id}" haritası o zamandan beri değişti. "${bin} propose ${id}" çalıştır, mesajı göster ve cevabını bekle.`,
  messageName: (name) => `Bu mesajın adı: ${name}. Buna gelen cevabı kaydederken --message ${name} ekle.`,
  whichMessage: (list) => `Bu işte birden çok mesaj gönderildi. Şu an cevabı beklenenler: ${list}. Kullanıcının hangisine cevap verdiğini yaz: --message <ad>. Bilemiyorsan yeniden sor ve bekle.`,
  fitsNow: '(haritanın şu anki hali)',
  noSuchMessage: (m, list) => `"${m}" adında açık bir mesaj yok. Açık olanlar: ${list}`,
  whichRun: (list) => `Hangi deneme olduğunu yaz: ${list}. Numara explore çıktısının sonunda yazar.`,
  newerOk: 'İş kapatılmadı: bu deneme başladıktan sonra kullanıcı yeniden "tamam" dedi. Yeni haritayı dene ve o denemeyi kapat.',
  askingAgreed: (n) => `Değişen ${n} kural önce kullanıcının "tamam" dediği haliyle soruluyor.`,
  alreadyApproved: 'Bu haritaya zaten tamam denmiş. Eski bir cevap ikinci kez kaydedilmez.',
  notProposed: (id) => `Henüz bir şey gösterilmedi. "${bin} propose ${id}" çalıştır, mesajı kullanıcıya gönder ve cevabını bekle.`,
  changedSinceProposed: (id) => `"${id}" haritası mesajdan sonra değişti. "${bin} propose ${id}" çalıştır ve yeni mesajı göster.`,
  emptyReply: 'Cevap boş. Cevap gelmemesi "tamam" değildir; kullanıcıyı bekle.',
  replyIsNo: 'Bu cevap bir hayır. Hiçbir şey kaydedilmedi. Haritayı değiştir, mesajı yeniden göster ve bekle.',
  approved: 'Cevap tam olarak bu harita için kaydedildi. Kimin yazdığını araç denetleyemez.',
  notPlain: 'Cevap düz bir "tamam"dan fazlası. Kullanıcı değişiklik istediyse denemeden önce haritayı değiştir ve mesajı yeniden göster.',
  needReply: `Kullanıcının kendi sözünü ver: ${bin} approve <harita> --reply "<sözü>"`,

  made: (dir) => `Hazır kalıp ${dir} içinde. Örneği kendi haritanla değiştir, sonra "${bin} check" çalıştır.`,
  exists: (id) => `"${id}" haritası zaten var`,
  checkOk: 'Harita derleniyor ve her kural izinli örneğini yasak örneğinden ayırıyor. Hata aranmadı.',
  checkBad: 'Harita hazır değil:',
  stillTemplate: 'map.blood hâlâ kalıptaki örneğin aynısı',
  idIsFolder: (id, folder) => `map.json içindeki id "${id}", klasörün adı "${folder}"; ikisi aynı olmalı`,

  partialNote: 'Deneme yarıda kesildi. Bulduğu geçerlidir; bulamadığı bir şey göstermez.',
  exploring: (s, d, sec) => `  ... ${s} durum, derinlik ${d}, ${sec} sn`,
  runAt: (id) => `deneme ${id}`,
  closed: 'İş bu raporla kapandı. Harita bundan sonra değişirse kullanıcıya yeniden sorulur.',
  runName: (id) => `Deneme: ${id}`,
  nextBugs: (map, run, ids) => `Sıradaki: her yolu gerçek kodda izle, haritayı kodla karşılaştır (${bin} bind ${map} --run ${run}), sonra ${ids} için kanıt ara (${bin} prove <bulgu> --run ${run}). Henüz hiçbiri kanıtlanmadı ya da onarılmadı.`,
  nextClean: (map, run) => `Sıradaki: haritayı gerçek kodla karşılaştır (${bin} bind ${map} --run ${run}). Sonra rapor.`,
  nextRepair: 'Sıradaki: nedende yazanı düzelt, sonra yeniden check ve explore çalıştır.',

  oneOf: (flag, all) => `${flag} şunlardan biri olmalı: ${all}`,
  wholeNumber: (flag) => `${flag} 0'dan büyük bir tam sayı olmalı`,
  briefOnly: '--rule kısa biçimle, --ideas ve --top öteki biçimlerle kullanılır',
  noIdeas: (file) => `Fikir dosyası bulunamadı: ${file}`,

  testsNeedStepped: (file) => `${file} içinde "stepped" ve "database" gerekli: bir isteğin nerede tutulacağını onlar söyler. İkisini de docs/binding.md anlatır.`,
  testsReading: 'Harita, alabileceği her biçimde okunuyor. Bir dakika sürebilir.',
  testsNoSettings: 'Ayarlarda kullanılabilir bir "stepped" yok; hangi adımların tek istek olduğu haritadaki taraflardan çıkarıldı.',
  testsNext: (id) => `Testi bu projenin kendi test düzeniyle yaz, sonra: ${bin} testcheck ${id} --scenario <no> --command "<test komutu>" --fixed <klasör|commit>`,
  noRecipe: (id) => `"${id}" haritasının bu hali için tarif yok. Önce: ${bin} tests ${id}`,
  needOne: (flag) => `${flag} eksik`,
  noScenario: (ids, all) => `Böyle bir senaryo yok: ${ids}. Olanlar: ${all}`,
  testsCount: (ok, bad, open, no, rest) => `${ok} geçti, ${bad} kaldı, ${open} kesin değil, ${no} kurulamadı. ${rest} senaryo daha var, koşulmadı.`,

  noRunForMap: (id) => `"${id}" haritasının şu anki haliyle bitmiş bir denemesi yok. Önce explore çalıştır.`,
  needConfig: (file, doc) => `${file} yok. İçine ne yazılacağı ${doc} dosyasında.`,
  noFinding: (id, all) => `Bu denemede "${id}" bulgusu yok. Olanlar: ${all || 'hiç'}`,
  otherRule: (have, want) => `Kanıt "${have}" kuralına bakıyor, bulgu "${want}" kuralıyla ilgili.`,
  proofSaved: 'Kanıt denemeyle birlikte saklandı.',
  cannotConfirm: 'Bir bulguyu yalnız "prove" kanıtlanmış yapabilir.',
  acceptNeedsWords: 'Bir hatayı ajan değil kullanıcı kabul eder: "accepted" için "userReply" alanında kullanıcının kendi sözü gerekir.',

  opened: (url, how) => `${how}: ${url}`,
  inWindow: 'Kendi penceresinde açıldı', inTab: 'Tarayıcıda açıldı', notOpened: 'Pencere açılmadı, adres',
  openAtEnd: (id) => `Şimdi bir kez göster: ${bin} open ${id}`,
  openEarly: (why) => `Ajana not: bu deneme bitmedi (${why}). Sayfa en sonda, ${bin} report --final'dan sonra açılır. Daha önce yalnız kullanıcı izlemek istediyse ya da iş burada bitiyorsa aç.`,
  stillOpen: (ids) => `kanıtlanmadı: ${ids}`, notClosed: 'kapatılmadı', stillRuns: 'hâlâ sürüyor',
  shownThere: (url) => `Zaten açık olan pencerede gösteriliyor: ${url}`,
  tellOpen: (open, run) => `Ajana not: ${open ? 'sayfa açık' : 'ekranda pencere YOK, açıldı deme'}. Son mesajına kullanıcı için tek satır yaz: yukarıdaki adres${open ? '' : ' (elle açılacak)'} ve sonra yeniden görmek için "${bin} open${run ? ` ${run}` : ''}".`,
  serverEnds: 'Yerel sunucu 30 dakika kullanılmazsa kendiliğinden kapanır.',

  engineToInstall: (v, dir) => `motor Blood ${v}, yaklaşık 140 MB, ${dir} içine`,
  willChange: 'Şunlar değişecek:', nothingToChange: 'Her şey zaten kurulu.', changed: 'Değişenler:', undone: 'Geri alınanlar:', nothingToUndo: 'Geri alınacak bir şey yok.',
  addYes: 'Hiçbir şey yazılmadı. Yapmak için aynı komutu --yes ile çalıştır.',
  dryRun: 'Yalnız gösterim: hiçbir şey yazılmadı.',
  ask: 'Yapayım mı? [e/H] ',
  noAgents: 'Desteklenen bir kodlama ajanı bulunamadı. --agent claude,codex,cursor,gemini,qwen,opencode ile söyle.',
  backups: (dir) => `Eski dosyaların kopyası ${dir} içinde. Hepsini geri almak için: ${bin} setup --undo`,
  reminder: 'Şu üç satır ajanın bu aracı hatırlamasına yarar. Yalnız sen istersen projene yazılır:',
  reminderHow: (file) => `${file} dosyasına eklemek için: ${bin} setup --write-reminder`,
  restart: 'Değişikliği görmeleri için ajanları yeniden başlat.',

  allGood: 'Gereken her şey var.', fix: 'Çözüm', optional: 'isteğe bağlı',
  selftestGood: 'Ekili hataların hepsi yakalandı, sağlam ikizler geçti.', selftestBad: 'Deneme TUTMADI. Bu kurulumun hiçbir sonucuna güvenme.',

  engineCurrent: (v) => `Motor ${v}, denetlenmiş en yeni sürüm.`,
  engineNewer: (a, b) => `Daha yeni bir motor var: ${b}. Kullanılan: ${a}.`,
  engineSwitched: (a, b) => `Denemesi geçti, artık ${b} motoru kullanılıyor. Önceki ${a} kurulu kalıyor.`,
  engineKept: (a, b, why) => `Hâlâ ${a} motoru kullanılıyor. ${b} alınmadı: ${why}`,
  toolTooOld: (v, needs) => `${v} motoru var ama bu aracın ${needs} sürümünü istiyor. Önce aracı güncelle.`,
  unknownCommand: (c) => `"${c}" diye bir komut yok.`,
}
export const texts: Record<Lang, Text> = { en, tr }
