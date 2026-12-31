/** Words of the test scenarios in both languages. Steps, rules and harm come from the map, in the map's language. */
import type { Lang } from '../cli/text.ts'

const en = {
  then: ' → ', noLonger: (s: string) => `${s} (too late or a second time)`,
  askRefused: (s: string) => `What should the user or the caller see when "${s}" comes at this point? No rule says it.`,
  askEnd: 'What should be seen after this order? No rule says it.',
  breaks: (harm: string) => `On the map this order breaks the rule.${harm ? ` ${harm}` : ''}`,
  fault: (s: string) => `Something goes wrong on the way: ${s}.`,
  repeat: (s: string) => `The same step comes twice: ${s}.`,
  late: (s: string, after: string) => `"${s}" was possible a moment earlier; "${after}" came first.`,
  normal: 'An ordinary order that no scenario before this one covers.',
  unclear: 'The map allows more than one result on the way, so the test may take another turn.',
  severity: { high: 'high', medium: 'medium', low: 'low' },
  columns: ['No', 'Severity', 'Steps', 'Expected', 'Why'], decide: 'Decide',
  language: 'en', feature: 'Feature', scenario: 'Scenario', given: 'Given', when: 'When', thenWord: 'Then', and: 'And', atStart: 'nothing has happened yet', tried: (s: string) => `${s} (tried at this point)`,
  level: { step: 'every step', pair: 'every two steps in a row', triple: 'every three steps in a row' },
  coverage: (n: number, covered: number, targets: number, level: string) => `${n} ${n === 1 ? 'scenario' : 'scenarios'}. Aim: ${level}. Covered: ${covered} of ${targets} targets.`,
  uncovered: (n: number, some: string) => `Not covered: ${n}, for example ${some}.`,
  afterBreak: (n: number) => `${n} more orders are possible only after a rule is broken; no scenario goes there.`,
  neverPossible: (s: string) => `Never possible on this map, so not tested: ${s}.`,
  onlyOrder: 'Only the order of steps is varied. Input values and the environment (limits, rights, outages) are not.',
  notCovered: (s: string) => `The map itself leaves out: ${s}`,
}
export type ScenarioWords = typeof en

const tr: ScenarioWords = {
  then: ' → ', noLonger: (s) => `${s} (geç kalmış ya da ikinci kez)`,
  askRefused: (s) => `"${s}" tam bu noktada gelirse kullanıcı ya da çağıran ne görmeli? Hiçbir kural söylemiyor.`,
  askEnd: 'Bu sıranın sonunda ne görülmeli? Hiçbir kural söylemiyor.',
  breaks: (harm) => `Haritada bu sıra kuralı bozuyor.${harm ? ` ${harm}` : ''}`,
  fault: (s) => `Yolda bir şey ters gidiyor: ${s}.`,
  repeat: (s) => `Aynı adım iki kez geliyor: ${s}.`,
  late: (s, after) => `"${s}" bir an önce mümkündü; önce "${after}" oldu.`,
  normal: 'Önceki senaryoların denemediği olağan bir sıra.',
  unclear: 'Harita yolda birden çok sonuca izin veriyor, test başka yöne sapabilir.',
  severity: { high: 'yüksek', medium: 'orta', low: 'düşük' },
  columns: ['No', 'Önem', 'Adımlar', 'Beklenen', 'Neden'], decide: 'Karar gerekiyor',
  language: 'tr', feature: 'Özellik', scenario: 'Senaryo', given: 'Diyelim ki', when: 'Eğer ki', thenWord: 'O zaman', and: 'Ve', atStart: 'henüz hiçbir şey olmadı', tried: (s) => `${s} (bu noktada denenir)`,
  level: { step: 'her adım', pair: 'art arda gelen her iki adım', triple: 'art arda gelen her üç adım' },
  coverage: (n, covered, targets, level) => `${n} senaryo. Amaç: ${level}. Kapsanan: ${targets} hedefin ${covered} tanesi.`,
  uncovered: (n, some) => `Kapsanmayan: ${n}, örneğin ${some}.`,
  afterBreak: (n) => `${n} sıra daha ancak bir kural bozulduktan sonra mümkün; hiçbir senaryo oraya gitmiyor.`,
  neverPossible: (s) => `Bu haritada hiç olamıyor, o yüzden denenmiyor: ${s}.`,
  onlyOrder: 'Yalnız adımların sırası değiştirildi. Girilen değerler ve ortam (sınırlar, yetki, kesinti) denenmedi.',
  notCovered: (s) => `Haritanın kendisinin dışarıda bıraktıkları: ${s}`,
}
export const scenarioWords: Record<Lang, ScenarioWords> = { en, tr }
