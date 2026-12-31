/**
 * The engine and the binding part explain themselves in English. Here their fixed sentences get their
 * Turkish form, so that a Turkish reader meets no half-English report. A sentence nobody foresaw stays as it is.
 */
import type { Exploration, Gate, GateCode, MapDoc } from '../contract.ts'
import type { Lang } from '../cli/text.ts'

const q = (ids: string[]) => ids.map((i) => `"${i}"`).join(', ')
/** What stands behind the first match in an English sentence, for the parts no code carries. */
const part = (text: string, pattern: RegExp) => pattern.exec(text)?.[1] ?? ''
const GATES: Record<GateCode, (g: Gate) => string> = {
  'map-json': (g) => `map.json hatalı: ${g.text.replace(/^map\.json: /, '')}`,
  compile: (g) => `map.blood derlenmiyor:\n${g.text.split('\n').slice(1).join('\n')}`,
  'engine-changed': (g) => `bu harita ${g.ids[0]} motoruyla derleniyordu, ${g.ids[1]} ile derlenmiyor. Kod hakkında bir şey söylemez.\n${g.text.split('\n').slice(1).join('\n')}`,
  'ids-differ': (g) => `map.json ile map.blood uyuşmuyor: ${g.text}`,
  'no-start': () => 'haritanın başlangıç durumu yok',
  crash: (g) => `harita çöktü${g.ids[0] ? `, "${g.ids[0]}" adımında` : ''}: ${part(g.text, /^the map crashed: (.*?)\.(?: It happened| ?$)/s) || g.text}`,
  'engine-mismatch': () => 'motor ile kit aynı durumları görmüyor; bir adım durumdan başka bir şeye mi bağlı?',
  'control-not-caught': () => 'bilerek yanlış yazılmış denetim kuralı yakalanmadı: bu haritada hiçbir şey değişmiyor',
  'allowed-example': (g) => /raises its alarm/.test(g.text) ? `${q(g.ids)} kuralı kendi izinli örneğinde alarm veriyor` : `${q(g.ids)} kuralının izinli örneği oynatılamıyor, ${part(g.text, /step (\d+)/)}. adım reddediliyor`,
  'fix-refuses-allowed': (g) => `onarım, ${q(g.ids)} kuralının izinli örneğini bozuyor. Onarım yalnız adımların sırasını değiştiriyorsa yeni sırayı allowedAfter olarak yaz`,
  stopped: () => 'deneme durduruldu', killed: () => 'deneme dışarıdan sonlandırıldı', memory: () => 'deneme bellek sınırına ulaştı',
  'state-limit': (g) => `deneme ${part(g.text, /limit of (\d+)/)} durumluk sınırında durdu`,
  'claim-wrong': (g) => `${q(g.ids)} kuralı aslında bozulabiliyor: ${part(g.text, /after all, (.*)\. Remove cannotBreak/s)}. cannotBreak alanını kaldır, bunu yasak örnek yap`,
  'claim-unproven': (g) => `${q(g.ids)} kuralının bozulup bozulamayacağı anlaşılamadı, harita bunun için fazla büyük`,
  'when-never-true': (g) => `${q(g.ids)} kuralının koşulu hiç oluşmadı`,
  'rule-cannot-fail': (g) => `${q(g.ids)} kuralının yasak örneği hiç alarm vermiyor, bütün önlemler ve varsayımlar kapalıyken bile`,
  'step-wrong-variant': (g) => `yanlış tarafa yazılmış adımlar: ${q(g.ids)}. "only" alanına bak`,
  'step-never-changes': (g) => `hiçbir şeyi değiştirmeyen adımlar: ${q(g.ids)}`,
  'silent-bound': (g) => `${q(g.ids)} bir artınca harita büyüyor ama hiçbir adım .Full demedi: sınır haritayı sessizce kesiyor`,
  'bound-check-cut': (g) => `${q(g.ids)} sınırının haritayı sessizce kesip kesmediği anlaşılamadı`,
  'stuck-check-empty': () => 'done() her durumda doğru, bu yüzden takılma denetimi bir şey söylemiyor',
  'stuck-at-bound': () => 'bitmemiş bazı işler yalnız dolmuş bir sınır yüzünden ilerleyemiyor; sınırı büyüt, yoksa işin takılıp takılmadığı anlaşılmaz',
}

