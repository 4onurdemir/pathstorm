/**
 * Compares what the database says was written with the writes the map knows.
 * Two sources: the general statement log, which also shows statements inside triggers and procedures,
 * and a checksum of every table before and after a call, which sees tables that change without being
 * the first one a statement names (multi-table updates, cascading foreign keys). Commits are counted from what the process itself sent.
 */
import type { MysqlClient } from './mysqlClient.ts'
import type { MysqlProxy } from './mysqlProxy.ts'
import { CannotCompare } from './types.ts'

/** Per map step, the writes it stands for: "insert orders", "update items", "delete carts". */
export type KnownWrites = Record<string, string[]>
/** "change audit" with no statement means: the table differs afterwards, and no statement names it first.
 *  `path`: the accepted calls since the reset, ending with the one that wrote. */
export type UnknownWrite = { call: string; write: string; statement: string | null; path: string[] }
export type SplitWrite = { call: string; commits: number; mapSteps: number; statements: string[]; path: string[] }
export type WriteReport = { unknown: UnknownWrite[]; split: SplitWrite[]; neverSeen: string[]; statements: number }

const NAME = '((?:`[^`]+`|[\\w$]+)(?:\\s*\\.\\s*(?:`[^`]+`|[\\w$]+))?)'
const WRITES: [RegExp, string][] = [
  [new RegExp(`^(?:insert|replace)\\s+(?:(?:low_priority|delayed|high_priority|ignore)\\s+)*(?:into\\s+)?${NAME}`, 'i'), 'insert'],
  [new RegExp(`^update\\s+(?:(?:low_priority|ignore)\\s+)*${NAME}`, 'i'), 'update'],
  [new RegExp(`^delete\\s+(?:(?:low_priority|quick|ignore)\\s+)*from\\s+${NAME}`, 'i'), 'delete'],
  [new RegExp(`^truncate\\s+(?:table\\s+)?${NAME}`, 'i'), 'delete'],
  [new RegExp(`^load\\s+(?:data|xml)\\b.*?\\binto\\s+table\\s+${NAME}`, 'is'), 'insert'],
  [new RegExp(`^(?:create|drop|alter|rename)\\s+table\\s+(?:if\\s+(?:not\\s+)?exists\\s+)?${NAME}`, 'i'), 'change table'],
  [new RegExp(`^with\\b.*?\\bupdate\\s+${NAME}`, 'is'), 'update'],
  [new RegExp(`^with\\b.*?\\bdelete\\s+from\\s+${NAME}`, 'is'), 'delete'],
]

