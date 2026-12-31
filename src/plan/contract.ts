/**
 * What `plan` (does the plan hold?) and `follow` (does the real code do what the plan says?) agree on.
 * The shape of the data follows darq-twin (MIT, Copyright (c) 2026 dark-builders); the types are part of the file here,
 * so nobody has to write or compile a program for a plan.
 */

export type Value = string | boolean | number
/** One thing that can differ from moment to moment. `values` in order: `after` means the next one. */
export type Slot = { values: Value[]; start: Value }
/** The sentence of the plan it comes from: `number` stands on `line` of the plan. */
export type Source = { number: string; line: number }

export type Same = { as: string }                       // the value another slot has now
export type Next = { after: string }                    // the value after the one that slot has now
export type Said = { said: string }                     // notes only: a part of the answer
export type Put = Value | Same | Next
export type Wanted = Value | Same | (Value | Same)[]
export type Condition = Wanted | { not: Wanted }
export type Conditions = Record<string, Condition>
/** The name of an answer, or `{ Name: { part: value } }`. */
export type Response<V> = string | Record<string, Record<string, V>>

export type Entry = {
  step: string
  status?: Conditions
  response?: Response<Put>
  next?: Record<string, Put>
  source: Source
  /** Why the answer and the change of facts can never be torn apart by a death. Shown in every result. */
  together?: string
  /** Which of the two the code does first. Left out: both are tried. */
  first?: 'answer' | 'write'
}
export type Flow = { criterion: string; promises?: string[]; entries: Entry[] }
export type Case = { criterion: string; promises?: string[]; step: string; response: Response<Put>; source: Source }
export type NoteLine = { steps?: string[]; status?: Conditions; response?: Response<Condition>; next: Record<string, Put | Said>; source: Source }
export type PromiseLine = { promise: string; when: 'Always' | 'InTheEnd'; never: Conditions; source: Source }
export type Step = { name: string; by: 'Product' | 'Others'; answers?: string[]; source: Source }

export type PlanFile = {
  name: string
  /** The plan in words, with numbered sentences (AC1, P1). Path from the folder of this file. */
  doc: string
  types: {
    facts: Record<string, Slot>
    notes: Record<string, Slot>
    /** The first answer means "nothing happens" and has no parts. */
    answers: Record<string, Record<string, Value[]>>
  }
  /** Can the process die at any moment? `forgets`: facts that live only in its memory and go back to their start value. */
  dies: { forgets: string[] } | { cannot: string }
  steps: Step[]
  flows: Flow[]
  /** What others do to the facts, without a criterion. */
  others?: Entry[]
  notes?: NoteLine[]
  promises: PromiseLine[]
  cases?: Case[]
}

/**
 * One thing that happens.
 * `stop`: the process dies inside the step. "after-answer": the answer is out, no fact is written. "after-write": facts are written, no answer went out.
 * step DIES: the process dies between two steps.
 */
export const DIES = 'Dies'
export type Move = { step: string; stop?: 'after-answer' | 'after-write' }
export type Status = Record<string, Value>
export type Answer = { name: string; parts: Record<string, Value> }
export type Situation = { facts: Status; notes: Status }
/** A move from one situation to the next, with the answer the plan gives. `sources`: the entries that said so. */
export type Turn = { move: Move; from: Situation; answer: Answer; to: Situation; sources: Source[] }

export type PlanWord = 'BREAKS' | 'HOLE' | 'DISAGREE' | 'NEVER ENDS' | 'UNSURE' | 'HOLDS'
export type Finding =
  | { word: 'BREAKS'; promise: PromiseLine; way: Turn[] }
  | { word: 'HOLE'; move: Move; way: Turn[]; at: Situation; places: number }
  | { word: 'DISAGREE'; move: Move; way: Turn[]; at: Situation; first: Source; second: Source; about: string }
  | { word: 'NEVER ENDS'; way: Turn[]; circle: Turn[] }
export type PlanResult = {
  /** The first that applies, in the order of PlanWord. HOLDS only without any finding and any doubt. */
  word: PlanWord
  /** All of them, the shortest way first. One does not hide another. */
  findings: Finding[]
  /** Reasons why it is not known, each a sentence for people. */
  doubts: string[]
  /** What the plan takes for granted: every `together`, `dies.cannot`, facts written in one moment. */
  assumed: string[]
  situations: number
  /** Wrong answers that people would notice and no promise forbids, with the shortest way. */
  unforbidden: { answer: string; source: Source; way: Turn[] }[]
  /** SHA-256 of the plan file and of the words in `doc`. */
  stamp: string
}

/** The way from the start through the plan. Every move that is possible in every situation is in at least one of them. */
export type Route = { id: string; turns: Turn[] }
export type Routes = { routes: Route[]; /** all different moves (situation and move) */ moves: number; /** a limit was reached */ cut: boolean }

/* The other module calls only these two, from src/plan/index.ts:
 *   readPlan(file: string): PlanFile          throws BadPlan, which names all mistakes at once
 *   explorePlan(plan: PlanFile, folder: string, options?: { limit?: number }): PlanResult
 *   routesOf(plan: PlanFile, options?: { limit?: number; maxMoves?: number }): Routes
 */
