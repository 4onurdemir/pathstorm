import assert from 'node:assert/strict'
import { PassThrough } from 'node:stream'
import { test } from 'node:test'
import { COMMANDS } from '../../src/cli/registry.ts'
import { McpServer, serve, type McpOptions } from '../../src/mcp/server.ts'
import { agreed, project, type Bench } from './helpers.ts'

function connect(b: Bench, o: McpOptions = {}) {
  const sent: any[] = [], server = new McpServer(b.ctx, (m) => sent.push(m), o)
  let id = 0
  const ask = async (method: string, params: object = {}) => { await server.receive(JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params })); return sent.at(-1) }
  const call = async (name: string, args: object = {}) => { const r = (await ask('tools/call', { name, arguments: args })).result; return { text: r.content[0].text as string, isError: r.isError === true } }
  return { sent, server, ask, call }
}

test('the handshake: known versions are echoed, unknown ones get ours, notifications get nothing', async () => {
  const c = connect(project())
  assert.equal((await c.ask('initialize', { protocolVersion: '2025-03-26' })).result.protocolVersion, '2025-03-26')
  assert.equal((await c.ask('initialize', { protocolVersion: '1999-01-01' })).result.protocolVersion, '2025-11-25')
  const n = c.sent.length
  await c.server.receive('{"jsonrpc":"2.0","method":"notifications/initialized"}')
  assert.equal(c.sent.length, n)
  assert.equal((await c.ask('prompts/list')).error.code, -32601)
  await c.server.receive('{ nonsense')
  assert.equal(c.sent.at(-1).error.code, -32700)
})

test('every command but setup, update and mcp is a tool, and the ok still needs the user', async () => {
  const b = project(), c = connect(b), { tools } = (await c.ask('tools/list')).result
  assert.deepEqual(tools.map((t: { name: string }) => t.name).sort(), [...Object.keys(COMMANDS).filter((k) => !['setup', 'update', 'mcp'].includes(k)), 'more'].sort())
  assert.ok(JSON.stringify(tools).length < 14_000, 'the list has to stay short')
  assert.match((await c.call('explore', { map: 'coupon' })).text, /^\[exit 3\][\s\S]*has not agreed/)
  assert.match((await c.call('propose', { map: 'coupon' })).text, /say "ok" and I will start/)
  assert.equal((await c.call('approve', { map: 'coupon', reply: '' })).isError, true)
  assert.equal((await c.call('approve', { map: 'coupon', reply: 'ok' })).isError, false)
  assert.match((await c.call('explore', { map: 'coupon' })).text, /NO BUG PATH/)
  assert.equal((await c.call('explore', { map: 'coupon', force: true })).isError, true)
  assert.equal((await c.ask('tools/call', { name: 'setup' })).error.code, -32602)
})

test('a found bug is a result and not a failed call', async () => {
  const b = project({ outcome: () => 'broken' }), c = connect(b)
  await agreed(b)
  const r = await c.call('explore', { map: 'coupon' })
  assert.equal(r.isError, false)
  assert.match(r.text, /^\[exit 1\]/)
})

test('long answers are cut and can be read on; answers come as objects', async () => {
  const c = connect(project(), { page: 100 }), first = await c.call('needed'), m = /call more with id "(\d+)", offset (\d+)/.exec(first.text)!
  let whole = first.text.replace(/^\[exit 0\] /, '').replace(/\n\[\d+ more letters.*$/s, ''), at: RegExpExecArray | null = m
  while (at) { const next = await c.call('more', { id: at[1], offset: Number(at[2]) }); whole += next.text.replace(/\n\[\d+ more letters.*$/s, ''); at = /call more with id "(\d+)", offset (\d+)/.exec(next.text) }
  assert.match(whole, /^1\. \[writers\][\s\S]*"readAgain": false\n\}$/)
  assert.match((await connect(project()).call('needed', { answers: {} })).text, /NOT ENOUGH INFORMATION/)
})

test('a slow run answers in time, goes on, and is stopped with the client', async () => {
  const b = project(), c = connect(b, { waitMs: 20 })
  await agreed(b)
  let finish = () => {}, stopped = false
  const real = b.engine.exploreMap
  let begun = () => {}
  const start = () => new Promise<void>((done) => { begun = done })
  let started = start()
  b.engine.exploreMap = async (dir, o) => { o.signal!.addEventListener('abort', () => { stopped = true; finish() }); await new Promise<void>((done) => { finish = done; begun() }); return real(dir, o) }
  const r = await c.call('explore', { map: 'coupon' })
  assert.match(r.text, /STILL RUNNING\. There is no result yet/)
  assert.doesNotMatch(r.text, /NO BUG/)
  const id = /id "(\d+)"/.exec(r.text)![1]
  await started
  finish()
  let end = await c.call('more', { id })
  while (/STILL RUNNING/.test(end.text)) end = await c.call('more', { id })
  assert.match(end.text, /NO BUG PATH/)
  started = start()
  await c.call('explore', { map: 'coupon' })
  await started
  await c.server.close()
  assert.equal(stopped, true)
})

test('over streams: one line in, one line out, and it ends with the input', async () => {
  const input = new PassThrough(), output = new PassThrough(), done = serve(project().ctx, input, output)
  let text = ''
  output.on('data', (d) => { text += d })
  input.end('{"jsonrpc":"2.0","id":1,"method":"ping"}\n{"jsonrpc":"2.0","id":"b","method":"tools/list"}\n')
  await done
  const lines = text.trim().split('\n').map((l) => JSON.parse(l))
  assert.deepEqual(lines.map((l) => l.id), [1, 'b'])
})

test('a finding is told while the run goes on, once, and not as a result', async () => {
  const b = project(), c = connect(b, { waitMs: 60_000 })
  await agreed(b)
  let finish = () => {}
  const real = b.engine.exploreMap
  b.engine.exploreMap = async (dir, o) => { o.onEvent?.({ t: 'found', ruleId: 'one_discount', length: 1, path: ['a_read'] }); await new Promise<void>((done) => { finish = done }); return real(dir, o) }
  const r = await c.call('explore', { map: 'coupon' })
  assert.match(r.text, /^STILL RUNNING\. Found so far:\nFOUND, the run goes on: ".+" can break\. A shortest way: .+Possible, not confirmed/)
  setTimeout(() => finish(), 50)
  const end = await c.call('more', { id: /id "(\d+)"/.exec(r.text)![1] })
  assert.match(end.text, /NO BUG PATH/)
  assert.doesNotMatch(end.text, /goes on/)
})
