/**
 * Plays one order of events on the real code. `pathstorm holds` starts it once per order, in the folder of the old or
 * the new code. As it stands it plays the small example in sample/. Change the three places marked CHANGE, then delete
 * sample/. Node runs this file as it is; if your code needs a loader, change "command", for example to "npx tsx ...".
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const env = process.env as Record<string, string>
const CASE = env.PATHSTORM_CASE, CALM = env.PATHSTORM_CALM === '1', EVIDENCE = env.PATHSTORM_EVIDENCE, TMP = env.PATHSTORM_TMP
const say = (line: string) => appendFileSync(EVIDENCE, `${line}\n`)
const said = (line: string) => readFileSync(EVIDENCE, 'utf8').split('\n').includes(line)
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))
/** The code under test, never the folder of this file. */
const load = (file: string) => import(pathToFileURL(join(process.cwd(), file)).href)

// ---- CHANGE 1: fresh data, and stand-ins for outside services only ------------------------------------------------
import { DatabaseSync } from 'node:sqlite'

function connect() {
  const db = new DatabaseSync(join(TMP, 'shop.db'))
  db.exec('PRAGMA busy_timeout = 5000')
  return db
}
const freshData = () => connect().exec('CREATE TABLE orders (id INTEGER PRIMARY KEY, paid INTEGER NOT NULL); INSERT INTO orders VALUES (1, 0)')
/** Stand-in for the payment service. Like the real one it takes the money once per key. */
const bank = {
  file: join(TMP, 'charges'),
  charges: () => (existsSync(bank.file) ? readFileSync(bank.file, 'utf8').split('\n').filter(Boolean) : []),
  charge(_order: number, key?: string) {
    if (!key || !bank.charges().includes(key)) appendFileSync(bank.file, `${key ?? 'no-key'}\n`)
    stand('charged')
  },
}

// ---- CHANGE 2: call the real entry points; stand('<write id>') right behind each write ----------------------------
// If your code awaits its calls, let the stand-ins be async and use `await sleep(10)` in stand().
async function act(_who: string): Promise<string> {
  const { pay } = await load('pay.ts'), db = connect()
  // Wraps the connection, so that the code itself stays as it is. Here "checkout" and "retry-job" call the same function.
  return pay({
    get: (sql: string, ...v: number[]) => db.prepare(sql).get(...v),
    run: (sql: string, ...v: number[]) => { db.prepare(sql).run(...v); if (sql.startsWith('UPDATE orders')) stand('marked') },
  }, bank, 1)
}

// ---- CHANGE 3: read the stored result -----------------------------------------------------------------------------
function result(): boolean {
  const taken = bank.charges().length, paid = (connect().prepare('SELECT paid FROM orders').get() as { paid: number }).paid, broken = taken > 1
  say(`rule ${broken ? 'broken' : 'holds'} charges=${taken}`)
  say(paid ? 'work finished the order is marked as paid' : 'work stuck the order is not paid')
  return broken
}

// ---- The rest can stay --------------------------------------------------------------------------------------------
const [, me, role, stopAt] = process.argv.slice(2)
/** In the child: stand still behind this write until the parent lets go, or kills. */
function stand(write: string) {
  if (stopAt !== write || said(`at ${me} ${write}`)) return
  say(`at ${me} ${write}`)
  while (!existsSync(join(TMP, `go-${me}`))) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10)
}
type Started = { child: ChildProcess; ended: Promise<string | null> }
function start(name: string, who: string, stop = '-'): Started {
  const child = spawn(process.execPath, [...process.execArgv, import.meta.filename, 'act', name, who, stop], { stdio: 'inherit' })
  return { child, ended: new Promise((done) => child.on('exit', (_c, signal) => done(signal))) }
}
async function until(line: string, a: Started) { while (!said(line) && a.child.exitCode === null) await sleep(10) }
async function overlap(stop: string, second: string) {
  const a = start('a', 'checkout', stop); await until(`at a ${stop}`, a)
  const b = start('b', second)
  // Otherwise it is done in a fraction of that time.
  if (await Promise.race([b.ended.then(() => false), sleep(3000).then(() => true)])) say('waited b')
  writeFileSync(join(TMP, 'go-a'), '')
  await a.ended; await b.ended
}
async function dies(stop: string) {
  const a = start('a', 'checkout', stop); await until(`at a ${stop}`, a)
  a.child.kill('SIGKILL')
  if (await a.ended === 'SIGKILL') say('killed a SIGKILL')
  await start('a2', 'retry-job').ended // what really starts again in your program
}
const once = () => start('a', 'checkout').ended
const PLAYS: Record<string, () => Promise<unknown>> = {
  'two-clicks': () => overlap('charged', 'checkout'),
  'job-meets-click': () => overlap('charged', 'retry-job'),
  'dies-charged': () => dies('charged'),
  'dies-marked': () => dies('marked'),
  'comes-twice': async () => { await once(); await start('b', 'checkout').ended },
}

if (process.argv[2] === 'act') {
  say(`begin ${me} ${role}`)
  const answer = await act(role!).catch((e: Error) => { console.error(e); return `error ${e.message}` })
  say(`end ${me} ${answer}`)
  process.exit(0)
}
freshData()
await (CALM ? once() : PLAYS[CASE!]!())
process.exit(result() ? 1 : 0)
