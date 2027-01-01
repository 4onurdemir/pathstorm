/** Projects made by chance, always the same ones for the same seed: evidence, settings and code that nobody would write by hand. */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { base } from './scenarios.mjs'

/** A small generator of numbers (mulberry32). */
function chance(seed) {
  let a = seed
  const next = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
  const below = (n) => Math.floor(next() * n), pick = (all) => all[below(all.length)]
  return { below, pick, often: (p) => next() < p, some: (all, n) => Array.from({ length: below(n + 1) }, () => pick(all)) }
}
const write = (at, text) => { mkdirSync(dirname(at), { recursive: true }); writeFileSync(at, text) }

const KINDS = ['dies', 'twice', 'second-writer', 'expires', 'exhausted', 'late', 'leftover']
/** For each kind a run that counts. */
const GOOD = {
  dies: ['begin a job', 'at a charged', 'killed a SIGKILL', 'begin a2 job', 'end a2 ok'], twice: ['begin a job', 'end a ok', 'begin b job', 'end b ok'],
  'second-writer': ['begin a web', 'at a charged', 'begin b retry-job soon', 'waited b', 'end a ok', 'end b ok'], expires: ['begin a job', 'at a charged', 'expired a', 'begin b job', 'end b ok', 'end a refused'],
  exhausted: ['begin a job', 'end a error', 'begin a2 job', 'end a2 error', 'exhausted a2'], late: ['begin a pay', 'at a charged', 'begin b cancel', 'end b ok', 'arrived a', 'end a ok'],
  leftover: ['left old-code a claimed row', 'begin a job', 'end a ok'],
}
const STRAY = ['begin c job', 'begin a job', 'begin b checkout', 'end a ok', 'end b "ok"\tand \\ more', 'end c ışığı söndü \u2028 😀', 'at a marked', 'at b charged', 'at c charged', 'waited a', 'waited b', 'expired b', 'expired', 'arrived b', 'exhausted a', 'killed b exit', 'killed a exited', 'killed a exit 3',
  'killed a exception', 'killed b abandoned', 'left by-hand x', 'left somehow x', 'rule holds n=1', 'rule broken n=2', 'rule maybe', 'rule holds', 'work finished done', 'work stuck nobody', 'work refused told', 'work handed-over the job', 'work lost x', 'hello', 'hello there you', '  begin   d   job  ', '', 'end \u0007 x']
const ENDS = [['rule holds n=1', 'work finished done'], ['rule holds n=1', 'work finished done'], ['rule broken n=2', 'work finished done'], ['rule broken n=2'], ['rule holds n=1', 'work stuck nobody'], ['rule holds n=1'], [], ['work refused told', 'rule holds n=0'], ['rule holds 1', 'rule holds 2']]
const OUTPUT = ['', 'all fine', 'TypeError: x\n  at y', `${'line\n'.repeat(20)}end`, `first\nFatal: no\n${'ü'.repeat(400)}\n${'x\n'.repeat(20)}`, '\n\n  spaces  \n', 'Uncaught EXCEPTION 😀'.repeat(30)]

