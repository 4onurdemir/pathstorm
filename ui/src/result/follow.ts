/** The result of `follow`: the places where the plan and the code part, and the moves that were played, by the sentence of the plan they come from. */
import type { Look } from '../order.tsx'
import { type LangCode, list, num, obj, str } from './data.ts'
import { type Names, namesOf, rawValue } from './names.ts'
import { type Change, DIES, type Sentence, sentencesOf, type Step, stopOf } from './plan.ts'

export type Off = { what: string; /** It is the answer of the step, not a value. */ isAnswer: boolean; plan: string; code: string; raw: string }
/** One way to a difference. The plan and the code agree at every move before the last one. */
export type Place = { id: string; moves: Step[]; offs: Off[]; sources: string[]; route: string; /** The dots of the storm on this way, if the result names them. */ onStorm: number[] }
/** `step`: as in `Step`. `parted`: the code did something else there. What is neither played nor parted waits for its turn. */
export type Moves = { step: Pick<Step, 'text' | 'dies' | 'stop' | 'raw'>; moves: number; played: number; parted: number }
/** The moves of one sentence. `not-counted`: a move went another way once, and not when it was played again. Without a number: the deaths between two steps, which no sentence speaks of. */
export type Group = { id: string; sentence?: Sentence; look: Look; moves: number; played: number; parted: number; kinds: Moves[]; places: Place[] }
export type Exam = {
  /** False: the result does not speak of it, as one whose files have changed since. */
  known: boolean
  /** Does it notice when the code is gone? */
  needsCode: 'yes' | 'no' | 'unclear' | 'not-tried'; files: string[]
  /** Did it find a mistake that is known to be there? `line`: only a single line that was taken out. */
  finds: 'yes' | 'line' | 'no' | 'none-given'; found?: Off; line?: { file: string; line: number }; tried: number
}
export type Follow = {
  word: 'same' | 'differs' | 'unknown'; places: Place[]; groups: Group[]; played: number; moves: number; kills: number
  /** Older results do not say which move belongs to which sentence. */
  grouped: boolean; exam: Exam; /** A good result, and nobody has seen that this exam finds a mistake. */ unproved: boolean
  names: Names; sentences: Sentence[]
}

const place = (v: unknown) => JSON.stringify(v)
export function followOf(data: unknown, lang: LangCode): Follow {
  const r = obj(data), n = namesOf(r.words, lang), sentences = sentencesOf(r, lang), word = str(r.word).toLowerCase()
  const off = (d: Record<string, unknown>): Off => {
    const what = str(d.what), isAnswer = what === 'answer', plan = n.value(d.expected), code = n.value(d.got)
    // 1 and "1" are not the same, and must not look the same.
    return { what: isAnswer ? '' : n.what(what), isAnswer, ...(plan === code ? { plan: JSON.stringify(d.expected) ?? '', code: JSON.stringify(d.got) ?? '' } : { plan, code }), raw: `${what}: ${rawValue(d.expected)} / ${rawValue(d.got)}` }
  }
  const moveOf = (m: unknown, said: unknown): Step => {
    const raw = str(obj(m).step), stop = stopOf(obj(m).stop), t = obj(said), changes = list(t.next).map(obj).map((c): Change => ({ name: n.name(str(c.name)), from: n.value(c.from), to: n.value(c.to) }))
    return { text: raw === DIES ? '' : n.name(raw), dies: raw === DIES, ...(stop ? { stop } : {}), answer: t.answer ? n.answer(t.answer) : '', changes, sources: list(t.sources).map((s) => str(obj(s).number)).filter(Boolean), raw }
  }
  const all = list(r.differences).map(obj), ways = [...new Set(all.map((d) => place(d.moves)))]
  const places = ways.map((way, i): Place => {
    const same = all.filter((d) => place(d.moves) === way), first = same[0]!, said = list(same.find((d) => list(d.way).length)?.way)
    return { id: `d${i + 1}`, moves: list(first.moves).map((m, k) => moveOf(m, said[k])), offs: same.map(off), sources: [...new Set(same.flatMap((d) => list(d.sources).map((s) => `${str(obj(s).number)} ${num(obj(s).line)}`)))], route: str(first.route), onStorm: list(same.find((d) => list(d.onStorm).length)?.onStorm).map(num) }
  })

  const tally = list(r.tally).map(obj), grouped = tally.length > 0
  const key = (s: Sentence) => `${s.number} ${s.line}`, of = (k: string) => places.filter((p) => p.sources.includes(k))
  const groups: Group[] = []
  const add = (id: string, sentence: Sentence | undefined, kinds: Moves[], own: Place[]) => {
    const sum = (f: (m: Moves) => number) => kinds.reduce((a, m) => a + f(m), 0), moves = sum((m) => m.moves), played = sum((m) => m.played), parted = sum((m) => m.parted)
    groups.push({ id, ...(sentence ? { sentence } : {}), look: own.length ? 'broken' : parted ? 'not-counted' : played < moves ? 'not-tried' : 'held', moves, played, parted, kinds, places: own })
  }
  if (grouped) {
    const keys = [...new Set(tally.map((t) => `${str(t.number)} ${num(t.line)}`))]
    for (const k of keys) {
      const sentence = sentences.find((s) => key(s) === k), number = k.split(' ')[0]!
      const kinds = tally.filter((t) => `${str(t.number)} ${num(t.line)}` === k).map((t): Moves => { const m = moveOf(t.move_, undefined); return { step: m, moves: num(t.moves), played: num(t.played), parted: num(t.parted) } })
      add(sentence?.id ?? (number || 'dies'), sentence ?? (number ? { id: number, number, line: 0, text: '', look: 'held', says: [], steps: [], doubts: [] } : undefined), kinds, number ? of(k) : places.filter((p) => !p.sources.length))
    }
    groups.sort((a, b) => (a.sentence?.line ?? 1e9) - (b.sentence?.line ?? 1e9))
  } else for (const s of sentences) if (of(key(s)).length) add(s.id, s, [], of(key(s)))

  const without = list(r.withoutCode).map(obj), shown = without.map((f) => str(f.shown)), out = obj(r.lineOut), red = r.canTurnRed
  const exam: Exam = {
    known: without.length > 0 || typeof red === 'boolean',
    needsCode: !without.length || shown.every((s) => s === 'not tried') ? 'not-tried' : shown.includes('passes') ? 'no' : shown.every((s) => s === 'noticed') ? 'yes' : 'unclear',
    files: without.filter((f) => str(f.shown) === (shown.includes('passes') ? 'passes' : 'noticed')).map((f) => str(f.file)),
    finds: red === true ? 'yes' : red === false ? 'no' : str(out.shown) === 'noticed' ? 'line' : 'none-given', tried: num(out.tried),
    ...(obj(r.redBy).what ? { found: off(obj(r.redBy)) } : {}), ...(str(out.shown) === 'noticed' ? { line: { file: str(out.file), line: num(out.line) } } : {}),
  }
  const same = word === 'same'
  return { word: same ? 'same' : word === 'differs' ? 'differs' : 'unknown', places, groups, played: num(r.played), moves: num(r.moves), kills: num(r.kills), grouped, exam, unproved: same && typeof red !== 'boolean', names: n, sentences }
}
