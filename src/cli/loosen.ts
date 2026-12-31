/** What changed between the map the user agreed to and the map now. Computed, never asked. */
import type { MapDoc } from '../contract.ts'
import { bare, functionsIn, outsideOf, rulesIn, sameRule, wholeFunction } from './bloodSource.ts'
import type { Lang } from './text.ts'

type Code = 'rule-gone' | 'rule-text' | 'rule-when' | 'rule-code' | 'rule-cannot-break' | 'rule-new' | 'rule-example' | 'step-gone' | 'steps-merged' | 'step-off' | 'step-only-after' | 'step-only-before' | 'rule-allowed-after' | 'step-new' | 'step-code'
  | 'bound-lower' | 'bound-higher' | 'bound-new' | 'bound-gone' | 'assumption-new' | 'assumption-text' | 'assumption-gone'
  | 'safeguard-new' | 'safeguard-planned' | 'safeguard-real' | 'safeguard-gone' | 'not-covered' | 'done-code' | 'code'
/**
 * `loose`: weaker than agreed. `rule`: a rule reads differently; only a person can say whether it is weaker, so it is
 * treated as if it were. `other`: corrections and additions, which the agent may make.
 */
export type MapChange = { code: Code; weight: 'loose' | 'rule' | 'other'; id: string; from?: string; to?: string
  /** The user has seen the rule in its new form and said ok. */
  shown?: boolean }
export type Snapshot = { doc: MapDoc; source: string }
type Guard = MapDoc['safeguards'][number] & { planned?: boolean }

/** The map without places in the code: equal text means the map says the same as before. */
export function meaningOf(s: Snapshot): string {
  const doc = JSON.parse(JSON.stringify(s.doc)) as MapDoc
  // Only decides whether a draft is allowed, and draft.ts remembers a "high" by itself.
  delete doc.stakes
  for (const list of [doc.steps, doc.safeguards]) for (const item of list) item.refs = []
  for (const rule of doc.rules) for (const src of rule.source) delete src.ref
  return `${JSON.stringify(doc)}\n${bare(s.source)}`
}

