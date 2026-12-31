/** Shared shapes of the binding part. */
export type Value = string | number | boolean | null | Value[] | { [key: string]: Value }
export type State = Record<string, Value>

/** Where the code under test finds its database. MySQL over TCP only. */
export type DbTarget = { host: string; port: number; user: string; password: string; database: string }

export type DriverCommand = {
  command: string[]
  cwd: string
  env?: Record<string, string>
  /** Milliseconds one driver call may take. Default 10000. */
  timeoutMs?: number
}

/** Setup, import, compile, protocol or timeout trouble. Never evidence about a rule. */
export class CannotCompare extends Error {}

/** Key order never matters; everything else does. */
export function canonical(value: Value | undefined): string {
  if (value === undefined) return 'undefined'
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (value !== null && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`
  }
  return JSON.stringify(value)
}

export const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))
export const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))
