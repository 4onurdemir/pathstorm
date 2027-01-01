// A machine translates a page and takes credits for it. Meanwhile an editor may write the same page by hand.
// "silent": the test forgets to look at what became of the editor's text.
import { appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const { PATHSTORM_CASE: order, PATHSTORM_CALM: calm, PATHSTORM_EVIDENCE: file } = process.env, silent = process.argv[2] === 'silent'
const say = (line) => appendFileSync(file, `${line}\n`)
const { translate } = await import(pathToFileURL(join(process.cwd(), 'src/translate.mjs')).href)

const pages = { home: {} }, taken = []
const store = { read: (page) => pages[page], write: (page, text) => { pages[page] = { text } } }
function job(name, stops) {
  let reached, go
  const at = new Promise((r) => { reached = r }), gate = new Promise((r) => { go = r })
  const bank = { take: async (page, key) => { if (!key || !taken.includes(key)) taken.push(key); if (stops) { say(`at ${name} taken`); reached(); await gate } } }
  say(`begin ${name} job`)
  return { at, go, done: translate(store, bank, 'home').then((answer) => say(`end ${name} ${answer}`)) }
}
const a = job('a', !calm)
if (!calm) {
  await a.at
  if (order === 'editor-saves') { say('begin b editor'); store.write('home', 'by hand'); say('end b saved') } else await job('b').done
  a.go()
}
await a.done
const broken = taken.length > 1, text = pages.home.text
say(`rule ${broken ? 'broken' : 'holds'} credits taken=${taken.length}`)
say(text ? 'work finished the page has a text' : 'work stuck the page is empty')
if (!silent && !calm) say(order === 'editor-saves' ? `theirs ${text === 'by hand' ? 'kept' : 'lost'} the page says "${text}"` : 'theirs kept the page is translated')
process.exit(broken ? 1 : 0)
