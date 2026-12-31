/**
 * Sits between one driver process and the database. It gives three things without touching the
 * project's code: which connections belong to the process, which statements it sent, and the power to
 * hold it exactly before or after a chosen statement.
 */
import { createServer, connect, type Server, type Socket } from 'node:net'
import { packet, PacketReader } from './mysqlClient.ts'
import type { DbTarget } from './types.ts'

/**
 * `before`/`after`: a regular expression (ignoring case) matched against the statement text.
 * `marker`: a name the code itself announces through the driver.
 * `statement`: the n-th statement of the step, counted from 1, held before it is sent.
 */
export type Point = { before: string } | { after: string } | { marker: string } | { statement: number }

type Hold = { point: Point; reached: (sql: string) => void; release: Promise<void> }

export class MysqlProxy {
  private server: Server
  private sockets = new Set<Socket>()
  private hold: Hold | null = null
  private count = 0
  /** Database connection ids opened by this process, oldest first. */
  connections: number[] = []
  /** What the process sent, in order, with the connection it used. */
  sent: { connection: number; sql: string }[] = []
  port = 0

  private constructor(server: Server) { this.server = server }

  static async open(db: DbTarget): Promise<MysqlProxy> {
    const server = createServer()
    const proxy = new MysqlProxy(server)
    server.on('connection', (client) => proxy.join(client, db))
    await new Promise<void>((done, fail) => server.once('error', fail).listen(0, '127.0.0.1', done))
    proxy.port = (server.address() as { port: number }).port
    return proxy
  }

  /** Counting for `statement` points starts here. `reached` resolves when the process is held. */
  arm(point: Point): { reached: Promise<string>; release: () => void } {
    let release!: () => void, reached!: (sql: string) => void
    const seen = new Promise<string>((done) => { reached = done })
    this.count = 0
    const hold: Hold = { point, reached, release: new Promise<void>((done) => { release = done }) }
    this.hold = hold
    // The next point may already be armed when this one lets go.
    return { reached: seen, release: () => { if (this.hold === hold) this.hold = null; release() } }
  }

  private take(connection: number, sql: string): { hold: Hold; after: boolean } | null {
    this.sent.push({ connection, sql })
    this.count++
    const hold = this.hold
    if (!hold || 'marker' in hold.point) return null
    const p = hold.point
    const hit = 'statement' in p ? p.statement === this.count : new RegExp('before' in p ? p.before : p.after, 'i').test(sql)
    if (!hit) return null
    this.hold = null
    return { hold, after: 'after' in p }
  }

  private join(client: Socket, db: DbTarget) {
    const server = connect({ host: db.host, port: db.port })
    for (const [a, b] of [[client, server], [server, client]] as const) {
      this.sockets.add(a)
      a.setNoDelay(true)
      a.on('error', () => b.destroy())
      a.on('close', () => { this.sockets.delete(a); b.destroy() })
    }
    const fromClient = new PacketReader(), prepared = new Map<number, string>()
    let id = 0, greeting: Buffer | null = Buffer.alloc(0)
    let preparing: string | null = null, prepareReply: Buffer = Buffer.alloc(0)
    let answered: Hold | null = null
    let toServer = Promise.resolve(), toClient = Promise.resolve()

    server.on('data', (chunk: Buffer) => {
      if (greeting) {
        greeting = Buffer.concat([greeting, chunk])
        const [hello] = new PacketReader().push(greeting)
        if (!hello) return
        if (hello.body[0] !== 10) { client.write(greeting); return } // the server refused with an error
        greeting = null
        id = hello.body.readUInt32LE(hello.body.indexOf(0, 1) + 1)
        this.connections.push(id)
        client.write(packet(hello.seq, this.greet(Buffer.from(hello.body))))
        return
      }
      if (preparing !== null) {
        prepareReply = Buffer.concat([prepareReply, chunk])
        if (prepareReply.length >= 9) {
          if (prepareReply[4] === 0) prepared.set(prepareReply.readUInt32LE(5), preparing)
          preparing = null
          prepareReply = Buffer.alloc(0)
        }
      }
      if (answered) {
        const hold = answered
        answered = null
        toClient = toClient.then(() => { hold.reached('after'); return hold.release })
      }
      toClient = toClient.then(() => { client.write(chunk) })
    })

    client.on('data', (chunk: Buffer) => {
      for (const { seq, body } of fromClient.push(chunk)) {
        toServer = toServer.then(async () => {
          if (seq === 0) {
            let sql: string | null = null
            if (body[0] === 0x03) sql = body.toString('utf8', 1)
            if (body[0] === 0x17) sql = prepared.get(body.readUInt32LE(1)) ?? null
            if (body[0] === 0x16) { preparing = body.toString('utf8', 1); prepareReply = Buffer.alloc(0) }
            const hit = sql === null ? null : this.take(id, sql)
            if (hit?.after) answered = hit.hold
            else if (hit) { hit.hold.reached(sql!); await hit.hold.release }
          }
          server.write(packet(seq, body))
        })
      }
    })
  }

  /** Turns off encryption, compression and query attributes. */
  private greet(body: Buffer): Buffer {
    const at = body.indexOf(0, 1) + 1
    const low = at + 13, high = at + 18
    body.writeUInt16LE(body.readUInt16LE(low) & ~((1 << 11) | (1 << 5)), low)
    body.writeUInt16LE(body.readUInt16LE(high) & ~((1 << 10) | (1 << 11)), high)
    return body
  }

  async close(): Promise<void> {
    this.hold = null
    for (const s of this.sockets) s.destroy()
    await new Promise<void>((done) => this.server.close(() => done()))
  }
}
