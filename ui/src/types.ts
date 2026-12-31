/** The data shapes belong to the engine side (docs/CONTRACT.md, src/contract.ts). Here are the server shapes, and optional fields the page already understands. */
export type * from '../../src/contract.ts'
import type { Binding, Finding as BaseFinding, MapDoc as BaseMap, PathStep, Result as BaseResult, Status, Verdict } from '../../src/contract.ts'

export type Value = string | number | boolean
/** Words for the fields of a state and for their values, in the language of the map. */
export type Fields = Record<string, { label: string; values?: Record<string, string> }>
export type MapDoc = Omit<BaseMap, 'fields'> & { fields?: Fields }
export type Finding = Omit<BaseFinding, 'summary' | 'afterFix'> & {
  /** What goes wrong, in one plain sentence. */
  summary?: string
  /** The same order of events played on the fixed map, up to the first step that is not possible there. */
  afterFix?: { path: PathStep[]; refused: { step: string; actor: string; label: string } | null; instead: { step: string; actor: string; label: string }[] }
}
export type Result = Omit<BaseResult, 'map' | 'findings'> & { map: MapDoc; findings: Finding[] }

/** Described in ui/server-contract.md. */
export type Settings = { language: string }
export type RunState = 'running' | 'finished' | 'interrupted'
export type RunSummary = {
  runId: string; title: string; startedAt: string; finishedAt: string | null; state: RunState
  before: Verdict | null; after: Verdict | null; binding: Binding | null
  findings: Partial<Record<Status, number>>; fixed: number; codeChanged: boolean; states: number | null
}
export type RunDetail =
  | { state: 'finished'; result: Result }
  | { state: 'running' | 'interrupted'; runId: string; startedAt: string; map: MapDoc | null }