function evidence(r, kind) {
  const lines = [...GOOD[kind], ...r.pick(ENDS)]
  for (let n = r.below(4); n > 0; n--) {
    const at = r.below(lines.length + 1), how = r.below(4)
    if (how === 0) lines.splice(at, 1); else if (how === 1) lines.splice(at, 0, r.pick(STRAY)); else if (how === 2) lines.splice(at, 1, r.pick(STRAY)); else { const [x] = lines.splice(at, 1); if (x) lines.splice(r.below(lines.length + 1), 0, x) }
  }
  return lines.join(r.often(0.1) ? '\r\n' : '\n') + (r.often(0.8) ? '\n' : '')
}
/** The test of these projects writes down what stands in a file: one for each code, order, run and calm. */
const PLAY = `n=$(cat "test/$(cat which)-$PATHSTORM_CASE$PATHSTORM_CALM.n" 2>/dev/null || echo 0); f="test/$(cat which)-$PATHSTORM_CASE$PATHSTORM_CALM"
echo $(((n + 1) % 2)) > "$f.n"
[ -f "$f-$n" ] || n=0
cat "$f-$n" > "$PATHSTORM_EVIDENCE"; cat "$f-$n.out"; [ -z "$PATHSTORM_OLD" ] || cat "$PATHSTORM_OLD/which" >&2; exit $(cat "$f-$n.exit")
`
function plays(r, dir, orders) {
  write(join(dir, 'test/play.sh'), PLAY)
  for (const which of ['old', 'new']) { write(join(dir, which, 'which'), which); write(join(dir, which, 'src/pay.mjs'), '1\n2\n3\n4\n') }
  for (const o of orders) for (const which of ['old', 'new']) for (const calm of ['', '1']) for (const n of r.often(0.15) ? [0, 1] : [0]) {
    const f = join(dir, 'test', `${which}-${o.id}${calm}-${n}`), undisturbed = ['begin a job', 'end a ok', 'rule holds n=1', 'work finished done'].join('\n')
    const text = calm && r.often(0.6) ? undisturbed : evidence(r, KINDS.includes(o.kind) ? o.kind : 'twice')
    write(f, text); write(`${f}.out`, r.pick(OUTPUT)); write(`${f}.exit`, String(r.often(0.8) ? (/^rule broken/m.test(text) ? 1 : 0) : r.pick([0, 1, 2, 77])))
  }
}
const orderOf = (r, id) => { const kind = r.pick(KINDS); return { id, kind, steps: Array.from({ length: 1 + r.below(4) }, (_, i) => `step ${i} "\u007f\u0001\b\f/é"`), at: 'charged', ...(kind === 'second-writer' ? { writer: 'retry-job' } : {}), ...(kind === 'exhausted' ? { attempts: 1 + r.below(3) } : {}) } }

function withEvidence(seed) {
  const r = chance(seed), breaking = orderOf(r, 'first'), neighbours = Array.from({ length: 12 }, (_, i) => orderOf(r, `n${i}`))
  const wide = r.often(0.3) ? { parallel: 3, sharesNothing: 'they only write into their own folder' } : {}
  const settings = { ...base, command: 'sh test/play.sh', new: 'new', breaking, neighbours, notPossible: r.often(0.5) ? { late: 'no late answer', 'dies:marked': 'it cannot' } : {}, notTried: r.often(0.5) ? { leftover: 'no copy of it' } : {}, ...(r.often(0.2) ? { sample: true } : {}), ...wide }
  return { words: ['holds.json'], make: (dir) => { plays(chance(seed + 7), dir, [breaking, ...neighbours]); write(join(dir, 'holds.json'), JSON.stringify(settings)) } }
}

const ODD = [null, 0, -1, 2, 2.5, 3.0, 5, '', ' ', 'x', 'charged', 'a:b', 'src/pay.mjs:2', 'src/pay.mjs:9', '../x:1', 'ü', ' dies', true, false, [], ['x'], [''], [null], {}, { x: 1 }, { late: 'short' }, { late: 'long enough' }, { dies: 'long enough' }, { schema: 'x.sql' }, { before: 'x' }]
const PATHS = [...Object.keys(base).map((k) => [k]), ['mysql'], ['parallel'], ['sharesNothing'], ['sample'], ['notTried'], ['notWriters'], ['more'], ...['id', 'at', 'what', 'x'].flatMap((k) => [['writes', 0, k], ['writers', 1, k]]), ['writes', 1], ['carry', 0], ['data', 0],
  ...['id', 'kind', 'steps', 'at', 'writer', 'attempts', 'hold', 'x'].flatMap((k) => [['breaking', k], ['neighbours', 2, k]]), ['neighbours', 1], ['notPossible', 'late'], ['notPossible', 'other']]
