import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { findMysqld, type DriverCommand, type RaceSpec, type RuleCheck } from '../../src/bind/index.ts'

/** Set PATHSTORM_TEST_DIR to choose where test servers and copies live. */
const parent = process.env.PATHSTORM_TEST_DIR ?? tmpdir()
mkdirSync(parent, { recursive: true })
export const work = mkdtempSync(join(realpathSync(parent), 't-'))
export const shop = join(import.meta.dirname, 'shop')
export const drivers = join(import.meta.dirname, '../../src/bind/drivers')
export const cleanUp = () => rmSync(work, { recursive: true, force: true })

/**
 * Clients for the Python and TypeScript shops, installed by hand into any folder:
 *   python3 -m pip install --target $DIR/py pymysql ; npm install --prefix $DIR/node mysql2
 */
const clients = process.env.PATHSTORM_TEST_CLIENTS
export const languages = {
  php: { file: 'driver.php', loop: 'pathstorm.php', command: ['php', 'driver.php'], env: {} as Record<string, string>, skip: findMysqld() ? false : 'no mysqld program' },
  python: { file: 'driver.py', loop: 'pathstorm_driver.py', command: ['python3', 'driver.py'], env: { PYTHONPATH: join(clients ?? '', 'py'), PYTHONDONTWRITEBYTECODE: '1' } as Record<string, string>, skip: clients && existsSync(join(clients, 'py/pymysql')) ? false : 'pymysql not given in PATHSTORM_TEST_CLIENTS' },
  ts: { file: 'driver.ts', loop: 'pathstorm.ts', command: ['node', '--disable-warning=ExperimentalWarning', 'driver.ts'], env: { TEST_NODE_CLIENT: join(clients ?? '', 'node') } as Record<string, string>, skip: clients && existsSync(join(clients, 'node/node_modules/mysql2')) ? false : 'mysql2 not given in PATHSTORM_TEST_CLIENTS' },
}
export type Language = keyof typeof languages
export const carry = (l: Language) => ({ [languages[l].file]: join(shop, l, languages[l].file), [languages[l].loop]: join(drivers, languages[l].loop) })

/** A runnable copy of one twin, with optional changes; a change that does not apply fails the test. */
export function copy(l: Language, twin: 'old' | 'fixed', changes: [file: string, find: string, put: string][] = []): DriverCommand & { cwd: string } {
  const cwd = mkdtempSync(join(work, `${l}-`))
  cpSync(join(shop, l, twin), cwd, { recursive: true })
  for (const [to, from] of Object.entries(carry(l))) cpSync(from, join(cwd, to))
  for (const [file, find, put] of changes) {
    const text = readFileSync(join(cwd, file), 'utf8')
    if (!text.includes(find)) throw new Error(`change does not apply: ${find}`)
    writeFileSync(join(cwd, file), text.replaceAll(find, () => put))
  }
  return { command: languages[l].command, env: languages[l].env, cwd }
}

export const oneOrder: RuleCheck = {
  id: 'one-order', text: 'one item is never sold twice',
  holds: [{ left: { name: 'stock' }, op: '>=', right: { value: 0 } }, { left: { sum: ['accepted.a', 'accepted.b'] }, op: '<=', right: { value: 1 } }],
}
export const lastItem: RaceSpec = { a: 'buy_ann', b: 'buy_bob', holdA: { before: '^\\s*update items' }, rule: oneOrder }