/** `real` tells whether a place in the code exists; a safeguard without one is only claimed. */
export function changesBetween(before: Snapshot, now: Snapshot, real: (r: { file: string; line: number }) => boolean): MapChange[] {
  const out: MapChange[] = [], a = before.doc, b = now.doc
  const add = (code: Code, weight: MapChange['weight'], id: string, from?: unknown, to?: unknown) =>
    out.push({ code, weight, id, ...(from === undefined ? {} : { from: String(from) }), ...(to === undefined ? {} : { to: String(to) }) })
  const pairs = <T extends { id: string }>(x: T[], y: T[]) => x.map((one) => [one, y.find((o) => o.id === one.id)] as const)
  const fresh = <T extends { id: string }>(x: T[], y: T[]) => y.filter((one) => !x.some((o) => o.id === one.id))

  const oldRules = rulesIn(before.source), newRules = rulesIn(now.source)
  for (const [old, rule] of pairs(a.rules, b.rules)) {
    if (!rule) { add('rule-gone', 'loose', old.id, old.text); continue }
    if (rule.text !== old.text) add('rule-text', 'rule', old.id, old.text, rule.text)
    if ((rule.when ?? '') !== (old.when ?? '')) add('rule-when', old.when === undefined ? 'loose' : 'rule', old.id, old.when ?? '-', rule.when ?? '-')
    const x = oldRules.get(old.id), y = newRules.get(old.id)
    if (x && y ? !sameRule(x, y) : true) add('rule-code', 'rule', old.id)
    // Declared unbreakable, a rule is no longer asked to raise an alarm.
    if (rule.cannotBreak !== undefined && old.cannotBreak === undefined) add('rule-cannot-break', 'loose', old.id, undefined, rule.cannotBreak)
    else if (rule.forbidden.join() !== old.forbidden.join()) add('rule-example', 'other', old.id, old.forbidden.join(', '), rule.forbidden.join(', '))
  }
  for (const [old, rule] of pairs(a.rules, b.rules)) if (rule?.allowedAfter && (rule.allowedAfter.join() !== old.allowedAfter?.join())) add('rule-allowed-after', 'other', old.id, undefined, rule.allowedAfter.join(', '))
  for (const rule of fresh(a.rules, b.rules)) add('rule-new', 'other', rule.id, undefined, rule.text)

  const place = (s: MapDoc['steps'][number]) => s.refs.map((r) => `${r.file}:${r.line}`)
  const gone = a.steps.filter((s) => !b.steps.some((o) => o.id === s.id)), added = fresh(a.steps, b.steps)
  for (const step of gone) {
    // A step that had the same place all along (the same code run by another actor) took nothing over.
    const had = (s: MapDoc['steps'][number]) => { const was = a.steps.find((o) => o.id === s.id); return was ? place(was) : [] }
    const heirs = b.steps.filter((s) => place(step).some((p) => place(s).includes(p) && !had(s).includes(p)))
    // Split into finer steps: nothing was lost. Its place in a step that was there before, or shared with another lost step: merged.
    if (heirs.length > 1 && heirs.every((h) => added.includes(h))) add('code', 'other', step.id)
    else if (heirs.length > 0 && (!added.includes(heirs[0]!) || gone.some((g) => g !== step && place(g).some((p) => place(heirs[0]!).includes(p))))) add('steps-merged', 'loose', step.id, undefined, heirs[0]!.id)
    else add('step-gone', 'loose', step.id, step.label)
  }
  for (const step of added) add('step-new', 'other', step.id, undefined, step.label)
  for (const [old, step] of pairs(a.steps, b.steps)) {
    if (!step || step.only === old.only) continue
    // Said to come only with the fix, a step is no longer taken in the code as it is.
    if (step.only === 'after') add('step-only-after', 'loose', old.id, old.label)
    else if (step.only === 'before') add('step-only-before', 'other', old.id, old.label)
  }
  for (const [old, step] of pairs(a.steps, b.steps)) if (step?.offReason && !old.offReason) add('step-off', 'loose', old.id, undefined, step.offReason)
  for (const [old, bound] of pairs(a.bounds, b.bounds)) {
    if (!bound) add('bound-gone', 'other', old.id, old.value)
    else if (bound.value < old.value) add('bound-lower', 'loose', old.id, old.value, bound.value)
    else if (bound.value > old.value) add('bound-higher', 'other', old.id, old.value, bound.value)
  }
  for (const bound of fresh(a.bounds, b.bounds)) add('bound-new', 'other', bound.id, undefined, bound.value)
  for (const one of fresh(a.assumptions, b.assumptions)) add('assumption-new', 'loose', one.id, undefined, one.text)
  for (const [old, one] of pairs(a.assumptions, b.assumptions)) {
    if (!one) add('assumption-gone', 'other', old.id, old.text)
    else if (one.text !== old.text) add('assumption-text', 'loose', old.id, old.text, one.text)
  }
  const claimed = (g: Guard) => g.refs.length === 0 || !g.refs.some(real)
  for (const g of fresh(a.safeguards, b.safeguards) as Guard[]) {
    if (g.planned) add('safeguard-planned', 'other', g.id, undefined, g.label)
    else add('safeguard-new', claimed(g) ? 'loose' : 'other', g.id, undefined, g.label)
  }
  for (const [old, g] of pairs(a.safeguards as Guard[], b.safeguards as Guard[])) {
    if (!g) add('safeguard-gone', 'other', old.id, old.label)
    else if (old.planned && !g.planned) add('safeguard-real', claimed(g) ? 'loose' : 'other', g.id, undefined, g.label)
  }
  for (const text of b.notCovered) if (!a.notCovered.includes(text)) add('not-covered', 'other', text)

  // map.json can stay as it is while map.blood is weakened, so the code is compared as well.
  const old = functionsIn(before.source), cur = functionsIn(now.source)
  const differs = (name: string) => bare(old.get(name)?.text ?? '') !== bare(cur.get(name)?.text ?? '')
  // What counts as finished decides what counts as stuck.
  if (wholeFunction(before.source, 'done') !== wholeFunction(now.source, 'done')) add('done-code', 'rule', 'done')
  const inRules = new Set([...oldRules.values()].flatMap((r) => r.helpers.map((h) => h.name)))
  for (const name of old.keys()) {
    if (['rules', 'show', 'done', 'steps', 'switches'].includes(name) || inRules.has(name) || !cur.has(name) || !differs(name)) continue
    add(a.steps.some((s) => s.id === name) ? 'step-code' : 'code', 'other', name)
  }
  if (outsideOf(before.source) !== outsideOf(now.source)) add('code', 'other', 'State')
  const order = { loose: 0, rule: 1, other: 2 }
  return out.sort((x, y) => order[x.weight] - order[y.weight])
}

