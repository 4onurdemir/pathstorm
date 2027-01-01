// A worker takes credits for a page; a command of its own writes the translation into the document later. In between lies all the time in the world,
// and somebody may write the page by hand.
import { appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const env = process.env, say = (line) => appendFileSync(env.PATHSTORM_EVIDENCE, `${line}\n`), calm = env.PATHSTORM_CALM === '1'
const { charge, deliver } = await import(pathToFileURL(join(process.cwd(), 'src/pages.mjs')).href)
// Version 0.5 before the table of encounters gave only the id of the order.
const kind = env.PATHSTORM_KIND ?? { 'comes-twice': 'twice' }[env.PATHSTORM_CASE] ?? 'second-writer', at = env.PATHSTORM_AT ?? 'delivered'

const page = {}, credits = []
let stop = () => {}
const store = { credits, read: () => page, write: (_page, change) => { Object.assign(page, change); if (change.text) stop() } }
function run(name, who) {
  say(`begin ${name} ${who}`)
  const answer = { worker: () => charge(store, 'home'), command: () => deliver(store, 'home'), 'editor-save': () => { page.text = 'by hand'; return 'saved' } }[who]()
  say(`end ${name} ${answer}`)
}

run('a', 'worker')
if (!calm && kind === 'twice') run('b', 'worker')
if (!calm && kind === 'second-writer') {
  // The credits are taken, and the command has not started yet.
  if (at === 'charged') { say('at a charged'); run('b', 'editor-save') }
  else stop = () => { stop = () => {}; say('at c delivered'); run('b', 'editor-save') }
}
run('c', 'command')
say(`rule ${credits.length > 1 ? 'broken' : 'holds'} credits=${credits.length}`)
say(page.text ? 'work finished the page has a text' : 'work stuck the page is empty')
if (!calm && kind === 'second-writer') say(`theirs ${page.text === 'by hand' ? 'kept' : 'lost'} the page says "${page.text}"`)
process.exit(credits.length > 1 ? 1 : 0)
