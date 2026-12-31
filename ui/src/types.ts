/** The data shapes belong to the engine side (docs/CONTRACT.md, src/contract.ts). Here are the server shapes, and optional fields the page already understands. */
export type * from '../../src/contract.ts'
import type { HoldsRecord } from '../../src/holds/store.ts'
import type { Binding, MapDoc as BaseMap, Result as BaseResult, Status, Verdict, WorkKind } from '../../src/contract.ts'

export type Value = string | number | boolean
/** Words for the fields of a state and for their values, in the language of the map. */
export type Fields = Record<string, { label: string; values?: Record<string, string> }>
export type MapDoc = Omit<BaseMap, 'fields'> & { fields?: Fields }
export type Result = Omit<BaseResult, 'map'> & { map: MapDoc; /** In a single file: the other runs its summary speaks of. */ others?: Record<string, Result> }

/** Described in ui/server-contract.md. */
export type Settings = { language: string }
export type RunState = 'running' | 'finished' | 'interrupted'
export type RunSummary = {
  runId: string; title: string; /** Explored without the user's ok. */ draft?: boolean; startedAt: string; finishedAt: string | null; state: RunState
  before: Verdict | null; after: Verdict | null; binding: Binding | null
  findings: Partial<Record<Status, number>>; fixed: number; codeChanged: boolean; states: number | null
  /** A run of `holds`: the only thing the list says about it. */
  held?: 'held' | 'not-held' | 'unknown'
  /** The agent's summary, if the run has one. */
  work?: { title: string; kind: WorkKind; rows: number; decided: number }
}
export type RunDetail =
  | { state: 'finished'; result: Result; held?: undefined }
  | { state: 'finished'; held: HoldsRecord; result?: undefined }
  | { state: 'running' | 'interrupted'; held?: undefined; runId: string; startedAt: string; draft?: boolean; map: MapDoc | null }