/** Rules that must still be asked the way the user agreed to them. */
export const rulesToAskAgain = (list: MapChange[]) => [...new Set(list.filter((c) => c.code === 'rule-gone' || c.code === 'rule-code' || c.code === 'rule-cannot-break').map((c) => c.id))]

const q = (s?: string) => `"${s ?? ''}"`
const SAY: Record<Lang, Record<Code, (l: MapChange) => string>> = {
  en: {
    'rule-gone': (l) => `rule ${l.id} was removed: ${q(l.from)}`,
    'rule-text': (l) => `rule ${l.id} was reworded: ${q(l.from)} is now ${q(l.to)}`,
    'rule-when': (l) => `the condition of rule ${l.id} changed: ${q(l.from)} is now ${q(l.to)}`,
    'rule-code': (l) => `rule ${l.id} is checked in another way than agreed`,
    'rule-cannot-break': (l) => `rule ${l.id} is now said to be unbreakable: ${q(l.to)}`,
    'rule-new': (l) => `new rule ${l.id}: ${q(l.to)}`,
    'rule-example': (l) => `the forbidden example of rule ${l.id} is now ${l.to}`,
    'step-gone': (l) => `step ${l.id} was removed: ${q(l.from)}`,
    'steps-merged': (l) => `step ${l.id} was merged into ${l.to}`,
    'step-off': (l) => `step ${l.id} was switched off: ${q(l.to)}`,
    'step-only-after': (l) => `step ${l.id} now exists only with the fix, so the code as it is no longer takes it: ${q(l.from)}`,
    'step-only-before': (l) => `step ${l.id} is gone with the fix: ${q(l.from)}`,
    'rule-allowed-after': (l) => `with the fix, the allowed example of rule ${l.id} is ${l.to}`,
    'step-new': (l) => `new step ${l.id}: ${q(l.to)}`,
    'step-code': (l) => `step ${l.id} works differently`,
    'bound-lower': (l) => `the number ${l.id} went down from ${l.from} to ${l.to}`,
    'bound-higher': (l) => `the number ${l.id} went up from ${l.from} to ${l.to}`,
    'bound-new': (l) => `new limit ${l.id} = ${l.to}`,
    'bound-gone': (l) => `the limit ${l.id} (was ${l.from}) is no longer listed`,
    'assumption-new': (l) => `new assumption: ${q(l.to)}`,
    'assumption-text': (l) => `assumption ${l.id} was reworded: ${q(l.from)} is now ${q(l.to)}`,
    'assumption-gone': (l) => `an assumption is no longer needed: ${q(l.from)}`,
    'safeguard-new': (l) => `new safeguard: ${q(l.to)}${l.weight === 'loose' ? ', without a place in the code' : ''}`,
    'safeguard-planned': (l) => `planned fix: ${q(l.to)}`,
    'safeguard-real': (l) => `the planned fix now counts as written: ${q(l.to)}${l.weight === 'loose' ? ', without a place in the code' : ''}`,
    'safeguard-gone': (l) => `safeguard removed from the map: ${q(l.from)}`,
    'not-covered': (l) => `now named as not looked at: ${q(l.id)}`,
    'done-code': () => 'what counts as finished work changed, and with it what counts as stuck',
    code: (l) => `${l.id} changed`,
  },
  tr: {
    'rule-gone': (l) => `${l.id} kuralı kaldırıldı: ${q(l.from)}`,
    'rule-text': (l) => `${l.id} kuralının cümlesi değişti: ${q(l.from)} yerine ${q(l.to)}`,
    'rule-when': (l) => `${l.id} kuralının koşulu değişti: ${q(l.from)} yerine ${q(l.to)}`,
    'rule-code': (l) => `${l.id} kuralı "tamam" denen halinden başka türlü denetleniyor`,
    'rule-cannot-break': (l) => `${l.id} kuralı için artık "bozulamaz" deniyor: ${q(l.to)}`,
    'rule-new': (l) => `yeni kural ${l.id}: ${q(l.to)}`,
    'rule-example': (l) => `${l.id} kuralının yasak örneği artık ${l.to}`,
    'step-gone': (l) => `${l.id} adımı silindi: ${q(l.from)}`,
    'steps-merged': (l) => `${l.id} adımı ${l.to} ile birleştirildi`,
    'step-off': (l) => `${l.id} adımı kapatıldı: ${q(l.to)}`,
    'step-only-after': (l) => `${l.id} adımı artık yalnız onarımla var, yani kodun şu anki halinde atılmıyor: ${q(l.from)}`,
    'step-only-before': (l) => `${l.id} adımı onarımla kalkıyor: ${q(l.from)}`,
    'rule-allowed-after': (l) => `onarımla ${l.id} kuralının izinli örneği ${l.to}`,
    'step-new': (l) => `yeni adım ${l.id}: ${q(l.to)}`,
    'step-code': (l) => `${l.id} adımı artık başka türlü çalışıyor`,
    'bound-lower': (l) => `${l.id} sayısı ${l.from} iken ${l.to} oldu`,
    'bound-higher': (l) => `${l.id} sayısı ${l.from} iken ${l.to} oldu`,
    'bound-new': (l) => `yeni sınır ${l.id} = ${l.to}`,
    'bound-gone': (l) => `${l.id} sınırı (${l.from} idi) artık yazmıyor`,
    'assumption-new': (l) => `yeni varsayım: ${q(l.to)}`,
    'assumption-text': (l) => `${l.id} varsayımının cümlesi değişti: ${q(l.from)} yerine ${q(l.to)}`,
    'assumption-gone': (l) => `bir varsayıma artık gerek yok: ${q(l.from)}`,
    'safeguard-new': (l) => `yeni önlem: ${q(l.to)}${l.weight === 'loose' ? ', kodda yeri yok' : ''}`,
    'safeguard-planned': (l) => `planlanan onarım: ${q(l.to)}`,
    'safeguard-real': (l) => `planlanan onarım artık yazılmış sayılıyor: ${q(l.to)}${l.weight === 'loose' ? ', kodda yeri yok' : ''}`,
    'safeguard-gone': (l) => `haritadan çıkarılan önlem: ${q(l.from)}`,
    'not-covered': (l) => `artık bakılmayanlarda yazıyor: ${q(l.id)}`,
    'done-code': () => 'neyin bitmiş iş sayıldığı değişti, dolayısıyla neyin takılma sayıldığı da',
    code: (l) => `${l.id} değişti`,
  },
}
const SHOWN: Record<Lang, string> = { en: ' (shown to the user, who said ok)', tr: ' (kullanıcıya gösterildi, "tamam" dedi)' }
export const changeText = (l: MapChange, lang: Lang) => SAY[lang][l.code](l) + (l.shown ? SHOWN[lang] : '')
