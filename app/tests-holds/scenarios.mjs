/** Every scenario of tests/holds, and some that it leaves out, as a folder to prepare and the words to call `holds` with. */
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { HOLDS_HELP } from '../../src/holds/settings.ts'

const tests = join(import.meta.dirname, '../../tests/holds')
const order = (id, more) => ({ id, steps: [`plays ${id}`], ...more })
const overlap = order('overlap', { kind: 'second-writer', at: 'charged', writer: 'checkout' })
const near = {
  job: order('job', { kind: 'second-writer', at: 'charged', writer: 'retry-job' }), charged: order('dies-charged', { kind: 'dies', at: 'charged' }),
  marked: order('dies-marked', { kind: 'dies', at: 'marked' }), twice: order('twice', { kind: 'twice' }),
}
export const base = {
  mustNotHappen: 'One order is charged twice.', whyNotOneConstraint: 'The money is taken outside our database.', old: 'old', new: 'good', command: 'node test/pay.mjs', carry: ['test'], data: ['charge'],
  writes: [{ id: 'charged', at: 'src/pay.mjs:3', what: 'money taken' }, { id: 'marked', at: 'src/pay.mjs:4', what: 'marked paid' }],
  writers: [{ id: 'checkout', at: 'src/pay.mjs:1', what: 'button' }, { id: 'retry-job', at: 'src/pay.mjs:1', what: 'job' }],
  breaking: overlap, neighbours: Object.values(near), repeats: 2, timeoutSeconds: 20,
  notPossible: { expires: 'the code has no lock or lease', exhausted: 'nothing counts the tries', late: 'the answer is waited for', leftover: 'no new column or state' },
}
const all = Object.values(near), takeover = { new: 'takeover', writes: [{ id: 'charged', at: 'src/pay.mjs:4', what: 'money taken' }, { id: 'marked', at: 'src/pay.mjs:5', what: 'marked paid' }] }
const sharesNothing = 'every run keeps all its data in memory'

/** The shop of the tests with these settings. `more`: changes the folder afterwards. */
const shop = (change = {}, words = [], more = () => {}) => ({
  words: ['holds.json', ...words],
  make: (dir) => { cpSync(join(tests, 'shop'), dir, { recursive: true }); writeFileSync(join(dir, 'holds.json'), JSON.stringify({ ...base, ...change })); more(dir) },
})
const added = (id, kind, more = {}) => shop({ neighbours: [...all, order(id, { kind })], ...more })
const git = (dir, ...words) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.org', ...words], { stdio: 'ignore' })
/** The old code is one commit back, the new code is in the folder itself. */
const inRepository = (dir) => {
  mkdirSync(join(dir, 'src'))
  git(dir, 'init', '-q'); renameSync(join(dir, 'holds.json'), join(dir, 'test/holds.json'))
  for (const code of ['old', 'good']) { cpSync(join(dir, code, 'src/pay.mjs'), join(dir, 'src/pay.mjs')); if (code === 'old') { git(dir, 'add', 'src', 'test'); git(dir, 'commit', '-qm', 'old') } }
  for (const code of ['old', 'good', 'stuck', 'takeover']) execFileSync('rm', ['-r', join(dir, code)])
}
const refund = (dir) => writeFileSync(join(dir, 'good/src/refund.mjs'), 'export const refund = (db) => db.charge.delete({ where: 1 })\n')
const lease = (dir) => { refund(dir); writeFileSync(join(dir, 'good/src/pay.mjs'), `${readFileSync(join(dir, 'good/src/pay.mjs'), 'utf8')}// lease_until\n`) }

