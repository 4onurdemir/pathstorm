// Plays the orders of the settings file, and those the tool makes itself, on whatever src/pay.mjs lies in this folder.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const { PATHSTORM_CASE: order, PATHSTORM_KIND: kind, PATHSTORM_AT: stop, PATHSTORM_WRITER: other, PATHSTORM_CALM: calm, PATHSTORM_EVIDENCE: file } = process.env
const say = (line) => appendFileSync(file, `${line}\n`)
const { pay } = await import(pathToFileURL(join(process.cwd(), 'src/pay.mjs')).href)

const db = { charges: [], paid: false, claimedBy: null, dead: new Set() }
/** `stopAt`: after this write the process waits until it is let go, or for ever. */
function storeOf(name, stopAt, reached, go) {
  const after = async (write) => { if (write === stopAt) { say(`at ${name} ${write}`); reached(); await go } }
  return {
    isPaid: async () => db.paid,
    claim: async (_o, { fromTheDead }) => { if (db.claimedBy && !(fromTheDead && db.dead.has(db.claimedBy))) return false; db.claimedBy = name; return true },
    charge: async (_o, { key } = {}) => { if (!key || !db.charges.some((c) => c.key === key)) db.charges.push({ key }); await after('charged') },
    markPaid: async () => { db.paid = true; await after('marked') },
  }
}
function start(name, what, stopAt) {
  let reached, go
  const at = new Promise((r) => { reached = r }), gate = new Promise((r) => { go = r })
  say(`begin ${name} ${what}`)
  const done = pay(storeOf(name, stopAt, reached, gate), 'o1').then((answer) => { say(`end ${name} ${answer}`) })
  return { at, go, done }
}
function finish() {
  const broken = db.charges.length > 1
  say(`rule ${broken ? 'broken' : 'holds'} charges=${db.charges.length}`)
  say(db.paid ? 'work finished the order is marked paid' : 'work stuck the order is not paid and nobody comes back')
  if (!calm && kind === 'second-writer') say(db.paid ? 'theirs kept the order is marked paid' : 'theirs lost the order is not paid')
  process.exit(broken ? 1 : 0)
}
const nth = () => { const f = 'count', n = existsSync(f) ? Number(readFileSync(f, 'utf8')) : 0; writeFileSync(f, String(n + 1)); return n }

const plays = {
  overlap: async (writer = 'checkout', write = 'charged') => { const a = start('a', 'checkout', write); await a.at; await start('b', writer).done; a.go(); await a.done },
  job: () => plays.overlap('retry-job'),
  dies: async (write) => { const a = start('a', 'checkout', write); await a.at; db.dead.add('a'); say('killed a abandoned'); await start('a2', 'checkout').done },
  'dies-charged': () => plays.dies('charged'), 'dies-marked': () => plays.dies('marked'),
  twice: async () => { await start('a', 'checkout').done; await start('b', 'checkout').done },
  // Mistakes a test can make.
  empty: async () => { await start('a', 'checkout').done; await start('b', 'retry-job').done },
  flaky: async () => { await plays.twice(); if (nth() % 2) db.charges.push({}, {}) },
  hangs: async () => { start('a', 'checkout'); setInterval(() => {}, 1000); await new Promise(() => {}) },
  crashes: async () => { start('a', 'checkout'); throw new Error('cannot reach the database') },
  'always-red': async () => { await plays.twice(); db.charges.push({}, {}) },
  exception: async () => { const a = start('a', 'checkout', 'charged'); await a.at; say('killed a exception'); await start('a2', 'checkout').done },
}
if (calm) { await start('a', 'checkout').done; if (order === 'always-red') db.charges.push({}, {}) } else await (plays[order] ?? { 'second-writer': () => plays.overlap(other, stop), dies: () => plays.dies(stop) }[kind])()
finish()
