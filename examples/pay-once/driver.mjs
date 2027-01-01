/**
 * Lets `pathstorm follow` play plan.json on code/pay.mjs. The code knows nothing of it: the bank is passed in, so the stand-in for
 * the bank decides how far a call of the code gets. The tool does the killing.
 */
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'

// From the folder the tool starts us in, so that the same driver runs the good and the wrong code.
const { openShop, pay, resume } = await import(pathToFileURL(resolve('code/pay.mjs')).href)
const storeFile = join(process.env.PATHSTORM_TMP, 'shop.db'), bankFile = join(process.env.PATHSTORM_TMP, 'bank')
// A new line first: the project may have printed half a line before.
const say = (reply) => process.stdout.write(`\n${JSON.stringify(reply)}\n`)
const gate = () => { let open; const passed = new Promise((r) => { open = r }); return { open, passed } }

/** The keys the bank took money for. They stand in a file, for a bank does not forget when our process dies. */
const taken = () => (existsSync(bankFile) ? readFileSync(bankFile, 'utf8').trim().split('\n') : [])
/** The calls that wait at the bank: `Checked` before it takes the money, `Charged` while its answer is on the way. `coming`: whose call is next. */
let shop, calls, coming, arrived
const bank = {
  async charge({ key }) {
    const call = calls[coming] = { at: 'Checked', ask: gate(), took: gate(), answer: gate() }
    arrived.open()
    await call.ask.passed
    call.money = !taken().includes(key)
    if (call.money) appendFileSync(bankFile, `${key}\n`)
    call.at = 'Charged'; call.took.open()
    await call.answer.passed
  },
}

/** The orders are read with a connection of its own, which cannot see what is not yet written for good. */
function status() {
  const look = new DatabaseSync(storeFile, { readOnly: true }), row = look.prepare("SELECT paid FROM orders WHERE id = 'order-1'").get(), times = taken().length
  look.close()
  return {
    facts: { first: calls.first?.at ?? 'None', second: calls.second?.at ?? 'None', saved: Boolean(row), paid: row?.paid === 1, bank_knows: times > 0 },
    notes: { taken: ['None', 'One', 'Two'][times] ?? `${times} times` },
  }
}

/** Runs the code until it stands at the bank or is done. */
async function begin(who, run) {
  coming = who; arrived = gate()
  const before = calls[who], done = run()
  await Promise.race([arrived.passed, done])
  if (calls[who] !== before) calls[who].done = done
  return 'Nothing'
}
async function charges(who) {
  const call = calls[who]
  if (call?.at !== 'Checked') return 'Nothing'
  call.ask.open(); await call.took.passed
  return { name: 'Asks', parts: { money_taken: call.money } }
}
/** The answer of the bank gets through, and the code goes on to its end. */
async function records(who) {
  const call = calls[who]
  if (call?.at === 'Charged') { call.answer.open(); await call.done; calls[who] = null }
  return 'Nothing'
}
const steps = {
  RequestComes: () => begin('first', () => pay(shop, 'order-1', 100, 1)), SameRequestComesAgain: () => begin('second', () => pay(shop, 'order-1', 100, 2)),
  FirstCharges: () => charges('first'), SecondCharges: () => charges('second'), FirstRecords: () => records('first'), SecondRecords: () => records('second'),
  WorkerResumes: () => begin('first', () => resume(shop)),
}

for await (const line of createInterface({ input: process.stdin })) {
  const { id, do: what, step, stop } = JSON.parse(line)
  try {
    // For "start" the tool has emptied PATHSTORM_TMP. For "resume" it holds what the dead process has left.
    if (what !== 'step') { shop?.db.close(); shop = openShop(storeFile, bank); calls = {}; say({ id, status: status() }); continue }
    // "after-write": all that is written before the bank is asked is in memory, so the code stands still where it is, at its door.
    const answer = stop === 'after-write' ? 'Nothing' : await steps[step]()
    // The code waits at the bank for ever, for nobody opens a gate any more. The tool kills this process now.
    if (stop) say({ id, stopped: stop }); else say({ id, answer, status: status() })
  } catch (e) { say({ id, error: e.message }) }
}
