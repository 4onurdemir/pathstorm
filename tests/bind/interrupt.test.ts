import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { after, test } from 'node:test'
import { findMysqld } from '../../src/bind/index.ts'
import { cleanUp, work } from './setup.ts'

after(cleanUp)

const alive = (pid: number) => { try { process.kill(pid, 0); return true } catch { return false } }
const from = (file: string) => JSON.stringify(join(import.meta.dirname, '../../src/bind', file))
// The command line has a handler of its own that only notes the first signal; the run must end all the same.
const program = `import { startTempMysql } from ${from('index.ts')}
import { DriverProcess } from ${from('driverProcess.ts')}
process.once('SIGTERM', () => {})
const my = await startTempMysql({ parent: process.argv[1] })
const driver = new DriverProcess({ command: [process.execPath, '-e', 'console.error(process.pid); setInterval(() => {}, 1000)'], cwd: process.cwd() })
while (!driver.output.includes('\\n')) await new Promise((done) => setTimeout(done, 20))
console.log(JSON.stringify({ server: my.pid, dir: my.dir, driver: Number(driver.output) }))
setInterval(() => {}, 1000)`

test('an interrupted comparison leaves no server, no driver and no folder behind', { skip: !findMysqld() && 'no mysqld', timeout: 60_000 }, async () => {
  const child = spawn(process.execPath, ['--input-type=module', '-e', program, work], { stdio: ['ignore', 'pipe', 'inherit'] })
  const [line] = await once(createInterface({ input: child.stdout }), 'line') as [string]
  const { server, dir, driver } = JSON.parse(line) as { server: number; dir: string; driver: number }
  try {
    assert.ok(alive(server) && alive(driver))
    const closed = once(child, 'close')
    child.kill('SIGTERM')
    const ended = await Promise.race([closed, new Promise((done) => setTimeout(done, 8000, null).unref())])
    assert.ok(ended, 'the first signal ends the run')
    for (let i = 0; i < 50 && (alive(server) || alive(driver)); i++) await new Promise((done) => setTimeout(done, 100))
    assert.deepEqual([alive(server), alive(driver), existsSync(dir)], [false, false, false])
  } finally {
    for (const pid of [child.pid!, server, driver]) try { process.kill(pid, 'SIGKILL') } catch { /* already gone */ }
  }
})
