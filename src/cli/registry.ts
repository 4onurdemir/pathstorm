/** The list of commands: what each takes, for the command line, its help and the MCP server. */
import { fileURLToPath } from 'node:url'
import { product } from '../product.ts'
import * as c from './commands.ts'
import * as i from './install.ts'
import { example } from './example.ts'
import { guideTo, holdsGuide } from './tools.ts'
import { HOLDS_HELP, LINES } from '../holds/index.ts'
import { example as answersExample } from './needed.ts'
import { BIND_HELP, PROVE_HELP } from './realCode.ts'
import { WORK_HELP } from '../report/work.ts'
import type { Lang } from './text.ts'

type Flag = { type: 'string' | 'boolean'; value?: string; en: string; tr: string }
export type Command = {
  /** Names of the words after the command, in order. */
  takes: string[]
  flags: Record<string, Flag>
  en: string; tr: string
  /** More for --help, the same in both languages. */
  more?: string
  /** All further words go here as they are. */
  rest?: string
  /** Offered to agents over MCP. `slow` ones answer after a while with a job number. */
  mcp?: { slow?: boolean; readOnly?: boolean }
  run(ctx: c.Ctx, args: c.Args): Promise<c.Outcome>
}
const driversDir = fileURLToPath(new URL('../bind/drivers', import.meta.url))
const text = (value: string, en: string, tr: string): Flag => ({ type: 'string', value, en, tr })
const yes = (en: string, tr: string): Flag => ({ type: 'boolean', en, tr })
const show = (v: unknown) => JSON.stringify(v, null, 2)
const RUN = text('<run>', 'which run; may be left out only while one fits', 'hangi deneme; yalnız tek uyan varken yazılmayabilir')