/** Why an exploration ended as it did. */
export function reasonText(e: Exploration, lang: Lang): string | undefined {
  if (lang === 'en' || !e.reason) return e.reason
  if (e.reason === 'the run did not finish') return 'deneme bitmedi'
  const say = (list: Gate[]) => list.map((g) => GATES[g.code]?.(g) ?? g.text), gates = e.gates ?? []
  if (e.verdict !== 'POSSIBLE_BUG') return gates.length ? say(gates).join('; ') : e.reason
  const broken = e.rules.filter((r) => r.outcome === 'broken').map((r) => r.id), hopeless = e.recovery?.hopeless ?? 0
  return [
    ...(broken.length ? [`bozulan: ${q(broken)}`] : []),
    ...(e.stuck.count ? [`hiçbir şeyin olamadığı ${e.stuck.count} bitmemiş durum`] : hopeless ? [`işin bir daha bitemediği ${hopeless} durum`] : []),
    ...say(gates.filter((g) => ['stopped', 'killed', 'memory', 'state-limit'].includes(g.code))),
  ].join('; ') || e.reason
}

/** "id (label): 3 states, first after a, b": the steps are named by their labels, for every reader. */
export function fixLine(line: string, doc: MapDoc, lang: Lang): string {
  const m = /^(\S+) \((.*)\): (\d+) states?, first after (.*)$/s.exec(line)
  if (!m) return line
  const label = (id: string) => doc.steps.find((s) => s.id === id)?.label ?? id
  const way = m[4] === 'the start' ? null : m[4]!.split(', ').map(label).join(' > ')
  if (lang === 'tr') return `${label(m[1]!)}: ${m[3]} durumda, ilk olarak ${way ? `şunlardan sonra: ${way}` : 'en başta'}`
  return `${label(m[1]!)}: in ${m[3]} state${m[3] === '1' ? '' : 's'}, first ${way ? `after: ${way}` : 'at the start'}`
}

