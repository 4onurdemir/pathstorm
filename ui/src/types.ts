/** The data shapes belong to the engine side (docs/CONTRACT.md, src/contract.ts). Only the server shapes are defined here. */
export type * from '../../src/contract.ts'
import type { Binding, MapDoc, Result, Status, Verdict } from '../../src/contract.ts'

export type Value = string | number | boolean

/** Described in ui/server-contract.md. */
export type RunState = 'running' | 'finished' | 'interrupted'
export type RunSummary = {
  runId: string; title: string; startedAt: string; finishedAt: string | null; state: RunState
  before: Verdict | null; after: Verdict | null; binding: Binding | null
  findings: Partial<Record<Status, number>>; fixed: number; codeChanged: boolean; states: number | null
}
export type RunDetail =
  | { state: 'finished'; result: Result }
  | { state: 'running' | 'interrupted'; runId: string; startedAt: string; map: MapDoc | null }