export const COMMANDS: Record<string, Command> = {
  holds: {
    takes: ['settings'], en: 'Did the fix hold? Runs your test on the old and the new code: the order that broke it, then its neighbours. Needs no map.', tr: 'Düzeltme tuttu mu? Testini eski ve yeni kodda koşar: önce hatayı çıkaran sıra, sonra komşu sıralar. TUTTU, TUTMADI ya da BİLMİYORUM der, denenmeyenleri yazar. Harita istemez.',
    flags: {
      init: text('<language>', 'write a test and its settings to start from: php, typescript or python', 'başlangıç için bir test ve ayar dosyası yazar: php, typescript ya da python'),
      only: text('a,b', 'only these orders; never HELD', 'yalnız bu sıralar, üstlerinde çalışırken; sonuç o zaman hiçbir zaman TUTTU olmaz'),
    },
    more: `The settings file, paths from the project folder:\n${show(HOLDS_HELP)}\n\nThe command runs once per order and repeat, in the folder of the code under test, with:\nPATHSTORM_CASE      id of the order to play\nPATHSTORM_CALM      "1": the same work without the disturbance; the control run\nPATHSTORM_EVIDENCE  file to append one line per event to\nPATHSTORM_TMP       an empty folder of this run\nPATHSTORM_OLD       only for "leftover": folder of the old code, to leave a record with\nIt ends red when the rule is broken, green when it holds.\n\nLines of evidence:\n${LINES}\n\nHow to write the test: ${holdsGuide}`, mcp: { slow: true }, run: c.holds,
  },
  setup: {
    takes: [], en: 'Connect the coding agents on this computer and install the engine. Shows every change first.', tr: 'Bu bilgisayardaki kodlama ajanlarını bağlar ve motoru kurar. Her değişikliği önce gösterir.',
    flags: {
      language: text('<code>', 'the language of everything a person reads, for example en or tr; needed the first time, and only the user can say it', 'insanın okuyacağı her şeyin dili, örneğin tr ya da en; ilk seferde gerekli, yalnız kullanıcı söyleyebilir'),
      agent: text('a,b', 'only these: claude, codex, cursor, gemini, qwen, opencode', 'yalnız bunlar: claude, codex, cursor, gemini, qwen, opencode'),
      'dry-run': yes('show the changes, write nothing', 'değişiklikleri göster, hiçbir şey yazma'), yes: yes('write without asking at the terminal; does not cover the reminder', 'terminalde sormadan yaz; hatırlatmayı kapsamaz'),
      undo: yes('take back everything setup did', 'setup ne yaptıysa geri al'), 'write-reminder': yes('also write the three lines into the agent file of this project; only if the user said yes to them', 'üç satırı bu projenin ajan dosyasına da yaz; yalnız kullanıcı kabul ettiyse'),
      'no-engine': yes('do not install the engine now', 'motoru şimdi kurma'),
    }, run: i.setup,
  },
  language: {
    takes: ['code'], en: 'Show the language of maps and reports, or change it: language tr.', tr: 'Haritaların ve raporların dilini gösterir ya da değiştirir: language tr.',
    flags: { 'this-project': yes('change it for this project only', 'yalnız bu proje için değiştir') }, mcp: {}, run: i.language,
  },
  example: {
    takes: ['example'], en: 'Put an example into this project, code included, and explore it. Without a name: list them.', tr: 'Bir örneği koduyla birlikte bu projeye koyar ve dener. Ad yazılmazsa örnekleri listeler; boş klasörde file-upload.',
    flags: {
      proof: yes('also show the bugs in the real code; needs MySQL, downloads mysql2', 'hataları gerçek kodda da göster; MySQL ister, mysql2 paketini geçici klasöre indirir'),
      yes: yes('the user agreed to that download', 'kullanıcı bu indirmeyi kabul etti'),
    }, mcp: { slow: true }, run: example,
  },
  doctor: { takes: [], en: 'Find what is missing here and print the command that repairs it.', tr: 'Eksikleri bulur, düzelten komutu yazar.', flags: { install: yes('install the engine if it is missing', 'motor yoksa kur'), online: yes('also look for a newer engine; uses the network', 'daha yeni bir motor var mı diye de bak; ağı kullanır') }, mcp: { readOnly: true }, run: i.doctor },
  update: { takes: [], en: 'Look for a newer engine that passed the project\'s checks, install it beside the old one, test it, and switch only if the test passes.', tr: 'Projenin denetimlerinden geçmiş daha yeni bir motor arar, eskisinin yanına kurar, dener ve yalnız deneme geçerse ona geçer.', flags: { check: yes('only say whether there is one', 'yalnız var mı söyle') }, run: i.update },
  selftest: { takes: [], en: 'Explore maps with known answers: planted faults must be caught, sound twins must pass.', tr: 'Cevabı bilinen haritaları dener: ekili hatalar yakalanmalı, sağlam ikizler geçmeli.', flags: {}, mcp: { slow: true, readOnly: true }, run: i.selftest },
  needed: {
    takes: [], en: 'Before you make a map of a design or of code: is one needed? Without answers it prints the fixed questions, with answers it decides by fixed rules.', tr: 'Bir tasarımın ya da kodun haritasını çıkarmadan önce: harita lazım mı? Cevapsız çağrılınca soruları yazar, cevaplarla sabit kurallara göre karar verir.',
    flags: { answers: text('<file|->', 'JSON file with the answers, or - for standard input', 'cevapların JSON dosyası, ya da standart girdi için -') }, more: show(answersExample), mcp: { readOnly: true }, run: c.needed,
  },
  new: { takes: ['map'], en: 'Make a map folder from the template.', tr: 'Hazır kalıptan bir harita klasörü açar.', flags: {}, mcp: {}, run: c.newMap },
  check: { takes: ['map'], en: 'Compile the map and play the allowed and forbidden example of each rule. Looks for no bug.', tr: 'Haritayı derler, her kuralın izinli ve yasak örneğini oynatır. Hata aramaz.', flags: {}, mcp: { slow: true, readOnly: true }, run: c.check },
  propose: { takes: ['map'], en: 'Print the one short message for the user. Then wait for the answer.', tr: 'Kullanıcıya gidecek tek kısa mesajı yazar. Sonra cevap beklenir.', flags: {}, mcp: { slow: true }, run: c.propose },
  approve: {
    takes: ['map'], en: 'Record the user\'s own words. One ok covers the work until its final report. The tool cannot check who typed the reply.', tr: 'Kullanıcının kendi sözünü kaydeder. Bir "tamam", son rapora kadar işin tamamını kapsar. Cevabı kimin yazdığını araç denetleyemez.',
    flags: {
      reply: text('"<words>"', 'exactly what the user wrote', 'kullanıcının yazdığının aynısı'),
      message: text('<name>', 'the message the user answered, as propose named it; needed once this work has had more than one message', 'kullanıcının cevapladığı mesajın propose çıktısındaki adı; bu işte birden çok mesaj gönderildiyse gerekli'),
      'relayed-by': text('<who>', 'who passed the words on, if the user did not type them to you; shown in the report', 'sözü sana kullanıcı yazmadıysa kimin aktardığı; raporda görünür'),
    }, mcp: {}, run: c.approveMap,
  },
  explore: {
    takes: ['map'], en: 'Try every order of steps. Needs the user\'s ok, or --draft for a small doubt of your own.', tr: 'Bütün yolları dener. Kullanıcının "tamam"ı gerekir; kendi küçük şüphen için --draft yeter.',
    flags: { draft: yes('no ok needed; only with "stakes": "low" in map.json; never clean or proved', 'kullanıcının "tamam"ı olmadan; yalnız map.json içinde "stakes": "low" varsa; sonucu temiz, kanıtlanmış ya da son sayılmaz'), fix: text('a,b', 'planned safeguards that make up the fix; default: all', 'onarımı oluşturan planlı önlemler; verilmezse hepsi'), 'max-states': text('<n>', 'stop after so many states; the result is then partial', 'bu kadar durumdan sonra dur; sonuç o zaman yarımdır'), pick: yes('a draft of any stakes, no ok needed, only to pick orders for "holds"', 'kullanıcının "tamam"ı olmadan, zarar ne olursa olsun, yalnız "holds" için sıra seçen taslak; kod hakkında hiçbir şey kanıtlamaz'), quick: yes('no safeguard tests', 'önlemleri ve varsayımları tek tek kapatma') }, mcp: { slow: true }, run: c.explore,
  },
  scenarios: {
    takes: ['map'], en: 'Orders that break a rule, today or without a protection, and moments no rule decides. For the agent. Needs the user\'s ok or a draft.', tr: 'Motorun buldukları, ajana: kural bozan sıralar, bir önlem yoksa bozan sıralar, hiçbir kuralın karar vermediği anlar. Kullanıcının "tamam"ı gerekir.',
    flags: {
      level: text('step|pair|triple', 'cover one (default), two or three steps in a row', 'her adımı (verilmezse bu), art arda her iki ya da her üç adımı kapsa'),
      count: text('<n>', 'at most so many in each part (default 10), or scenarios in all', 'her bölümde en çok bu kadar (verilmezse 10); öteki biçimlerde yalnız en değerli n senaryo'),
      format: text('brief|table|csv|gherkin|json', 'default: brief; the others write whole scenarios', 'verilmezse brief; ötekiler her sırayı tam bir senaryo olarak yazar, json her satıra bir tane'),
      rule: text('<id>', 'brief form: only orders that break this rule, or "stuck"', 'kısa biçimde: yalnız bu kuralı ya da "stuck" kuralını bozan sıralar'),
    }, mcp: { slow: true, readOnly: true }, run: c.scenarios,
  },
  questions: {
    takes: ['map'], en: 'Decisions nobody has made yet, as questions for the user, most harm first. Needs the user\'s ok.', tr: 'Henüz verilmemiş kararlar, kullanıcıya soru olarak, önce en çok zarar getiren. Kullanıcının "tamam"ı gerekir.',
    flags: { count: text('<n>', 'at most so many questions; default 7', 'en çok bu kadar soru; verilmezse 7') }, mcp: { slow: true, readOnly: true }, run: c.openQuestions,
  },
  tests: {
    takes: ['map'], en: 'Test recipes for scenarios. You write the test, then testcheck.', tr: 'Her senaryo için test tarifi: dosya ve satırıyla adımlar, isteklerin nerede çakıştığı ve orada nasıl tutulacağı, kırmızının ne zaman sayılacağı. Testi sen yazarsın, sonra testcheck çalıştırırsın.',
    flags: {
      scenario: text('a,b', 'ids from "scenarios"', '"scenarios" komutunun verdiği numaralarla bu senaryolar'),
      top: text('<n>', 'default: 5', 'ilk n tanesi; verilmezse 5'),
      level: text('step|pair|triple', 'level of the ids; default: step', 'numaraların ait olduğu düzey; verilmezse step'),
      run: yes('run them on the real code now, with bind.json', 'tarif yerine senaryoları bind.json içindeki sürücü ve "stepped" ile hemen gerçek kodda koş'),
      config: text('<file>', 'another settings file', 'bind.json yerine başka bir ayar dosyası'),
    }, mcp: { slow: true }, run: c.tests,
  },
  testcheck: {
    takes: ['map'], en: 'Run a test written from a recipe, repeated, and say whether it is red for the right reason.', tr: 'Tarife göre yazdığın testi koşar ve sonucun ne ifade ettiğini söyler: doğru nedenle kırmızı, başka nedenle kırmızı, kurulamadı, kararsız, yeşil ya da kesin değil.',
    flags: {
      scenario: text('<id>', 'its scenario', 'testin senaryosu'),
      command: text('"<command>"', 'runs only this test', 'yalnız bu testi koşan, projenin kendi komutu'),
      old: text('<folder|commit>', 'code with the bug; default: this project', 'hatalı kod; verilmezse projenin şu anki hali'),
      fixed: text('<folder|commit>', 'the repaired code', 'onarılmış kod'),
      carry: text('a,b', 'files to put over a commit', 'commit\'in üstüne konacak dosya ve klasörler: test, vendor, node_modules'),
      repeats: text('<n>', 'default: 3', 'her taraftaki koşu sayısı; verilmezse 3, en az 2'),
      timeout: text('<seconds>', 'per run; default: 120', 'bir koşu için saniye; verilmezse 120'),
    }, mcp: { slow: true }, run: c.testcheck,
  },
  bind: {
    takes: ['map'], en: 'Compare the map with the real code. Reads bind.json from the map folder.', tr: 'Haritayı gerçek kodla karşılaştırır. Harita klasöründeki bind.json dosyasını okur.',
    flags: {
      config: text('<file>', 'another settings file', 'başka bir ayar dosyası'), run: RUN,
      quick: yes('only findings and --steps', 'karşılaştırma değil, hızlı bakış: yalnız bulgular ve --steps; çıkış kodu hiçbir zaman 0 olmaz'),
      steps: text('a,b', 'for --quick', '--quick ile: haritanın değişen adımları'),
    },
    more: `Driver loops for PHP, Python and TypeScript, to copy next to your own driver: ${driversDir}\n\nbind.json, paths from the project folder. ${guideTo('binding')} explains every field and how to write the driver:\n${show(BIND_HELP)}`, mcp: { slow: true }, run: c.bind,
  },
  prove: {
    takes: ['finding'], en: 'Three runs on the real code: old overlapping, old one at a time, fixed overlapping. Reads prove.<finding>.json from the map folder.', tr: 'Gerçek kodda üç koşu: eski kod çakışan, eski kod tek tek, onarımlı kod çakışan. Harita klasöründeki prove.<bulgu>.json dosyasını okur.',
    flags: { config: text('<file>', 'another settings file', 'başka bir ayar dosyası'), run: RUN }, more: `prove.F1.json, paths from the project folder; leave "fixed" out while there is no fix:\n${show(PROVE_HELP)}`, mcp: { slow: true }, run: c.prove,
  },
  report: {
    takes: ['run'], en: 'The report of a run.', tr: 'Bir denemenin raporu.',
    flags: {
      html: text('<file>', 'write one HTML file instead', 'yerine tek bir HTML dosyası yaz'), words: text('<file|->', 'add your own words: {"findings":[{"id","summary","actual","expected","harm","status","origin","fix"}],"pendingDecisions":[]}', 'kendi sözlerini ekle: {"findings":[{"id","summary","actual","expected","harm","status","origin","fix"}],"pendingDecisions":[]}'),
      work: text('<file|->', 'your summary, the list the user reads first; section 6 of the skill has its form', 'işin özeti, kullanıcının ilk gördüğü liste; biçimi aşağıda. Her yol haritada oynatılıp denetlenir'),
      final: yes('ends the work the user agreed to; a map changed later needs a new ok', 'kullanıcının "tamam" dediği iş burada biter; sonradan değişen harita yeni bir "tamam" ister'),
    }, more: `--work, for example:\n${show(WORK_HELP)}\nkind: scenarios, debug (the title is the symptom), design, audit. known: new, known, has-test, unknown. status: possible, confirmed, found-in-design, idea. A row without path and without finding is shown as not tried on the map. Also possible: "questions" (texts that wait for an answer), "sections" ([{"id","title","run"}]) with "section" on a row, and "run" on a row that comes from another run. The user's decisions are in the report: plan, known, no.`, mcp: {}, run: c.report,
  },
  open: {
    takes: ['run'], en: 'Show runs in a window of their own, served from this computer only. Once, at the end; an open window is used again.', tr: 'Denemeleri kendi penceresinde gösterir; yalnız bu bilgisayardan sunulur. İş bitince bir kez; açık pencere varsa o kullanılır.',
    flags: { 'no-window': yes('only print the address', 'yalnız adresi yaz'), foreground: yes('serve until stopped, open nothing', 'durdurulana kadar sun, pencere açma') }, mcp: {}, run: i.openPage,
  },
  blood: {
    takes: [], rest: 'words', flags: {}, en: 'The language documents of the engine in use: blood guide <topic>, blood guide list, blood show <symbol>, blood map <namespace>.', tr: 'Kullanılan motorun dil belgeleri: blood guide <konu>, blood guide list, blood show <ad>, blood map <ad alanı>.',
    mcp: { readOnly: true }, run: i.blood,
  },
  mcp: { takes: [], en: 'Serve these commands as MCP tools on standard input and output.', tr: 'Bu komutları MCP aracı olarak standart girdi ve çıktıdan sunar.', flags: {}, run: async (ctx) => (await import('../mcp/server.ts')).serveStdio(ctx) },
}