export const scenarios = {
  'a fix that holds': shop(),
  'closes the reported order only': shop(takeover),
  'work is left with nobody': shop({ new: 'stuck' }),
  'was stuck before': shop({ old: 'stuck', new: 'stuck' }),
  'the old code does not break': shop({ old: 'good' }),
  'nothing came in between': shop({ neighbours: [{ ...near.job, id: 'empty' }, near.charged, near.marked, near.twice] }),
  'nothing came in between, breaking': shop({ breaking: { ...overlap, id: 'empty', writer: 'retry-job' } }),
  unstable: added('flaky', 'twice'), 'always red': added('always-red', 'twice'), hangs: added('hangs', 'twice', { timeoutSeconds: 2 }),
  'another reason': shop({ breaking: { ...overlap, id: 'crashes' } }),
  'a death by exception': shop({ neighbours: [near.job, order('exception', { kind: 'dies', at: 'charged' }), near.marked, near.twice] }),
  'nobody spoke of it': shop({ notPossible: {} }),
  'no neighbour': shop({ neighbours: [], notPossible: { ...base.notPossible, 'dies:charged': 'it never dies here', 'dies:marked': 'it never dies here', twice: 'comes once only', 'second-writer:retry-job': 'does not run' } }),
  'only one': shop({}, ['--only', 'twice']), 'only two, one of them reported': shop({}, ['--only=twice, overlap']), 'only a stranger': shop({}, ['--only', 'nobody']),
  'an unknown writer': shop({}, [], refund), 'a writer explained, and a doubt': shop({ notWriters: { 'src/refund.mjs': 'only used by the seeder' } }, [], lease),
  'mistakes together': shop({ mustNotHappen: '', breaking: { ...overlap, writer: 'nobody' }, colour: 1 }),
  'carries the fix': { ...shop({ old: 'HEAD', new: '.', carry: ['test', './src'] }, [], inRepository), words: ['test/holds.json'] },
  'carries what is not there': shop({ carry: ['test', 'src'] }), 'carries from outside': shop({ carry: ['../x'] }), 'carries nothing': shop({ carry: ['nope'] }),
  'a line that is not there': shop({ writes: [{ id: 'charged', at: 'src/pay.mjs:99', what: 'x' }, base.writes[1]] }),
  'places outside, missing and empty': shop({ writes: [{ id: 'charged', at: '../a.mjs:1', what: 'x' }, { id: 'marked', at: 'src/no.mjs:4', what: 'x' }, { id: 'c', at: 'src/pay.mjs:7', what: 'x' }, { id: 'd', at: 'src:1', what: 'x' }] }),
  'the settings of the help': shop(HOLDS_HELP),
  'a failed run is not repeated': shop({ repeats: 3, breaking: { ...overlap, id: 'crashes' } }),
  'side by side without a reason': shop({ parallel: 3 }), 'side by side with mysql': shop({ parallel: 2, sharesNothing, mysql: {} }),
  'side by side': shop({ parallel: 3, sharesNothing }), 'side by side, broken': shop({ ...takeover, parallel: 3, sharesNothing }),
  'every kind of door': shop({ new: 'takeover', notPossible: { exhausted: 'nothing counts the tries' }, notTried: { late: 'no way to hold the answer yet' }, neighbours: [...all, { ...near.job, id: 'empty' }] }),
  'the same code twice': shop({ old: 'good', new: './good/' }),
  'commit and folder': { ...shop({ old: 'HEAD', new: '.' }, [], inRepository), words: ['test/holds.json'] },
  'started below the project': { ...shop({ old: 'HEAD', new: '.' }, [], inRepository), words: ['holds.json'], below: 'test' },
  'no such commit': { ...shop({ old: 'nowhere', new: '.' }, [], inRepository), words: ['test/holds.json'] },
  'no usable name': shop({ old: '--all' }), 'no repository': shop({ old: 'HEAD~1' }),
  'no JSON': shop({}, [], (dir) => writeFileSync(join(dir, 'holds.json'), '{"old": x}')), 'too many words': shop({}, ['more']),
  'no settings': { ...shop(), words: ['nope.json'] }, 'no words': { ...shop(), words: [] }, 'no such language': { ...shop(), words: ['--init', 'perl'] }, 'no language': { ...shop(), words: ['--init='] },
}

/** The patterns: written, not written twice, and run. */
export const languages = ['typescript', 'python', 'php']
/** Two processes on MySQL. The example names the old connection of the tests by its path. `change`: gets the settings. */
const sql = (change = (s) => s) => ({
  words: ['holds.json'], env: { TEST_MYSQL_CLIENT: new URL('../../src/bind/mysqlClient.ts', import.meta.url).href },
  make: (dir) => {
    cpSync(join(tests, 'sql'), dir, { recursive: true })
    const hold = { after: '^insert into charges' }, why = 'for the test'
    writeFileSync(join(dir, 'holds.json'), JSON.stringify(change({
      mustNotHappen: 'charged twice', whyNotOneConstraint: why, old: 'old', new: 'fixed', command: 'node --disable-warning=ExperimentalWarning test/pay.mjs', carry: ['test'], data: ['charges'],
      writes: [{ id: 'charged', at: 'src/pay.mjs:5', what: 'charge' }], writers: [{ id: 'pay', at: 'src/pay.mjs:1', what: 'button' }],
      breaking: { id: 'clicks', kind: 'second-writer', at: 'charged', writer: 'pay', steps: ['a charges', 'b pays'], hold }, neighbours: [{ id: 'dies', kind: 'dies', at: 'charged', steps: ['a dies', 'b pays'], hold }],
      notPossible: { twice: why, expires: why, exhausted: why, late: why, leftover: why }, repeats: 2, timeoutSeconds: 30, mysql: { schema: 'tables.sql' },
    })))
  },
})
const held = (hold) => (s) => ({ ...s, breaking: { ...s.breaking, hold }, neighbours: s.neighbours.map((o) => ({ ...o, hold })) })
export const mysql = {
  'two on MySQL': sql(), 'held before a statement': sql(held({ before: 'UPDATE\\s+orders' })), 'never at that statement': sql((s) => ({ ...held({ after: '^nothing like it$' })(s), timeoutSeconds: 2 })),
  'no hold': sql((s) => ({ ...s, breaking: { ...s.breaking, hold: undefined }, neighbours: [], timeoutSeconds: 2 })), 'no tables': sql((s) => ({ ...s, mysql: {}, timeoutSeconds: 5 })), 'no pattern': sql(held({ after: '(' })),
}
