// Two processes, each with its own port. The tool holds "a", sees "b" wait and writes both down.
import { spawn } from 'node:child_process'
import { appendFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
const env = process.env, say = (l) => appendFileSync(env.PATHSTORM_EVIDENCE, `${l}\n`), { MysqlClient } = await import(env.TEST_MYSQL_CLIENT)
const open = (port) => MysqlClient.open({ host: env.PATHSTORM_DB_HOST, port: Number(port), user: env.PATHSTORM_DB_USER, password: env.PATHSTORM_DB_PASSWORD, database: env.PATHSTORM_DB_NAME })
const name = process.argv[2]
if (name) {
  const { pay } = await import(pathToFileURL(join(process.cwd(), 'src/pay.mjs')).href), db = await open(env[`PATHSTORM_DB_PORT_${name[0].toUpperCase()}`])
  say(`begin ${name} pay`); await pay(db); say(`end ${name} ok`); db.close(); process.exit(0)
}
const start = (n) => { const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', import.meta.filename, n], { stdio: 'inherit' }); return { child, done: new Promise((r) => child.on('exit', r)) } }
const until = async (line) => { while (!readFileSync(env.PATHSTORM_EVIDENCE, 'utf8').includes(line)) await new Promise((r) => setTimeout(r, 10)) }
const a = start('a')
if (env.PATHSTORM_CALM) await a.done
else {
  await until('at a charged')
  if (env.PATHSTORM_CASE === 'dies') { a.child.kill('SIGKILL'); await a.done; say(`killed a ${a.child.signalCode}`); await start('b').done } else { const b = start('b'); await Promise.all([a.done, b.done]) }
}
const db = await open(env.PATHSTORM_DB_PORT), [c] = await db.query('SELECT COUNT(*) AS n FROM charges'), [o] = await db.query('SELECT paid FROM orders')
say(`rule ${c.n > 1 ? 'broken' : 'holds'} charges=${c.n}`); say(`work ${o.paid === '1' ? 'finished' : 'stuck'} paid=${o.paid}`)
process.exit(c.n > 1 ? 1 : 0)
