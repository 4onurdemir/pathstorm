/** The one short message for the user. Its shape is fixed; nothing else is added to it. */
import type { MapDoc } from '../contract.ts'
import type { RuleStore, StoredRule } from './approval.ts'
import type { Text } from './text.ts'

/** Two rules are the same when the sentence, the condition and the examples are. Where they stand in the code does not matter. */
const same = (a: StoredRule, b: StoredRule) => a.text === b.text && (a.cannotBreak ?? '') === (b.cannotBreak ?? '') && (a.when ?? '') === (b.when ?? '') && a.allowed.join() === b.allowed.join() && a.forbidden.join() === b.forbidden.join()

export type RuleNews = { fresh: StoredRule[]; changed: StoredRule[]; gone: StoredRule[]; kept: number; stored: boolean }
export function ruleNews(doc: MapDoc, mapId: string, store: RuleStore): RuleNews {
  const before = store.maps[mapId]?.rules ?? []
  const others = Object.entries(store.maps).filter(([id]) => id !== mapId).reduce((n, [, m]) => n + m.rules.length, 0)
  const old = (r: StoredRule) => before.find((b) => b.id === r.id)
  return {
    fresh: doc.rules.filter((r) => !old(r)), changed: doc.rules.filter((r) => old(r) && !same(old(r)!, r)),
    gone: before.filter((b) => !doc.rules.some((r) => r.id === b.id)),
    kept: others + doc.rules.filter((r) => old(r) && same(old(r)!, r)).length, stored: before.length + others > 0,
  }
}

const line = (text: string) => text.replace(/\s+/g, ' ').trim()
/** One item stays on the line, several get a line each. */
const list = (head: string, items: string[]) => items.length === 1 ? `${head}: ${line(items[0]!)}` : `${head}:\n${items.map((i) => `- ${line(i)}`).join('\n')}`

/** `assumption`: the one that matters most; the message never lists more than one. */
export function proposal(doc: MapDoc, news: RuleNews, t: Text, assumption: string | undefined = doc.assumptions[0]?.id): string {
  const assumed = doc.assumptions.find((a) => a.id === assumption) ?? doc.assumptions[0]
  const rules = [...news.fresh.map((r) => r.text), ...news.changed.map((r) => t.changedRule(r.text)), ...news.gone.map((r) => t.goneRule(r.text))]
  if (news.stored) rules.push(t.keptRules(news.kept))
  return [
    t.mapReady,
    `${t.actors}: ${doc.actors.map((a) => line(a.label)).join(', ')}`,
    list(t.rules, rules),
    list(t.willTry, doc.willTry),
    ...(assumed ? [`${t.assumed}: ${doc.assumptions.length > 1 ? t.moreAssumed(line(assumed.text), doc.assumptions.length - 1) : line(assumed.text)}`] : []),
    t.sayOk,
  ].join('\n')
}