const EXITS: Record<Lang, string> = {
  en: 'Exit codes: 0 fine, 1 a problem was found, 2 wrong use, 3 the user has not agreed, 4 partial, undecided, or a draft that found nothing, 5 broken map, 6 something is missing here.',
  tr: 'Çıkış kodları: 0 sorun yok, 1 bir sorun bulundu, 2 yanlış kullanım, 3 kullanıcı tamam demedi, 4 yarım, kararsız ya da bir şey bulmayan taslak, 5 harita bozuk, 6 burada bir şey eksik.',
}
const FIRST = ['holds', 'open', 'setup', 'language', 'doctor', 'update']
const MAPS: Record<Lang, string> = { en: 'For maps, mostly of a design without code:', tr: 'Haritalar için, çoğunlukla kodu olmayan bir tasarımda:' }
export function overview(lang: Lang): string {
  const width = Math.max(...Object.keys(COMMANDS).map((k) => k.length)) + 2
  const row = (k: string) => `  ${k.padEnd(width)}${COMMANDS[k]![lang]}`
  return [`${product.bin} <command> [--json] [--lang en|tr] [--help]`, '', ...FIRST.map(row), '', MAPS[lang], ...Object.keys(COMMANDS).filter((k) => !FIRST.includes(k)).map(row), '', EXITS[lang]].join('\n')
}
export function helpFor(name: string, lang: Lang): string {
  const k = COMMANDS[name]!, flags = Object.entries(k.flags)
  return [
    `${product.bin} ${name}${k.takes.map((t) => ` ${t === 'finding' || name === 'new' ? `<${t}>` : `[${t}]`}`).join('')}${k.rest ? ' ...' : `${flags.map(([f, v]) => ` [--${f}${v.value ? ` ${v.value}` : ''}]`).join('')} [--json] [--lang en|tr]`}`,
    '', k[lang], ...(flags.length ? ['', ...flags.map(([f, v]) => `  --${f}: ${v[lang]}`)] : []), ...(k.more ? ['', k.more] : []), '', EXITS[lang],
  ].join('\n')
}
