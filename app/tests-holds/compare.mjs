/**
 * Runs the TypeScript and the Blood version of `holds` on the same folders and compares everything they give: exit code, JSON, text in
 * both languages, progress, the kept record and the doors of the page. Only times, folders and ids may differ.
 * MySQL is compared only when asked for, because each run starts a server.
 *   blood build pathstorm.holds.door.main -o /tmp/door && node app/tests-holds/compare.mjs /tmp/door [scenarios|random|patterns|help|mysql] [part of a name]
 */
import { execFile } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { doorsOf } from '../../src/holds/doors.ts'
import { loadHolds } from '../../src/holds/store.ts'
import { languages, mysql, scenarios } from './scenarios.mjs'
import { randomScenarios } from './random.mjs'

const [door, part = '', name = ''] = process.argv.slice(2)
const main = join(import.meta.dirname, '../../src/cli/main.ts')
const programs = { ts: [process.execPath, '--disable-warning=ExperimentalWarning', main, 'holds'], blood: [door] }
/** Where the two are meant to differ, and why. Each takes the difference out of both sides. */
const MEANT = [
  // 0.5 asks after the work of every second writer. The old tests do not speak of it, so here each of these orders has a reason (`withReason`).
  [/,"mayLose":"[^"]*"/g, ''], [/\n- [\w.-]+: (whoever comes in between may lose what it wrote|araya giren, yazdığını kaybedebilir): [^\n]*/g, ''],
  [/(Ruled out by the author|Testi yazan "olamaz")[^\n]*\n\n/g, ''],
  // The tests that --init writes do speak of it.
  [/,"theirs":"[^"]*"/g, ''], [/,"theirs [^"]*"/g, ''], [/; theirs [^;\n]*/g, ''], [/\n +theirs [^\n]*/g, ''],
  // 0.5 keeps a stamp of every file a result stands on, and takes the verdict away when one of them changes.
  [/,"files":\{("[^"]*":"([0-9a-f]{64}|gone)",?)*\}/g, ''],
  // The reason comes from the JSON reader of the language; the file and the exit code are the same.
  [/(is not valid JSON: ).*?(?="\}|$)/gs, '$1<reader>'],
  // `--help` belongs to the command line, which adds it behind this message.
  [/(: too many words)(\\n|\n)[\s\S]*?(?="\}|$)/g, '$1'],
]

const REASON = 'the tests of 0.4.0 do not look'
/** The settings for 0.5: a reason for each second writer. What is no order stays as it is, so that the mistakes stay the same. */
function withReason(text) {
  try {
    const s = JSON.parse(text), orders = [s.breaking, ...(Array.isArray(s.neighbours) ? s.neighbours : [])]
    for (const o of orders) if (o && typeof o === 'object' && !Array.isArray(o) && o.kind === 'second-writer') o.mayLose ??= REASON
    return JSON.stringify(s)
  } catch { return text }
}
const run = (words, cwd, env) => new Promise((done) => {
  execFile(words[0], words.slice(1), { cwd, env, maxBuffer: 1 << 28 }, (e, stdout, stderr) => done({ code: e ? e.code ?? e.signal : 0, stdout, stderr }))
})
function plain(text, dir) {
  let s = text.replaceAll(dir, '<DIR>').replace(/held-\d{8}-\d{6}-[0-9a-f]{4}/g, '<ID>').replace(/\/[^\s"']*\/holds-[A-Za-z0-9]{6,8}(?=[/"'\s]|$)/g, '<WORK>').replace(/"(startedAt|finishedAt)":"[^"]*"/g, '"$1":"<TIME>"')
  for (const [what, by] of MEANT) s = s.replace(what, by)
  return s
}
const tree = (dir) => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name)).filter((f) => !/\/(\.git|\.pathstorm)\//.test(f)).sort()

/** All that one program gives for this scenario, as texts. */
async function given(program, scenario, modes) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'compare-'))), out = {}
  try {
    scenario.make(dir)
    const cwd = scenario.below ? join(dir, scenario.below) : dir, file = scenario.words[0] && join(cwd, scenario.words[0])
    if (program === 'blood' && file?.endsWith('.json') && existsSync(file)) writeFileSync(file, withReason(readFileSync(file, 'utf8')))
    for (const [mode, lang, flags] of modes) {
      const r = await run([...programs[program], ...scenario.words, ...flags], cwd, { ...process.env, ...scenario.env, HOME: dir, PATHSTORM_LANG: lang })
      out[`${mode} exit`] = String(r.code); out[mode] = plain(r.stdout, dir)
      // Side by side the lines come in the order in which the runs end.
      out[`${mode} progress`] = plain(r.stderr, dir).split('\n').sort().join('\n')
    }
    for (const id of existsSync(join(dir, '.pathstorm/holds')) ? readdirSync(join(dir, '.pathstorm/holds')).filter((f) => f.endsWith('.json')).sort().map((f) => f.slice(0, -5)) : []) {
      const text = readFileSync(join(dir, '.pathstorm/holds', `${id}.json`), 'utf8'), record = loadHolds(join(dir, '.pathstorm'), id), n = Object.keys(out).length
      out[`record ${n}`] = plain(text, dir); out[`doors ${n}`] = record ? plain(JSON.stringify(doorsOf(record)), dir) : 'not readable'
    }
    if (scenario.files) for (const f of tree(dir)) out[`file ${f.slice(dir.length)}`] = plain(readFileSync(f, 'utf8'), dir).split('\n').filter((l) => l.trim() && !/\bbetween\b|'between'|turned away|"theirs /.test(l)).join('\n')
  } finally { rmSync(dir, { recursive: true, force: true }) }
  return out
}

const full = [['json', 'en', ['--json']], ['text en', 'en', []], ['text tr', 'tr', []]]
const work = []
const wanted = (kind) => part === '' || part === kind
if (wanted('scenarios')) for (const [title, s] of Object.entries(scenarios)) work.push([title, s, full])
if (wanted('patterns')) for (const language of languages) {
  work.push([`--init ${language}`, { words: ['--init', language], make: () => {}, files: true }, [['json', 'en', ['--json']], ['again', 'tr', ['--json']]]])
  work.push([`--init ${language}, text`, { words: ['--init', language], make: () => {}, files: true }, [['text tr', 'tr', []]]])
  work.push([`the pattern for ${language} runs`, { words: ['tests/holds/holds.json'], make: async () => {}, pattern: language }, [['json', 'en', ['--json']], ['text tr', 'tr', []]]])
}
if (wanted('random')) for (const [title, s] of randomScenarios()) work.push([title, s, [['json', 'en', ['--json']], ['text tr', 'tr', []]]])
if (part === 'mysql') for (const [title, s] of Object.entries(mysql)) work.push([title, s, full])

/** The pattern is written by the program itself. */
async function withPattern(program, s) {
  if (!s.pattern) return s
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'pattern-')))
  await run([...programs[program], '--init', s.pattern], dir, { ...process.env, HOME: dir })
  return { ...s, make: (to) => { for (const f of tree(dir)) { const at = join(to, f.slice(dir.length)); write(at, readFileSync(f)) } rmSync(dir, { recursive: true, force: true }) } }
}
const { mkdirSync } = await import('node:fs'), { dirname } = await import('node:path')
const write = (at, bytes) => { mkdirSync(dirname(at), { recursive: true }); writeFileSync(at, bytes) }

let same = 0, values = 0
const different = [], queue = work.filter(([title]) => title.includes(name))
await Promise.all(Array.from({ length: Number(process.env.COMPARE_JOBS ?? 2) }, async () => {
  for (let w = queue.shift(); w; w = queue.shift()) {
    const [title, s, modes] = w, ts = await given('ts', await withPattern('ts', s), modes), blood = await given('blood', await withPattern('blood', s), modes)
    const bad = [...new Set([...Object.keys(ts), ...Object.keys(blood)])].filter((k) => ts[k] !== blood[k])
    values += Object.keys(ts).length
    if (!bad.length) { same++; continue }
    different.push(title)
    for (const k of bad) {
      const a = ts[k] ?? '(missing)', b = blood[k] ?? '(missing)', at = [...a].findIndex((c, i) => c !== b[i]), from = Math.max(0, (at < 0 ? a.length : at) - 80)
      console.log(`DIFFERENT ${title}: ${k}\n  ts:    ${JSON.stringify(a.slice(from, from + 300))}\n  blood: ${JSON.stringify(b.slice(from, from + 300))}`)
    }
  }
}))
// The part of the help that an agent copies from.
if (part === '' || part === 'help') {
  // 0.5 says more; what 0.4.0 promised about the test is still there, line by line.
  const { COMMANDS } = await import('../../src/cli/registry.ts'), now = (await run([door, '--help'], tmpdir(), process.env)).stdout.split('\n')
  const gone = COMMANDS.holds.more.split('\n\n').slice(1, -1).join('\n').split('\n').filter((l) => !now.includes(l))
  if (!gone.length) same++; else { different.push('help'); console.log('DIFFERENT help', gone) }
}
console.log(`${same} of ${same + different.length} scenarios the same (${values} texts compared)${different.length ? `; different: ${different.join(' | ')}` : ''}`)
process.exitCode = different.length ? 1 : 0
