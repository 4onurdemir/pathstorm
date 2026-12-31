/**
 * Lets `pathstorm follow` play the plan on code/pay.mjs. The code knows nothing of it: the bank is passed in, so the
 * stand-in for the bank decides where the code stands still. The tool does the killing.
 */
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'

// From the folder the tool starts us in, so that the same driver runs the good and the wrong code.
const { openStore, pay, finishOpen } = await import(pathToFileURL(resolve('code/pay.mjs')).href)
const storeFile = join(process.env.PATHSTORM_TMP, 'shop.db'), bankFile = join(process.env.PATHSTORM_TMP, 'bank')
// A new line first: the project may have printed half a line before.
const say = (reply) => process.stdout.write(`\n${JSON.stringify(reply)}\n`)
const forEver = new Promise(() => {})

/** The bank. What it did stands in a file, for a bank does not forget when our process dies. */
const charges = () => (existsSync(bankFile) ? readFileSync(bankFile, 'utf8').trim().split('\n') : [])
const bank = {
  /** Called when the code asks for money. Resolve it to let the code go on. */
  door: null, afterCharge: null,
  async charge({ amount, key }) {
    await this.door?.()
    if (!key || !charges().some((line) => JSON.parse(line).key === key)) appendFileSync(bankFile, `${JSON.stringify({ amount, key })}\n`)
    await this.afterCharge?.()
  },
}

/** Read from the store with a connection of its own, which cannot see what is not yet written for good. */
function status() {
  const look = new DatabaseSync(storeFile, { readOnly: true }), row = look.prepare("SELECT state FROM payments WHERE order_id = 'order-1'").get()
  look.close()
  return { facts: { record: { open: 'Open', paid: 'Paid' }[row?.state] ?? 'None' }, notes: { taken: charges().length } }
}

let db, running
function open() { db?.close(); db = openStore(storeFile); running = null; bank.door = bank.afterCharge = null }

const steps = {
  /** The customer pays: pay() runs until it stands at the door of the bank. The rest of it is the step Charges. */
  async Asks() {
    let arrive, letIn
    const arrived = new Promise((r) => { arrive = r }), opened = new Promise((r) => { letIn = r })
    bank.door = () => { arrive('Accepted'); return opened }
    const done = pay(db, bank, 'order-1', 100), answer = await Promise.race([arrived, done.then(() => 'Known')])
    if (answer === 'Accepted') running = { done, letIn }
    return answer
  },
  /** pay() goes on. After a death nobody is waiting any more, and what runs at the start of the program takes over. */
  async Charges() {
    bank.door = null
    if (!running) return (await finishOpen(db, bank)) ? 'Charged' : 'Nothing'
    const { done, letIn } = running
    running = null
    letIn(); await done
    return 'Charged'
  },
}

for await (const line of createInterface({ input: process.stdin })) {
  const { id, do: what, step, stop } = JSON.parse(line)
  /** Say where we are and never come back. The tool kills this process then. */
  const standStill = () => { say({ id, stopped: stop }); return forEver }
  try {
    // For "start" the tool has emptied PATHSTORM_TMP. For "resume" it holds what the dead process has left.
    if (what !== 'step') { open(); say({ id, status: status() }); continue }
    if (stop === 'after-answer') bank.afterCharge = standStill
    const answer = await steps[step]()
    if (stop === 'after-write') await standStill()
    say({ id, answer, status: status() })
  } catch (e) { say({ id, error: e.message }) }
}
