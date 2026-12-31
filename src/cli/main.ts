#!/usr/bin/env node
/** The command line. Prints one result; progress and remarks go to standard error. */
import { realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { createInterface } from 'node:readline/promises'
import { parseArgs } from 'node:util'
import type { Ctx } from './commands.ts'
import { EXIT, Stop } from './project.ts'
import { COMMANDS, helpFor, overview } from './registry.ts'
import { frameLang } from './language.ts'
import { texts } from './text.ts'
import { packageRoot, realTools } from './tools.ts'

async function readAll(): Promise<string> {
  const parts: Buffer[] = []
  for await (const part of process.stdin) parts.push(part as Buffer)
  return Buffer.concat(parts).toString('utf8')
}

/** Runs one command. Everything it touches comes in through `ctx`, so tests need no process. */
export async function run(argv: string[], ctx: Ctx, print: (line: string) => void, fail: (line: string) => void): Promise<number> {
  const [name, ...rest] = argv, json = rest.includes('--json')
  const langAt = rest.findIndex((a) => a === '--lang'), lang = frameLang(rest.find((a) => a.startsWith('--lang='))?.slice(7) ?? (langAt >= 0 ? rest[langAt + 1] : undefined), ctx)
  if (!name || name === '--help' || name === '-h' || name === 'help') { print(rest[0] && COMMANDS[rest[0]] ? helpFor(rest[0], lang) : overview(lang)); return name ? EXIT.ok : EXIT.usage }
  if (name === '--version' || name === '-v') { print((await import('../setup/doctor.ts')).packageVersion(packageRoot)); return EXIT.ok }
  const command = COMMANDS[name]
  if (!command) { fail(`${texts[lang].unknownCommand(name)}\n\n${overview(lang)}`); return EXIT.usage }
  try {
    if (command.rest) {
      if (rest.length === 0 || rest[0] === '--help') { print(helpFor(name, lang)); return rest.length ? EXIT.ok : EXIT.usage }
      const words = rest.filter((a) => a !== '--json')
      const done = await command.run(ctx, { [command.rest]: words })
      print(json ? JSON.stringify(done.data) : done.text)
      return done.code
    }
    const { values, positionals } = parseArgs({
      args: rest, allowPositionals: true,
      options: { json: { type: 'boolean' }, lang: { type: 'string' }, help: { type: 'boolean', short: 'h' }, ...Object.fromEntries(Object.entries(command.flags).map(([k, f]) => [k, { type: f.type }])) },
    })
    if (values.help) { print(helpFor(name, lang)); return EXIT.ok }
    if (positionals.length > command.takes.length) throw new Stop(`${positionals.slice(command.takes.length).join(' ')}: too many words\n\n${helpFor(name, lang)}`)
    const done = await command.run(ctx, { ...values, ...Object.fromEntries(positionals.map((p, i) => [command.takes[i]!, p])) })
    if (json) print(JSON.stringify({ code: done.code, ...done.data }))
    else if (done.text) print(done.text)
    return done.code
  } catch (e) {
    const error = e as Error & { code?: unknown }
    const code = e instanceof Stop ? e.code : error.name === 'TypeError' && String(error.code).startsWith('ERR_PARSE_ARGS') ? EXIT.usage : error.constructor.name === 'EngineMissing' ? EXIT.missing : EXIT.broken
    if (json) print(JSON.stringify({ code, error: error.message })); else fail(error.message)
    return code
  }
}

// Installed programs are started through a link, so real paths are compared.
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(import.meta.filename)) {
  const stop = new AbortController()
  // The first Ctrl-C ends the run in order, a second one ends the program.
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => stop.abort())
  process.stdout.on('error', (e: NodeJS.ErrnoException) => { if (e.code === 'EPIPE') process.exit(0) })
  const ctx: Ctx = {
    cwd: process.cwd(), env: process.env, home: homedir(), tools: realTools, signal: stop.signal,
    log: (line) => console.error(line), announce: (line) => console.log(line), stdin: readAll,
    ...(process.stdin.isTTY && process.stderr.isTTY && !process.env.CI ? {
      ask: async (question: string) => { const io = createInterface({ input: process.stdin, output: process.stderr }); try { return await io.question(question) } finally { io.close() } },
    } : {}),
  }
  process.exitCode = await run(process.argv.slice(2), ctx, (l) => console.log(l), (l) => console.error(l))
}
