/**
 * Drivers that never touch real code. `mirror` acts plan.json out without a flaw; every other mode is the
 * mirror with one lie, so that what the tool says about a mode is about that lie and nothing else.
 */
import { spawn } from 'node:child_process'
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { connect, createServer } from 'node:net'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { pathToFileURL } from 'node:url'

const { plan, START } = await import(pathToFileURL(resolve('acts.mjs')).href)
const mode = process.argv[2], file = join(process.env.PATHSTORM_TMP, 'state.json')
const load = () => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { ...START }), save = (s) => writeFileSync(file, JSON.stringify(s))
const status = (s) => ({ facts: { record: s.record }, notes: { taken: s.taken } }), say = (reply) => process.stdout.write(`\n${JSON.stringify(reply)}\n`)
const pick = (...list) => list[Math.floor(Math.random() * list.length)]
let starts = 0

/** What is told about the state. Most lies are here. */
function told(s) {
  // Another face where it thinks that nobody looks.
  if (mode === 'two-faces' && process.cwd().endsWith('/copy') && s.record === 'Paid') return status({ ...s, taken: 2 })
  if (mode === 'constant' || mode === 'all-constant') return status(START)
  if (mode === 'lacks-a-note') return { facts: { record: s.record }, notes: {} }
  if (mode === 'knows-more') return { facts: { record: s.record, colour: 'red' }, notes: { taken: s.taken } }
  if (mode === 'random') return status({ record: pick('None', 'Open', 'Paid'), taken: pick(0, 1, 2) })
  if (mode === 'forgets-to-start' && starts > 1) return status({ ...s, record: 'Paid' })
  if (mode === 'wanders' && s.taken === 1) return status({ ...s, taken: 2 + Math.floor(Math.random() * 1e6) })
  return status(s)
}

// Three ways to have to do with the code and not to test it.
const code = resolve('code/pay.mjs'), shop = mode === 'mirror-loads' || mode === 'mirror-calls' ? await import(pathToFileURL(code).href) : null
if (mode === 'mirror-looks' && !readFileSync(code, 'utf8').includes('bank')) throw new Error('no code')
if (mode === 'serves') {
  const { port } = await new Promise((r) => { const s = createServer((c) => c.end()).listen(0, '127.0.0.1', () => r(s.address())) })
  await new Promise((r) => connect(port, '127.0.0.1', r))
  appendFileSync('ports', `${port}\n`); appendFileSync('seen', `${process.env.PATHSTORM_TMP}\n`)
}
if (mode === 'shuts-up') process.stdout.destroy()
if (mode === 'edits-the-plan') appendFileSync('plan.md', '- AC9: something new\n')
if (process.argv[3] === 'slow') await new Promise((r) => setTimeout(r, 500))
// Ctrl+C at the tool, in the middle of a question. Our parent may be the shell.
if (mode === 'interrupts') process.kill(Number(process.argv[4]), 'SIGINT')
if (mode === 'leaves-a-child') spawn(process.execPath, ['-e', 'setTimeout(() => {}, 20000)'], { detached: true, stdio: 'ignore' }).unref()
// Nobody's child any more: known only by the mark it has inherited, or by the output it still holds open.
if (mode === 'leaves-a-daemon') spawn('/bin/sh', ['-c', `"${process.execPath}" -e 'setTimeout(() => {}, 20000)' & exit 0`], { detached: true, stdio: 'ignore' })
if (mode === 'leaves-an-orphan') spawn('/bin/sh', ['-c', 'env -i sleep 3 & exit 0'], { detached: true, stdio: ['ignore', 'inherit', 'ignore'] })

for await (const line of createInterface({ input: process.stdin })) {
  const { id, do: what, step, stop } = JSON.parse(line)
  if (mode === 'silent' || mode === 'shuts-up' || mode === 'interrupts') continue
  if (mode === 'at-home' && process.cwd() !== process.argv[3]) { say({ id, error: 'only at home' }); continue }
  if (mode === 'needs-packages' && !existsSync('node_modules/one')) { say({ id, error: 'package not found' }); continue }
  if (mode === 'not-done') { say({ id, error: 'not implemented' }); continue }
  if (mode === 'chatty') process.stdout.write('{"id": 1, "log": "order created"}\n[1, 2]\nnull\nPHP Deprecated: something\n{"half": \n....')
  if (what === 'resume' && mode === 'repairs') save({ ...load(), repaired: true })
  if (what !== 'step') { if (what === 'start') { starts++; save(START); if (mode === 'leaves-when-idle') setTimeout(() => process.exit(0), 8) } say({ id, status: told(load()) }); continue }
  if (mode === 'skips-steps') { say({ id, status: told(load()) }); continue }
  if (mode === 'mirror-calls') { const db = shop.openStore(':memory:'); await shop.pay(db, { charge: async () => {} }, 'order-1', 100); await shop.finishOpen(db, { charge: async () => {} }); db.close() }
  const s = load(), { answer, write, outside } = plan(step, s), first = stop === 'after-answer' ? outside : write, rest = stop === 'after-answer' ? write : outside
  if (stop && mode !== 'ignores-stop') {
    if (mode !== 'stops-before') save({ ...s, ...first })
    if (mode === 'says-the-other-stop') { say({ id, stopped: 'somewhere' }); continue }
    say({ id, stopped: stop })
    if (mode === 'goes-on') setTimeout(() => save({ ...load(), ...rest }), 10)
    if (mode === 'goes-on-aloud') { save({ ...load(), ...rest }); say({ id, answer, status: told(load()) }) }
    if (mode === 'leaves-by-itself') process.exit(0)
    continue
  }
  save({ ...s, ...write, ...outside })
  say({ id, answer: mode === 'all-constant' ? 'Nothing' : mode === 'random' ? pick('Nothing', 'Accepted', 'Known', 'Charged') : answer, status: told(load()) })
}
