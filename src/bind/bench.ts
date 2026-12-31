/** One checked database plus the driver processes ("lanes") that work on it. */
import { randomBytes } from 'node:crypto'
import { DriverProcess } from './driverProcess.ts'
import { MysqlClient } from './mysqlClient.ts'
import { MysqlProxy, type Point } from './mysqlProxy.ts'
import { assertTemporary, dbName, RefusedDatabase } from './safety.ts'
import { CannotCompare, messageOf, sleep, type DbTarget, type DriverCommand } from './types.ts'

export type Lane = {
  driver: DriverProcess
  proxy: MysqlProxy | null
  steps: string[]
  reset(): Promise<void>
  /** Holds the process at a point, whether the point is a statement or a marker in the code. */
  hold(point: Point): { reached: Promise<string>; release: () => void }
  close(): Promise<void>
}

export class Bench {
  readonly admin: MysqlClient | null
  readonly temporaryServer: boolean
  private db: DbTarget | null
  private lanes = new Set<Lane>()
  private opening = new Set<Promise<Lane>>()

  private constructor(db: DbTarget | null, admin: MysqlClient | null, temporaryServer: boolean) {
    this.db = db; this.admin = admin; this.temporaryServer = temporaryServer
  }

  static async open(db?: DbTarget, allowDatabase?: string): Promise<Bench> {
    if (!db) return new Bench(null, null, false)
    let admin: MysqlClient
    try { admin = await MysqlClient.open(db) } catch (e) { throw new CannotCompare(`cannot reach ${dbName(db)}: ${messageOf(e)}`) }
    try {
      if (/mariadb/i.test(admin.version)) throw new CannotCompare('MariaDB is not supported: its lock tables differ and were never tried')
      return new Bench(db, admin, (await assertTemporary(admin, db, allowDatabase)).temporaryServer)
    } catch (e) { admin.close(); throw e }
  }

  /** Processes still starting are remembered, so that `close` cannot miss one. */
  lane(spec: DriverCommand): Promise<Lane> {
    const lane = this.openLane(spec)
    this.opening.add(lane)
    const done = () => { this.opening.delete(lane) }
    lane.then(done, done)
    return lane
  }

  private async openLane(spec: DriverCommand): Promise<Lane> {
    const { db, admin } = this
    const proxy = db ? await MysqlProxy.open(db) : null
    const driver = new DriverProcess(spec, db && proxy ? {
      PATHSTORM_DB_HOST: '127.0.0.1', PATHSTORM_DB_PORT: String(proxy.port), PATHSTORM_DB_USER: db.user,
      PATHSTORM_DB_PASSWORD: db.password, PATHSTORM_DB_NAME: db.database,
    } : {})
    const lane: Lane = {
      driver, proxy, steps: [],
      reset: async () => {
        const before = proxy?.sent.length
        await driver.reset()
        if (proxy && proxy.sent.length === before) throw new RefusedDatabase('reset did not touch the given database; the code may be using another one')
      },
      hold: (point) => {
        if (!('marker' in point)) {
          if (!proxy) throw new CannotCompare('holding at a statement needs a database')
          return proxy.arm(point)
        }
        let reached!: (sql: string) => void, release = () => {}
        const seen = new Promise<string>((done) => { reached = done })
        let open = false
        driver.onMarker = (name, go) => {
          if (open || name !== point.marker) return go()
          release = go
          reached(`marker ${name}`)
        }
        return { reached: seen, release: () => { open = true; release() } }
      },
      close: async () => {
        this.lanes.delete(lane)
        await driver.close()
        // A killed process can leave its connection waiting inside the server, still holding locks.
        const ids = proxy?.connections ?? []
        if (admin && ids.length) {
          const left = () => admin.query(`SELECT PROCESSLIST_ID AS id FROM performance_schema.threads WHERE PROCESSLIST_ID IN (${ids.join(',')})`)
          for (let i = 0; i < 100; i++) {
            const open = await left()
            if (open.length === 0) break
            if (i % 10 === 2) for (const { id } of open) await admin.query(`KILL ${id}`).catch(() => {})
            await sleep(10)
          }
        }
        await proxy?.close()
      },
    }
    this.lanes.add(lane)
    try {
      const word = `pathstorm hello ${randomBytes(6).toString('hex')}`
      lane.steps = await driver.hello(`SELECT '${word}'`)
      if (proxy && !proxy.sent.some((s) => s.sql.includes(word))) {
        throw new RefusedDatabase('the driver did not use the database it was given (PATHSTORM_DB_*); nothing was reset')
      }
    } catch (e) { await driver.kill(); await lane.close(); throw e }
    return lane
  }

  async close(): Promise<void> {
    await Promise.allSettled([...this.opening])
    for (const lane of [...this.lanes]) { await lane.driver.kill(); await lane.close() }
    this.admin?.close()
  }
}
