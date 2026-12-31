/** The shop as a map, written from its rules and not from its code, exported in the agreed format. */
import type { State } from '../../src/bind/index.ts'

type Shop = { stock: number; ann: string; bob: string }
type Step = [string, (s: Shop) => Shop | null]

const forEach = (make: (who: 'ann' | 'bob') => Step[]): Step[] => [...make('ann'), ...make('bob')]
export const shopSteps = forEach((who) => [
  [`buy_${who}`, (s) => (s.stock > 0 && s[who] === 'none' ? { ...s, stock: s.stock - 1, [who]: 'paid' } : null)],
  [`cancel_${who}`, (s) => (s[who] === 'paid' ? { ...s, stock: s.stock + 1, [who]: 'cancelled' } : null)],
])

/** Walks every state and writes one line per state and step. `change` lets a test tamper with a line. */
export function exportMap(start: State, steps: [string, (s: any) => State | null][], extra: object = {}): string[] {
  const lines = [JSON.stringify({ type: 'head', schema: 1, mapHash: 'test', start, steps: steps.map(([id]) => id), ...extra })]
  const todo = [start], seen = new Set([JSON.stringify(start)])
  for (const from of todo) {
    for (const [step, run] of steps) {
      const to = run(from)
      lines.push(JSON.stringify({ from, step, accepted: to !== null, to: to ?? from }))
      if (to && !seen.has(JSON.stringify(to))) { seen.add(JSON.stringify(to)); todo.push(to) }
    }
  }
  return [...lines, JSON.stringify({ type: 'end', transitions: lines.length - 1 })]
}

export const shopMap = () => exportMap({ stock: 1, ann: 'none', bob: 'none' }, shopSteps)