function withSettings(seed) {
  const r = chance(seed), s = structuredClone({ ...base, new: 'new', command: 'sh test/play.sh' })
  for (let n = 1 + r.below(3); n > 0; n--) {
    const path = r.pick(PATHS), last = path.at(-1)
    let at = s
    for (const k of path.slice(0, -1)) at = at?.[k]
    if (at === null || typeof at !== 'object') continue
    if (r.often(0.2)) { if (Array.isArray(at)) at.splice(last, 1); else delete at[last] } else at[last] = r.pick(ODD)
  }
  // MySQL has its own comparison.
  const wrong = s.mysql !== undefined && s.mysql !== null && (typeof s.mysql !== 'object' || Array.isArray(s.mysql) || Object.keys(s.mysql).length)
  if (s.mysql !== undefined && !wrong) delete s.mysql
  return { words: ['holds.json'], make: (dir) => { plays(chance(seed + 7), dir, [base.breaking, ...base.neighbours, { id: 'charged', kind: 'twice' }, { id: 'x', kind: 'twice' }]); write(join(dir, 'holds.json'), JSON.stringify(s)) } }
}

/** Not among them: src/pay.mjs, which the settings speak of. 0.5 looks at its other functions, 0.4.0 does not (units_tests.blood). */
const NAMES = ['src/a.ts', 'src/b.test.ts', 'src/b.spec.JS', 'src/tests/c.ts', 'src/test.py', 'src/Tests/d.php', 'src/latest.php', 'vendor/e.php', 'x/build/f.go', 'src/g.d.ts', 'db/schema.rb', 'src/schema.old.ts', 'src/structure.sql', 'src/h.SQL', 'migrations/i.sql', 'src/j.txt', 'src/k', 'src/my-test.ts', 'src/contest.ts', 'src/seeders/l.php', 'src/seeder/m.php', '.git2/n.ts', 'src/o.vue', 'docs/p.sh', 'src/example/q.kt', 'src/ü.py']
const WORDS = ['charge', 'Charge', 'CHARGE', 'charges', 'my_charge', 'charge_id', 'recharge', 'charge2', 'Ödeme', 'ÖDEME', 'ödeme', 'x', '=', '(', ')', ' ', ' ', '\t', '.', '->', '::', 'save', '.save(', '.save', '->update (', '::create', '.Insert!', '.write?', '.saved(', '.saving,', '.delete;', 'INSERT', 'into', 'INSERT INTO', 'insert\tinto', 'update', 'UPDATED', 'delete from', 'deletefrom', 'delete', 'truncate', 'upsert', 'replace into', 'merge', 'lease_until', 'locked_at', 'MAX_RETRIES', 'retryable', 'retry', 'webhookUrl', 'timeout', 'callback', 'ttl', 'é']
function withCode(seed) {
  const r = chance(seed), line = () => Array.from({ length: r.below(7) }, () => r.pick(WORDS) + (r.often(0.4) ? ' ' : '')).join('')
  const files = Object.fromEntries([...new Set(Array.from({ length: 9 }, () => r.pick(NAMES)))].map((f) => [f, Array.from({ length: 1 + r.below(9) }, line).join('\n')]))
  const notWriters = r.often(0.4) ? { [r.pick(['src/a.ts', 'src/tests', './src/', 'x/build/', 'src'])]: 'only reads it all' } : {}
  const data = r.often(0.5) ? ['charge'] : ['ödeme', 'charge_id']
  return { words: ['holds.json', '--only', 'overlap'], make: (dir) => {
    plays(chance(seed + 7), dir, [base.breaking])
    for (const [f, text] of Object.entries(files)) write(join(dir, 'new', f), text)
    write(join(dir, 'holds.json'), JSON.stringify({ ...base, command: 'sh test/play.sh', new: 'new', data, notWriters }))
  } }
}

export function* randomScenarios() {
  const first = Number(process.env.COMPARE_SEED ?? 0), most = Number(process.env.COMPARE_RANDOM ?? 40)
  for (let i = first; i < first + most; i++) { yield [`evidence ${i}`, withEvidence(10000 + i)]; yield [`settings ${i}`, withSettings(20000 + i)]; yield [`code ${i}`, withCode(30000 + i)] }
}
