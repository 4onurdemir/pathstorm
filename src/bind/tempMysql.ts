/** Starts a throwaway MySQL server in its own folder and stops only that one. */
import { spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MysqlClient } from './mysqlClient.ts'
import { exitOnSignals } from './onExit.ts'
import { CannotCompare, sleep, type DbTarget } from './types.ts'

export type TempMysql = { db: DbTarget; pid: number; dir: string; stop(): Promise<void> }

const freePort = () => new Promise<number>((done, fail) => {
  const probe = createServer().once('error', fail)
  probe.listen(0, '127.0.0.1', () => { const { port } = probe.address() as { port: number }; probe.close(() => done(port)) })
})

export function findMysqld(): string | null {
  const found = [process.env.PATHSTORM_MYSQLD, '/opt/homebrew/bin/mysqld', '/usr/local/bin/mysqld', '/usr/local/mysql/bin/mysqld', '/usr/sbin/mysqld']
  return found.find((p): p is string => !!p && existsSync(p)) ?? null
}

export async function startTempMysql(options: { mysqld?: string; parent?: string; database?: string } = {}): Promise<TempMysql> {
  const mysqld = options.mysqld ?? findMysqld()
  if (!mysqld) throw new CannotCompare('no mysqld program found; set PATHSTORM_MYSQLD')
  const parent = options.parent ?? tmpdir()
  mkdirSync(parent, { recursive: true })
  const dir = mkdtempSync(join(parent, 'my-'))
  const log = join(dir, 'log'), data = join(dir, 'data'), init = join(dir, 'init.sql')
  const password = randomBytes(12).toString('hex'), database = options.database ?? 'pathstorm_tmp'
  writeFileSync(init, `ALTER USER root@localhost IDENTIFIED BY '${password}';\nCREATE DATABASE \`${database}\`;\n`, { mode: 0o600 })
  const own = ['--no-defaults', `--datadir=${data}`, `--log-error=${log}`]
  const why = () => (existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter((l) => l.includes('[ERROR]')).join('\n') : '')

  let running: ChildProcess | null = null
  const onExit = () => {
    running?.kill('SIGKILL')
    try { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }) } catch { /* the server matters more than its folder */ }
  }
  exitOnSignals()
  process.on('exit', onExit)

  const made = running = spawn(mysqld, [...own, '--initialize-insecure'], { stdio: 'ignore', windowsHide: true })
  const code = await new Promise((done) => { made.on('close', done); made.on('error', done) })
  if (code !== 0) { const text = why(); process.off('exit', onExit); rmSync(dir, { recursive: true, force: true }); throw new CannotCompare(`mysqld could not make a data folder. ${text}`) }

  const port = await freePort()
  const child = running = spawn(mysqld, [
    ...own, `--init-file=${init}`, '--bind-address=127.0.0.1', `--port=${port}`, `--socket=${join(dir, 's')}`, `--pid-file=${join(dir, 'pid')}`,
    '--mysqlx=OFF', '--skip-log-bin', '--innodb-flush-log-at-trx-commit=0', '--innodb-buffer-pool-size=64M',
  ], { stdio: 'ignore', windowsHide: true })
  let gone = false
  const closed = new Promise<void>((done) => child.on('close', () => { gone = true; done() }))
  child.on('error', () => { gone = true })
  const stop = async () => {
    process.off('exit', onExit)
    if (!gone) {
      child.kill('SIGTERM')
      const timer = setTimeout(() => child.kill('SIGKILL'), 15_000)
      await closed
      clearTimeout(timer)
    }
    rmSync(dir, { recursive: true, force: true })
  }

  const db = { host: '127.0.0.1', port, user: 'root', password, database }
  for (let i = 0; i < 200 && !gone; i++) {
    try { (await MysqlClient.open(db)).close(); return { db, pid: child.pid!, dir, stop } } catch { await sleep(100) }
  }
  const text = why()
  await stop()
  throw new CannotCompare(`the temporary MySQL server did not start. ${text}`)
}