const NOTES: [RegExp, (...m: string[]) => string][] = [
  [/^the writes of the code were not compared with the map$/, () => 'kodun yazdıkları haritayla karşılaştırılmadı'],
  [/^one request at a time: (\w+), (.+)$/, (o, n) => `istekler tek tek: ${{ match: 'uyuyor', difference: 'uymuyor', incomplete: 'yarım kaldı', invalid: 'karşılaştırılamadı' }[o!] ?? o}, ${n}`],
  [/^neighbouring steps of different requests: (.+)$/, (n) => `farklı isteklerin yan yana gelen adımları: ${n}`],
  [/^path to (\S+): the real code goes there$/, (r) => `${r} kuralını bozan yol: gerçek kod da oradan gidiyor`],
  [/^path to (\S+): (\d+) of (\d+) steps walked(?:, (.*))?$/, (r, a, b, why) => `${r} kuralını bozan yol: ${b} adımın ${a} tanesi izlendi${why ? ` (${why})` : ''}`],
  [/^done by hand in the driver: (.+)$/, (l) => `sürücüde elle yapılanlar: ${l}`],
  [/^(\d+) transition\(s\) not driven: (.+)$/, (n, why) => `oynatılmayan ${n} geçiş: ${REASONS[why!] ?? why}`],
  [/^(\d+) step\(s\) lie past the edge of the map and were not tried$/, (n) => `haritanın sınırında kalan ${n} adım denenmedi`],
  [/^(\d+) transition\(s\) of the map did not occur with one request at a time$/, (n) => `haritanın ${n} geçişi, istekler tek tek gelince hiç olmadı`],
  [/^(\d+) step\(s\) with several allowed results did not show all of them$/, (n) => `birden çok sonuca izin verilen ${n} adımda sonuçların hepsi görülmedi`],
  [/^(\d+) step\(s\) could not be reached in the code$/, (n) => `kodda ulaşılamayan ${n} adım var`],
  [/^not compared: (.+)$/, (l) => `karşılaştırılmayanlar: ${l}`], [/^not driven: (.+)$/, (l) => `oynatılmayanlar: ${l}`],
  [/^"(.+)" was not made in (\d+) state\(s\), because its "when" does not hold there$/, (c, n) => `"${c}" ${n} durumda çağrılmadı, "when" koşulu orada tutmuyor`],
  [/^not bound for overlap: some step, pair or bug path was not walked$/, () => 'çakışma için bağlanmış sayılmaz: izlenmeyen bir adım, adım çifti ya da hata yolu var'],
  [/^a deliberately wrong record was not noticed$/, () => 'bilerek bozulan kayıt fark edilmedi'], [/^nothing could be driven$/, () => 'hiçbir adım oynatılamadı'],
  [/^not reached in the time given$/, () => 'verilen sürede sıra gelmedi'],
  [/^the map refuses "(.+)" here; in the code: (.+)$/, (s, w) => `harita burada "${s}" adımını reddediyor; kodda: ${REASONS[w!] ?? w}`],
  [/^time limit reached$/, () => 'süre doldu'], [/^no fixed code was given$/, () => 'onarılmış kod verilmedi'],
  [/^a run on the old code did not get far enough to judge the rule$/, () => 'eski kodla yapılan deneme, kurala bakacak kadar ilerleyemedi'],
  [/^repeats on the old code gave different results$/, () => 'eski kod her tekrarda aynı sonucu vermedi'],
  [/^the rule breaks even with one request at a time.*$/, () => 'kural istekler tek tek gelince de bozuluyor, demek ki neden çakışma değil'],
  [/^the old code passes too:.*$/, () => 'eski kod da geçiyor: bu bir şeyin bozulmadığını gösterir, bir hatanın düzeldiğini değil'],
  [/^the rule still breaks on the fixed code$/, () => 'kural onarılmış kodda da bozuluyor'],
  [/^the run on the fixed code did not get far enough to judge the rule$/, () => 'onarılmış kodla yapılan deneme, kurala bakacak kadar ilerleyemedi'],
  [/^repeats on the fixed code gave different results$/, () => 'onarılmış kod her tekrarda aynı sonucu vermedi'],
  [/^the rule holds at the named point but breaks when.*$/, () => 'kural söylenen yerde tutuyor ama ilk istek başka bir yerde bekletilince bozuluyor'],
  [/^the fixed code could not be judged with the first request held elsewhere$/, () => 'ilk istek başka bir yerde bekletilince onarılmış koda bakılamadı'],
  [/^red on the old code only when the requests overlap, green on the fixed code$/, () => 'eski kod yalnız istekler çakışınca bozuluyor, onarılmış kod bozulmuyor'],
]
const REASONS: Record<string, string> = {
  'not reached in the time given': 'verilen sürede sıra gelmedi', 'the walk did not get there in several tries': 'birkaç denemede oraya varılamadı', 'no request stands at this part (seen, nothing to drive)': 'o noktada bekleyen istek yok (görüldü, oynatacak bir şey yok)', 'the map assumes that this death does not happen': 'harita bu ölümün olmadığını varsayıyor',
  'step is skipped by the settings': 'ayarlarda atlanmış', 'step has nothing to do in the code': 'kodda karşılığı yok',
  'step is done by hand, so the code cannot refuse it': 'elle yapılıyor, kod reddedemez', 'request is not started here ("when" in the settings)': 'istek burada başlatılmıyor (ayarlardaki "when")',
  'only reachable through a step that is not driven': 'yalnız oynatılmayan bir adımdan sonra ulaşılıyor', 'the code and the map differ here': 'kod ile harita burada uymuyor',
  'another result that the map allows as well did not show up': 'haritanın izin verdiği öteki sonuç görülmedi',
}
/** One sentence of the binding part, or several joined by "; ". */
export function noteText(text: string, lang: Lang): string {
  if (lang === 'en') return text
  const one = (s: string) => { for (const [pattern, say] of NOTES) { const m = pattern.exec(s); if (m) return say(...m.slice(1) as string[]) } return s }
  const whole = one(text)
  return whole !== text ? whole : text.split('; ').map(one).join('; ')
}