const bare = (sql: string) => sql.replace(/\/\*(?!!)[\s\S]*?\*\//g, ' ').replace(/^(?:\s|--[^\n]*\n|#[^\n]*\n|\()+/, '')

/** "update items" for an UPDATE on items, null for anything that is not a write. */
export function writeOf(sql: string): string | null {
  const text = bare(sql)
  for (const [pattern, verb] of WRITES) {
    const hit = pattern.exec(text)
    if (hit) return `${verb} ${hit[1]!.replace(/`/g, '').split('.').pop()!.trim().toLowerCase()}`
  }
  return null
}

/** Counts how many separate commits held a write. Follows autocommit and BEGIN per connection. */
export class CommitCounter {
  private open = new Map<number, { auto: boolean; inside: boolean; writes: boolean }>()
  commits = 0
  private end(c: { inside: boolean; writes: boolean }, keep: boolean) { if (keep && c.writes) this.commits++; c.inside = false; c.writes = false }
  add(connection: number, sql: string) {
    const c = this.open.get(connection) ?? { auto: true, inside: false, writes: false }
    this.open.set(connection, c)
    const text = bare(sql)
    const auto = /^set\s+(?:session\s+|@@(?:session\.)?)?autocommit\s*=\s*(\w+)/i.exec(text)
    if (auto) { c.auto = /^(1|on|true)$/i.test(auto[1]!); if (c.auto) this.end(c, true) }
    else if (/^(begin|start\s+transaction)\b/i.test(text)) { this.end(c, true); c.inside = true }
    else if (/^commit\b/i.test(text)) this.end(c, true)
    else if (/^rollback\b(?!\s+(?:work\s+)?to\b)/i.test(text)) this.end(c, false)
    else if (writeOf(sql)) { c.writes = true; if (c.auto && !c.inside) this.end(c, true) }
  }
}

/** The log table has no index: every look reads all of it. After so many looks it is changed for an empty one. */
const LOOKS_PER_TABLE = 20

export class WriteLog {
  private admin: MysqlClient
  private known: KnownWrites
  private saved: { log: string; output: string } | null = null
  private read = 0
  private looks = 0
  private sums = new Map<string, string | null>()
  private commits = new CommitCounter()
  private sent = 0
  private seen = new Set<string>()
  private unknown = new Map<string, UnknownWrite>()
  private split = new Map<string, SplitWrite>()
  private statements = 0

  constructor(admin: MysqlClient, known: KnownWrites) { this.admin = admin; this.known = known }

  async start(temporaryServer: boolean): Promise<void> {
    if (!temporaryServer) throw new CannotCompare('the write log turns on a server-wide setting, so it runs on a temporary server only')
    const [row] = await this.admin.query('SELECT @@global.general_log AS log, @@global.log_output AS output')
    this.saved = { log: row!.log!, output: row!.output! }
    await this.admin.query("SET GLOBAL log_output = 'TABLE'")
    // Our own questions are no writes of the code; without them the log stays short.
    await this.admin.query('SET SESSION sql_log_off = 1')
    await this.admin.query('SET GLOBAL general_log = 1')
  }

  async stop(): Promise<void> {
    if (!this.saved) return
    await this.admin.query(`SET GLOBAL general_log = ${this.saved.log}`)
    await this.admin.query(`SET GLOBAL log_output = '${this.saved.output}'`)
    await this.admin.query('SET SESSION sql_log_off = 0')
    this.saved = null
  }

  private async checksums(): Promise<Map<string, string | null>> {
    const names = await this.admin.query("SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE'")
    if (names.length === 0) return new Map()
    const rows = await this.admin.query(`CHECKSUM TABLE ${names.map((r) => `\`${r.name!.replace(/`/g, '``')}\``).join(', ')}`)
    return new Map(rows.map((r) => [r.Table!.slice(r.Table!.indexOf('.') + 1).toLowerCase(), r.Checksum!]))
  }

  private async fresh(connections: number[]): Promise<{ sql: string }[]> {
    if (connections.length === 0) return []
    const said = async (table: string) => {
      const rows = await this.admin.query(`SELECT CONVERT(argument USING utf8mb4) AS text FROM mysql.${table}
        WHERE command_type IN ('Query', 'Execute') AND thread_id IN (${connections.join(',')})`)
      const out = rows.slice(this.read).map((r) => ({ sql: r.text ?? '' }))
      this.read = rows.length
      return out
    }
    if (++this.looks % LOOKS_PER_TABLE !== 0) return said('general_log')
    // The server changes both names in one move, so a statement stands in the old table or in the new one, never in none.
    await this.admin.query('CREATE TABLE mysql.pathstorm_next LIKE mysql.general_log')
    await this.admin.query('RENAME TABLE mysql.general_log TO mysql.pathstorm_last, mysql.pathstorm_next TO mysql.general_log')
    const out = await said('pathstorm_last')
    await this.admin.query('DROP TABLE mysql.pathstorm_last')
    this.read = 0
    return out
  }

  private count(sent: MysqlProxy['sent']): { commits: number; writes: string[] } {
    const before = this.commits.commits, now = sent.slice(this.sent)
    this.sent = sent.length
    for (const s of now) this.commits.add(s.connection, s.sql)
    return { commits: this.commits.commits - before, writes: now.map((s) => s.sql).filter(writeOf) }
  }

  /** Forgets what happened since the last call, for example a reset. */
  async skip({ connections, sent }: MysqlProxy): Promise<void> {
    await this.fresh(connections)
    this.count(sent)
    this.sums = await this.checksums()
  }

  async after(call: string, mapSteps: string[], path: string[], { connections, sent }: MysqlProxy): Promise<void> {
    const known = new Set(mapSteps.flatMap((s) => this.known[s] ?? []).map((w) => w.toLowerCase().replace(/\s+/g, ' ')))
    const report = (write: string, statement: string | null) => {
      this.seen.add(`${call}\n${write}`)
      if (!known.has(write) && !this.unknown.has(`${call}\n${write}`)) this.unknown.set(`${call}\n${write}`, { call, write, statement, path })
    }
    const said = await this.fresh(connections)
    for (const { sql } of said) {
      const write = writeOf(sql)
      if (write) report(write, sql)
    }
    const { commits, writes } = this.count(sent)
    this.statements += said.length
    const now = await this.checksums()
    const named = new Set([...known, ...said.map((s) => writeOf(s.sql) ?? '')].map((w) => w.split(' ').pop()))
    for (const [table, sum] of now) if (sum !== this.sums.get(table) && !named.has(table)) report(`change ${table}`, null)
    this.sums = now
    if (commits > mapSteps.length && !this.split.has(call)) {
      this.split.set(call, { call, commits, mapSteps: mapSteps.length, statements: writes, path })
    }
  }

  report(calls: { name: string; steps: string[] }[]): WriteReport {
    const neverSeen = calls.flatMap((c) => [...new Set(c.steps.flatMap((s) => this.known[s] ?? []))]
      .filter((w) => !this.seen.has(`${c.name}\n${w.toLowerCase().replace(/\s+/g, ' ')}`)).map((w) => `${c.name}: ${w}`))
    return { unknown: [...this.unknown.values()], split: [...this.split.values()], neverSeen, statements: this.statements }
  }
}
