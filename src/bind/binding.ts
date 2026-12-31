/** Puts the results together in the shape of docs/CONTRACT.md, and grants no more than was shown. */
import type { RaceFit } from './raceMap.ts'
import type { RaceResult } from './race.ts'
import type { ReplayOptions, ReplayResult } from './replay.ts'
import type { SteppedOptions, SteppedResult } from './stepped.ts'

export type Binding = {
  state: 'UNBOUND' | 'BOUND_SEQUENTIAL' | 'BOUND_RACE'; checked: number; total: number
  calls?: Record<string, string>; when?: string[]; skip?: string[]; notObserved?: string[]; unmappedWrites?: string[]
}

export type BindingInput = {
  replay?: { options: Pick<ReplayOptions, 'calls' | 'skip' | 'notObserved'>; result: ReplayResult }
  stepped?: { options: Pick<SteppedOptions, 'requests' | 'skip' | 'byHand' | 'nothingToDo' | 'notObserved'>; result: SteppedResult }
  /** Races on the same code, each with its answer from `raceFitsMap` (null when it could not be compared). */
  races?: { result: RaceResult; fit: RaceFit | null }[]
}

/**
 * BOUND_RACE needs: no difference anywhere, no write that the map lacks, and either a stepped replay
 * that earned it, or a matching replay plus races that all overlapped, were judged and fit the map.
 * One contradiction anywhere means UNBOUND. `checked` is the larger of the two runs, not their sum:
 * they check partly the same transitions.
 */
export function bindingOf({ replay, stepped, races = [] }: BindingInput): Binding {
  const unmapped = [...new Set(replay?.result.writeLog?.unknown.map((u) => `${u.call}: ${u.write}`) ?? [])]
  const against = [replay?.result.outcome, stepped?.result.outcome].some((o) => o === 'difference' || o === 'invalid') || races.some((r) => r.fit?.fits === false)
  const overlapped = (r: RaceResult) => r.outcome !== 'invalid' && (r.ending === 'overlapped' || r.ending === 'waited-for-lock')
  const raced = races.length > 0 && races.every((r) => overlapped(r.result) && r.fit?.fits === true)
  const inOrder = replay?.result.binding.state === 'BOUND_SEQUENTIAL' || (stepped !== undefined && stepped.result.binding.state !== 'UNBOUND')
  const inRace = stepped?.result.binding.state === 'BOUND_RACE' || (replay?.result.binding.state === 'BOUND_SEQUENTIAL' && raced)
  const state = against || !inOrder ? 'UNBOUND' : inRace && races.every((r) => r.fit !== null) && !unmapped.length ? 'BOUND_RACE' : 'BOUND_SEQUENTIAL'

  const calls: Record<string, string> = {}, when: string[] = []
  const note = (name: string, steps: string[], condition: object | undefined) => {
    calls[name] = steps.join(', ')
    if (condition && Object.keys(condition).length) when.push(`${name}: ${JSON.stringify(condition)}`)
  }
  for (const [name, c] of Object.entries(replay?.options.calls ?? {})) note(name, Array.isArray(c) ? c : c.steps, Array.isArray(c) ? undefined : c.when)
  for (const [name, r] of Object.entries(stepped?.options.requests ?? {})) note(name, r.parts.map((p) => p.step), r.when)
  const lists = [replay?.options, stepped?.options]
  const skip = lists.flatMap((o) => [...o?.skip ?? [], ...(o && 'nothingToDo' in o ? o.nothingToDo ?? [] : [])])
  const total = Math.max(replay?.result.binding.total ?? 0, stepped?.result.binding.total ?? 0)
  const checked = Math.max(replay?.result.binding.checked ?? 0, stepped?.result.binding.checked ?? 0)
  return {
    state, checked, total, calls, when: [...new Set(when)], skip: [...new Set(skip)],
    notObserved: [...new Set(lists.flatMap((o) => o?.notObserved ?? []))], unmappedWrites: unmapped,
  }
}
