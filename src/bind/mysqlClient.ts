/**
 * A very small MySQL client: text queries over TCP, nothing else. It exists so that the tool can ask
 * the database about locks, its statement log and its own identity without a runtime dependency.
 */
import { connect, type Socket } from 'node:net'
import { constants, createHash, publicEncrypt } from 'node:crypto'
import { CannotCompare, type DbTarget } from './types.ts'

export type Row = Record<string, string | null>
type Packet = { seq: number; body: Buffer }

/** Cuts a byte stream into MySQL packets. */
export class PacketReader {
  private rest: Buffer = Buffer.alloc(0)
  push(chunk: Buffer): Packet[] {
    this.rest = this.rest.length ? Buffer.concat([this.rest, chunk]) : chunk
    const out: Packet[] = []
    while (this.rest.length >= 4) {
      const size = this.rest.readUIntLE(0, 3)
      if (this.rest.length < 4 + size) break
      out.push({ seq: this.rest[3]!, body: this.rest.subarray(4, 4 + size) })
      this.rest = this.rest.subarray(4 + size)
    }
    return out
  }
}

export function packet(seq: number, body: Buffer): Buffer {
  const head = Buffer.alloc(4)
  head.writeUIntLE(body.length, 0, 3)
  head[3] = seq
  return Buffer.concat([head, body])
}

const hash = (name: string, ...parts: Buffer[]) => parts.reduce((h, p) => h.update(p), createHash(name)).digest()
const xor = (a: Buffer, b: Buffer) => Buffer.from(a.map((byte, i) => byte ^ b[i % b.length]!))

function proof(plugin: string, password: string, nonce: Buffer): Buffer {
  if (password === '') return Buffer.alloc(0)
  const pw = Buffer.from(password)
  if (plugin === 'mysql_native_password') return xor(hash('sha1', pw), hash('sha1', nonce, hash('sha1', hash('sha1', pw))))
  if (plugin === 'caching_sha2_password') return xor(hash('sha256', pw), hash('sha256', hash('sha256', hash('sha256', pw)), nonce))
  throw new CannotCompare(`the database asks for the login method ${plugin}, which this tool does not know`)
}

function serverError(body: Buffer): Error {
  return new Error(`MySQL ${body.readUInt16LE(1)}: ${body.subarray(9).toString()}`)
}

function lengthAt(b: Buffer, at: number): [number | null, number] {
  const first = b[at]!
  if (first < 0xfb) return [first, at + 1]
  if (first === 0xfb) return [null, at + 1]
  if (first === 0xfc) return [b.readUInt16LE(at + 1), at + 3]
  if (first === 0xfd) return [b.readUIntLE(at + 1, 3), at + 4]
  return [Number(b.readBigUInt64LE(at + 1)), at + 9]
}

function textAt(b: Buffer, at: number): [string | null, number] {
  const [size, from] = lengthAt(b, at)
  return size === null ? [null, from] : [b.toString('utf8', from, from + size), from + size]
}

export class MysqlClient {
  private socket: Socket
  private reader = new PacketReader()
  private queue: Packet[] = []
  private wake: (() => void) | null = null
  private dead: Error | null = null
  private last: Promise<unknown> = Promise.resolve()
  version = ''

  private constructor(socket: Socket) {
    this.socket = socket
    const fail = (e: Error) => { this.dead ??= e; this.wake?.() }
    socket.on('data', (d: Buffer) => { this.queue.push(...this.reader.push(d)); this.wake?.() })
    socket.on('error', fail)
    socket.on('close', () => fail(new Error('the database closed the connection')))
  }

  static async open(db: DbTarget): Promise<MysqlClient> {
    const client = new MysqlClient(connect({ host: db.host, port: db.port }))
    try { await client.login(db) } catch (e) { client.close(); throw e }
    return client
  }

  private async read(): Promise<Packet> {
    while (this.queue.length === 0) {
      if (this.dead) throw this.dead
      await new Promise<void>((done) => { this.wake = done })
      this.wake = null
    }
    return this.queue.shift()!
  }

  private async login(db: DbTarget) {
    const hello = (await this.read()).body
    if (hello[0] === 0xff) throw serverError(hello)
    const zero = hello.indexOf(0, 1)
    this.version = hello.toString('utf8', 1, zero)
    const at = zero + 1
    let nonce = Buffer.concat([hello.subarray(at + 4, at + 12), hello.subarray(at + 31, at + 43)])
    let plugin = hello.toString('utf8', at + 44).replace(/\0.*$/s, '') || 'mysql_native_password'
    // LONG_PASSWORD, CONNECT_WITH_DB, PROTOCOL_41, TRANSACTIONS, SECURE_CONNECTION, PLUGIN_AUTH
    const flags = 0x1 | 0x8 | 0x200 | 0x2000 | 0x8000 | 0x80000
    const head = Buffer.alloc(32)
    head.writeUInt32LE(flags, 0); head.writeUInt32LE(0xffffff, 4); head[8] = 45
    const answer = proof(plugin, db.password, nonce)
    this.socket.write(packet(1, Buffer.concat([
      head, Buffer.from(db.user + '\0'), Buffer.from([answer.length]), answer, Buffer.from(db.database + '\0'), Buffer.from(plugin + '\0'),
    ])))
    for (;;) {
      const { seq, body } = await this.read()
      if (body[0] === 0x00) return
      if (body[0] === 0xff) throw serverError(body)
      if (body[0] === 0xfe) {
        const end = body.indexOf(0, 1)
        plugin = body.toString('utf8', 1, end)
        nonce = Buffer.from(body.subarray(end + 1, end + 21))
        this.socket.write(packet(seq + 1, proof(plugin, db.password, nonce)))
      } else if (body[0] === 0x01 && body[1] === 0x04) {
        this.socket.write(packet(seq + 1, Buffer.from([2])))
        const key = await this.read()
        const secret = xor(Buffer.from(db.password + '\0'), nonce)
        this.socket.write(packet(key.seq + 1, publicEncrypt({ key: key.body.subarray(1), padding: constants.RSA_PKCS1_OAEP_PADDING }, secret)))
      }
    }
  }

  /** One statement at a time; later calls wait for earlier ones. */
  query(sql: string): Promise<Row[]> {
    const run = this.last.then(() => this.run(sql))
    this.last = run.catch(() => {})
    return run
  }

  private async run(sql: string): Promise<Row[]> {
    if (this.dead) throw this.dead
    this.socket.write(packet(0, Buffer.concat([Buffer.from([3]), Buffer.from(sql)])))
    const first = (await this.read()).body
    if (first[0] === 0xff) throw serverError(first)
    if (first[0] === 0x00) return []
    const names: string[] = []
    for (let i = lengthAt(first, 0)[0]!; i > 0; i--) {
      const column = (await this.read()).body
      let at = 0, text: string | null = ''
      for (let field = 0; field < 5; field++) [text, at] = textAt(column, at)
      names.push(text!)
    }
    await this.read()
    const rows: Row[] = []
    for (;;) {
      const { body } = await this.read()
      if (body[0] === 0xfe && body.length < 9) return rows
      if (body[0] === 0xff) throw serverError(body)
      const row: Row = {}
      let at = 0
      for (const name of names) [row[name], at] = textAt(body, at) as [string | null, number]
      rows.push(row)
    }
  }

  close() { this.socket.destroy() }
}
