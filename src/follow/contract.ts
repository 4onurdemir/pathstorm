/** What `follow` asks of a project: a settings file, and a driver that lets the tool play the plan on the real code. */
import type { Answer, Move, Situation } from '../plan/contract.ts'

export type FollowSettings = {
  /** plan.json, from the folder of this file. */
  plan: string
  /** The folder of the project, from the folder of this file; left out: that folder. The command runs there, `code` and `carry` start there. */
  root?: string
  /** Starts the driver. */
  command: string
  /** The files of the project that do the work, never the driver itself. If one changes, an earlier result is stale. */
  code: string[]
  /** Facts, notes and answers that are not compared, with the reason. */
  notCompared?: Record<string, string>
  /** Moves that are not played ("Dies", "Pays:after-write"), with the reason. Any entry here: never SAME for all moves, and shown. */
  notPlayed?: Record<string, string>
  /** Code that is known to be wrong, a commit or a folder: the exam must be able to turn red. `carry`: files put over it. */
  broken?: { code: string; carry?: string[] }
  timeoutSeconds?: number
}

/**
 * One JSON object per line. The tool writes to the driver's standard input, the driver answers on standard output with the same `id`.
 * Lines that are no JSON object with an `id` are ignored, so the project may print what it likes.
 *
 *   start   empty the throwaway store and go to the start of the plan               -> { id, status }
 *   step    do this step with the REAL code                                          -> { id, answer, status }
 *           with `stop`: do it up to that point, then hold still and do not go on    -> { id, stopped }
 *   resume  a new process after a death: open the store as it is, change nothing     -> { id, status }
 *
 * After `stopped`, and for the move "Dies", the TOOL kills the whole process group with SIGKILL and starts the command again.
 * `status` is read from the store and from the stand-ins, never from what the driver remembers.
 * PATHSTORM_TMP is a folder that survives a death within one route.
 */
export type Ask =
  | { id: number; do: 'start' } | { id: number; do: 'resume' }
  | { id: number; do: 'step'; step: string; stop?: Move['stop'] }
export type Reply = { id: number; status?: Situation; answer?: Answer | string; stopped?: Move['stop']; error?: string }

export type Shown = 'noticed' | 'passes' | 'not shown' | 'not tried'
export type Sentence = { en: string; tr: string }
export type FollowWord = 'SAME' | 'DIFFERS' | 'UNKNOWN'
export type Difference = {
  route: string
  /** The moves up to and with the one that differs. */
  moves: Move[]
  /** "answer", or the fact or note. */
  what: string
  expected: unknown; got: unknown
  /** Where the plan says what was expected. */
  sources: { number: string; line: number }[]
}
export type FollowResult = {
  word: FollowWord
  differences: Difference[]
  /** Why it is not known. */
  doubts: Sentence[]
  played: number; moves: number
  kills: number
  notCompared: Record<string, string>; notPlayed: Record<string, string>
  /** Did the exam turn red on `broken`? null: no wrong code was given, and the result says so. */
  canTurnRed: boolean | null
  /** What it noticed there. */
  redBy: Difference | null
  /** Each file of `code`, emptied in a copy of the project: does the exam notice? One that "passes" makes the result UNKNOWN. */
  withoutCode: { file: string; shown: Shown; why: Sentence | null }[]
  /** Only without `broken`: single lines taken out in the copy, one at a time, until the exam notices one. "passes": it missed none of them, UNKNOWN. */
  lineOut: { shown: Shown; file: string; line: number; tried: number }
  /** Deaths inside a step that leave the same behind as a death before it: nobody can tell whether the driver stood at the right place. */
  unseenStops: number
  /** Files in PATHSTORM_TMP that had another content when the driver gave its first answer after a death. Shown, not judged. */
  wokeAndWrote: string[]
  /** Only these routes were asked for; never SAME then. */
  only: string[]
  /** `root` of the settings: the names in `stamps` start there. */
  root: string
  /** SHA-256 per file: plan, doc, settings, driver and code. */
  stamps: Record<string, string>
}
