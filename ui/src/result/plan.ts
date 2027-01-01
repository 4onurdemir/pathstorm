/** The result of `plan` as doors: one for each thing that was found, and one for each sentence of the plan. */
import type { Look } from '../order.tsx'
import { type LangCode, list, num, obj, say, str } from './data.ts'
import { type Names, namesOf, rawAnswer, rawValue } from './names.ts'

export type Change = { name: string; from: string; to: string }
/** `stop`: the process dies inside this step, after the answer went out or after everything was written. */
export type Step = { text: string; dies: boolean; stop?: 'after-answer' | 'after-write'; answer: string; changes: Change[]; sources: string[]; raw: string }
export type Sentence = {
  id: string; number: string; line: number; text: string; look: Look
  /** What the data says for it, read back in words. Empty: nothing of it was tried. */
  says: string[]; steps: string[]
  /** Sentences of the program about what is not known here. */
  doubts: string[]
}
export type Fact = { name: string; value: string }
export type Finding = {
  id: string; look: Look; steps: Step[]; sentences: Sentence[]
  /** The steps as they stand in the result, for the storm, and the dots of the storm on this way: the start, then one after each step. */
  turns: unknown[]; onStorm: number[]
} & (
  | { kind: 'breaks'; /** The values that the promise forbids, as they are at the end. */ broken: Fact[] }
  /** `step`: what nobody has a sentence for. `near`: sentences that speak of this step at another moment. */
  | { kind: 'hole'; step: string; dies: boolean; now: Fact[]; places: number; /** Null: an older result does not say it. */ near: Sentence[] | null; raw: string }
  | { kind: 'disagree'; step: string; about: string; /** Where in the plan file the two stand. */ places: string; now: Fact[]; raw: string }
  /** `back`: the step of `steps` at which the circle begins, from 0. */
  | { kind: 'never-ends'; back: number }
)
export type Plan = {
  word: 'holds' | 'breaks' | 'hole' | 'disagree' | 'never-ends' | 'unsure'
  findings: Finding[]; sentences: Sentence[]; first?: Finding | Sentence
  /** Wrong answers that people would notice and no promise forbids. */
  loose: string[]; situations: number
  /** The search ended at its limit: what was not found may still be there. */
  stopped: boolean; names: Names
}
const WORDS: Record<string, Plan['word']> = { Holds: 'holds', Breaks: 'breaks', Hole: 'hole', Disagree: 'disagree', NeverEnds: 'never-ends', Unsure: 'unsure' }
export const DIES = 'Dies'
export const stopOf = (v: unknown): Step['stop'] => (v === 'AfterAnswer' || v === 'after-answer' ? 'after-answer' : v === 'AfterWrite' || v === 'after-write' ? 'after-write' : undefined)

const has = (v: unknown) => list(v).map((x) => ({ name: str(obj(x).name), value: obj(x).value }))
/** Only what this step changes; everything else stays as it is. */
export function stepOf(turn: unknown, n: Names, silence: string): Step {
  const t = obj(turn), move = obj(t.move_ ?? t.move), from = obj(t.from), to = obj(t.to), raw = str(move.step), stop = stopOf(move.stop)
  const before = new Map([...has(from.facts), ...has(from.notes)].map((h) => [h.name, h.value]))
  const changed = [...has(to.facts), ...has(to.notes)].filter((h) => before.has(h.name) && before.get(h.name) !== h.value)
  const answer = str(obj(t.answer).name), heard = answer && answer !== silence
  return {
    text: raw === DIES ? '' : n.name(raw), dies: raw === DIES, ...(stop ? { stop } : {}), answer: heard ? n.answer(t.answer) : '',
    changes: changed.map((h) => ({ name: n.name(h.name), from: n.value(before.get(h.name)), to: n.value(h.value) })),
    sources: [...new Set(list(t.sources).map((s) => str(obj(s).number)).filter(Boolean))],
    raw: [raw, ...(heard ? [rawAnswer(t.answer)] : []), ...changed.map((h) => `${h.name}: ${rawValue(before.get(h.name))} → ${rawValue(h.value)}`)].join(', '),
  }
}
/** "one says this, the other that (flows[1].entries[0] and others[0])": the words, and the places in the file. */
function told(about: string): { about: string; places: string } {
  const at = /\s*\(((?:[a-z]+\[\d+\][^()]*)+)\)$/.exec(about), words = at ? about.slice(0, at.index) : about
  return { about: words.charAt(0).toUpperCase() + words.slice(1), places: at?.[1] ?? '' }
}
/** Is this number named here? AC1 is not named in "AC10" or "AC1.2". */
const names = (text: string, number: string) => new RegExp(`(?<![\\p{L}\\p{N}])${number.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}]|\\.\\d)`, 'u').test(text)

