/**
 * Driver loop for TypeScript and JavaScript. Copy this file next to your own driver.ts:
 *
 *   import { drive } from './pathstorm.ts'
 *   await drive({
 *     reset: async () => { ... },                // put the database in the map's start state
 *     observe: async () => ({ stock: 1 }),       // read the real state, committed data only
 *     sql: async (text) => { ... },              // run the text on the code's own connection
 *     steps: { buy: () => buy(1) },              // call the real code, return true or false
 *   })
 *
 * A step returns what the code answered. It must not work out what the map expects.
 * An exception is reported as "could not compare", never as a refusal.
 * In the code under test, await point('name') marks a point that is not a database statement.
 */
import { createInterface } from 'node:readline'

type Maybe<T> = T | Promise<T>
export type Driver = {
  reset: () => Maybe<unknown>
  observe: () => Maybe<Record<string, unknown>>
  sql?: (text: string) => Maybe<unknown>
  steps: Record<string, () => Maybe<boolean>>
}

const write = process.stdout.write.bind(process.stdout)
const send = (message: object) => write('\n' + JSON.stringify(message) + '\n')
let current: number | null = null
let go: (() => void) | null = null

export async function point(name: string): Promise<void> {
  if (current === null) return
  const wait = new Promise<void>((done) => { go = done })
  send({ id: current, at: name })
  await wait
}

export async function drive(driver: Driver): Promise<void> {
  // The project's own prints go to stderr, so they cannot be mistaken for an answer.
  process.stdout.write = process.stderr.write.bind(process.stderr) as typeof process.stdout.write
  const answerTo = async (ask: { id: number; call: string; sql: string; step: string }) => {
    let answer: Record<string, unknown> = { id: ask.id }
    try {
      if (ask.call === 'hello') { await driver.sql?.(ask.sql); answer.steps = Object.keys(driver.steps) }
      else if (ask.call === 'reset') { await driver.reset(); answer.ok = true }
      else if (ask.call === 'observe') answer.state = await driver.observe()
      else if (ask.call === 'step') { current = ask.id; answer.accepted = await driver.steps[ask.step]!() }
    } catch (e) {
      answer = { id: ask.id, error: e instanceof Error ? `${e.name}: ${e.message}` : String(e) }
    }
    current = null
    send(answer)
  }
  for await (const line of createInterface({ input: process.stdin })) {
    const ask = JSON.parse(line)
    if (ask.call === 'go') go?.()
    else void answerTo(ask)
  }
  process.exit(0)
}