/** The sentences of a plan. A number can stand on two lines; then the line tells them apart. */
export function sentencesOf(data: Record<string, unknown>, lang: LangCode): Sentence[] {
  const tried = list(data.tried).map(obj), missing = list(data.untried).map(obj), said = list(data.sentences).map(obj), at = (x: Record<string, unknown>) => `${str(x.number)} ${num(x.line)}`
  const doubts = list(data.doubts).map((d) => say(d, lang)), all = [...said, ...missing.filter((m) => !said.some((s) => at(s) === at(m)))]
  const out = all.filter((x) => str(x.number)).map((x): Sentence => {
    const read = tried.find((t) => at(t) === at(x)), number = str(x.number), twice = all.filter((y) => str(y.number) === number).length > 1, untried = missing.some((m) => at(m) === at(x))
    return { id: twice ? `${number}-${num(x.line)}` : number, number, line: num(x.line), text: str(x.text), look: untried ? 'not-tried' : 'held', says: list(read?.says).map((s) => say(s, lang)), steps: list(read?.steps).map(str), doubts: doubts.filter((d) => names(d, number)) }
  })
  return out.sort((a, b) => a.line - b.line)
}

export function planOf(data: unknown, lang: LangCode): Plan {
  const r = obj(data), n = namesOf(r.words, lang), silence = str(r.silence), sentences = sentencesOf(r, lang), stopped = r.stopped === true
  const at = (source: unknown): Sentence => {
    const s = obj(source), number = str(s.number), line = num(s.line)
    return sentences.find((x) => x.number === number && x.line === line) ?? { id: number, number, line, text: '', look: 'held', says: [], steps: [], doubts: [] }
  }
  const situation = (v: unknown): Fact[] => has(obj(v).facts).map((h) => ({ name: n.name(h.name), value: n.value(h.value) })), raw = (step: string, v: unknown) => [step, ...has(obj(v).facts).map((h) => `${h.name} = ${rawValue(h.value)}`)].join(', ')
  // What gave the verdict comes first; among those, and behind them, the shortest way.
  const word = WORDS[str(r.word)] ?? 'unsure', kindOf = (x: unknown) => Object.keys(obj(x)).find((k) => k in WORDS) ?? '', given = list(r.findings), ordered = [...given.filter((x) => WORDS[kindOf(x)] === word), ...given.filter((x) => WORDS[kindOf(x)] !== word)]
  const findings = ordered.flatMap((x, i): Finding[] => {
    const kind = kindOf(x), f = obj(obj(x)[kind]), id = `f${i + 1}`, steps = list(f.way).map((t) => stepOf(t, n, silence)), move = str(obj(f.move_).step), turns = [...list(f.way), ...list(f.circle)], own = { id, turns, onStorm: list(obj(x).onStorm ?? f.onStorm).map(num) }
    switch (kind) {
      case 'Breaks': {
        const p = obj(f.promise), end = obj(obj(list(f.way).at(-1)).to), values = new Map([...has(end.facts), ...has(end.notes)].map((h) => [h.name, h.value]))
        const never = [...new Set(list(p.never).map((c) => str(obj(c).name)))].filter((name) => values.has(name))
        return [{ ...own, kind: 'breaks', look: 'broken', steps, sentences: [at(p.source)], broken: never.map((name) => ({ name: n.name(name), value: n.value(values.get(name)) })) }]
      }
      case 'Hole': return [{ ...own, kind: 'hole', look: 'asks', steps, sentences: [], step: move === DIES ? '' : n.name(move), dies: move === DIES, now: situation(f.at), places: num(f.places), near: sentences.some((s) => s.steps.length) ? sentences.filter((s) => s.steps.includes(move)) : null, raw: raw(move, f.at) }]
      case 'Disagree': { const both = [at(f.first), at(f.second)]; return [{ ...own, kind: 'disagree', look: 'broken', steps, sentences: both[0] === both[1] ? [both[0]!] : both, step: n.name(move), ...told(say(f.about, lang)), now: situation(f.at), raw: raw(move, f.at) }] }
      case 'NeverEnds': return [{ ...own, kind: 'never-ends', look: 'stuck', steps: [...steps, ...list(f.circle).map((t) => stepOf(t, n, silence))], sentences: [], back: steps.length }]
      default: return []
    }
  })
  for (const f of findings) if (f.kind === 'breaks' || f.kind === 'disagree') for (const s of f.sentences) s.look = 'broken'
  // What the program could not settle about a sentence keeps its door from looking shut.
  for (const s of sentences) if (s.look === 'held' && (s.doubts.length || stopped)) s.look = 'not-counted'
  return {
    word, findings, sentences, loose: list(r.unforbidden).map((u) => say(obj(u).answer, lang)).filter(Boolean), situations: num(r.situations), stopped, names: n,
    first: findings[0] ?? sentences.find((s) => s.look !== 'held') ?? sentences[0],
  }
}
