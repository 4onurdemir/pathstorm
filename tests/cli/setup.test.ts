import assert from 'node:assert/strict'
import { chmodSync, cpSync, lstatSync, mkdirSync, readdirSync, symlinkSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, posix, relative, sep } from 'node:path'
import { test } from 'node:test'
import { diagnose, type Machine } from '../../src/setup/doctor.ts'
import { getRaw, removeAt, setRaw } from '../../src/setup/jsonEdit.ts'
import { findTable, removeTable, setTable } from '../../src/setup/tomlEdit.ts'
import { texts } from '../../src/cli/text.ts'
import { launcher, REMINDER } from '../../src/setup/setup.ts'
import { skillFiles } from '../../src/setup/skillFiles.ts'
import { existsSync, join, project, readFileSync, root, tempDir, writeFileSync, type Bench } from './helpers.ts'

const CLAUDE = '{\n\t"numStartups": 12,\n\t"projects": {"/a": {"mcpServers": {}}},\n\t"mcpServers": {\n\t\t"other": {"command": "x"}\n\t},\n\t"last": [1,2 , 3]\n}'
const CODEX = '# mine\nmodel = "m"   # keep\n\n[mcp_servers.other]\ncommand = "x"\nargs = [\n  "[not.a.table]",\n]\n\n# about the profile\n[profiles.a]\nnote = """\n[mcp_servers.fake]\n"""\n'
const GEMINI = '{\n  // my theme\n  "theme": "dark", /* , */\n}\n'
const files: Record<string, string> = { '.claude.json': CLAUDE, '.codex/config.toml': CODEX, '.cursor/mcp.json': '{}', '.gemini/settings.json': GEMINI, '.qwen/settings.json': '{"mcpServers":{"a":{"command":"b"}}}', '.config/opencode/opencode.json': '{\r\n  "model": "a/b"\r\n}\r\n', '.claude/skills/mine/SKILL.md': 'my own skill' }

function fill(home: string, which = files) { for (const [f, text] of Object.entries(which)) { mkdirSync(dirname(join(home, f)), { recursive: true }); writeFileSync(join(home, f), text) } }
function tree(dir: string): Record<string, string> {
  const out: Record<string, string> = {}
  const go = (d: string) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name), name = relative(dir, p).split(sep).join('/'); if (e.isDirectory()) { out[`${name}/`] = ''; go(p) } else out[name] = `${(lstatSync(p).mode & 0o777).toString(8)} ${readFileSync(p, 'latin1')}` } }
  go(dir)
  return out
}
const parse = (text: string) => JSON.parse(text.replace(/\/\/.*|\/\*.*?\*\//g, '').replace(/,(\s*[}\]])/g, '$1'))
const setup = (b: Bench, ...more: string[]) => b.cli('setup', '--no-engine', ...more)

test('setup shows first, writes only with --yes, and --undo gives back every byte and right', async () => {
  const b = project()
  assert.notEqual(b.home, homedir())
  fill(b.home); chmodSync(join(b.home, '.claude.json'), 0o600)
  const before = tree(b.home), code = tree(b.dir)
  assert.match((await setup(b, '--dry-run')).out, /Dry run: nothing was written/)
  assert.match((await setup(b)).out, /Nothing was written\. Run the same command with --yes/)
  assert.deepEqual(tree(b.home), before)

  assert.equal((await setup(b, '--yes')).code, 0)
  const now = tree(b.home), at = (f: string) => readFileSync(join(b.home, f), 'utf8')
  // Windows has no such rights: Node reports every file that can be written as 666.
  assert.equal(now['.claude.json']!.slice(0, 3), process.platform === 'win32' ? '666' : '600')
  assert.deepEqual(parse(at('.claude.json')).mcpServers.other, { command: 'x' })
  assert.equal(parse(at('.claude.json')).mcpServers.pathstorm.type, 'stdio')
  assert.ok(at('.codex/config.toml').startsWith(CODEX) && /\[mcp_servers\.pathstorm\]\ncommand = ".+"\nargs = \[.*"mcp"\]\n$/.test(at('.codex/config.toml')))
  assert.ok(at('.gemini/settings.json').includes('// my theme') && parse(at('.gemini/settings.json')).mcpServers.pathstorm.args.at(-1) === 'mcp')
  assert.equal(parse(at('.config/opencode/opencode.json')).mcp.servers.pathstorm.type, 'local')
  for (const f of ['.cursor/mcp.json', '.qwen/settings.json']) assert.equal(parse(at(f)).mcpServers.pathstorm.args.at(-1), 'mcp')
  for (const dir of ['.claude/skills', '.agents/skills']) assert.ok(existsSync(join(b.home, dir, 'pathstorm/SKILL.md')), dir)
  assert.match((await setup(b, '--yes')).out, /Everything is set up already/)
  assert.deepEqual(tree(b.home), now, 'a second run changes nothing')
  assert.deepEqual(tree(b.dir), code, 'the project is not touched')

  assert.equal((await setup(b, '--undo', '--yes')).code, 0)
  const back = tree(b.home)
  // An empty lock file is all that stays.
  assert.match(back['.local/state/pathstorm/setup.lock']!, /^\d+ $/)
  for (const d of ['.local/', '.local/state/', '.local/state/pathstorm/', '.local/state/pathstorm/setup.lock']) delete back[d]
  for (const f of Object.keys(before)) if (f.startsWith('.local/')) delete before[f]
  assert.deepEqual(back, before, 'the chosen language is taken back as well')
})

test('undo after the agents wrote to their own files takes out only what was added', async () => {
  const b = project()
  fill(b.home)
  await setup(b, '--yes')
  const edits: Record<string, [string, string]> = { '.claude.json': ['"numStartups": 12', '"numStartups": 13'], '.codex/config.toml': ['model = "m"', 'model = "n"'], '.gemini/settings.json': ['dark', 'light'], '.qwen/settings.json': ['"b"', '"c"'], '.config/opencode/opencode.json': ['a/b', 'a/c'], '.cursor/mcp.json': ['{', '{ '] }
  for (const [f, [a, z]] of Object.entries(edits)) writeFileSync(join(b.home, f), readFileSync(join(b.home, f), 'utf8').replace(a, z))
  writeFileSync(join(b.home, '.agents/skills/pathstorm/SKILL.md'), 'changed by me')
  await setup(b, '--undo', '--yes')
  for (const [f, [a, z]] of Object.entries(edits)) if (f !== '.cursor/mcp.json') assert.equal(readFileSync(join(b.home, f), 'utf8'), files[f]!.replace(a, z), f)
  assert.deepEqual(parse(readFileSync(join(b.home, '.cursor/mcp.json'), 'utf8')), {})
  assert.equal(readFileSync(join(b.home, '.agents/skills/pathstorm/SKILL.md'), 'utf8'), 'changed by me')
  assert.equal(existsSync(join(b.home, '.claude/skills/pathstorm')), false)
})

test('an older entry of the same name comes back, a broken file is left alone, a linked file stays a link', async () => {
  const b = project(), mine = '{"mcpServers":{"pathstorm":{"command":"mine"}},"z":1}'
  fill(b.home, { '.gemini/settings.json': mine, '.qwen/settings.json': '{ broken', 'dotfiles/mcp.json': '{"x":1}', '.codex/config.toml': 'mcp_servers = { a = { command = "x" } }\n' })
  mkdirSync(join(b.home, '.cursor')); symlinkSync(join(b.home, 'dotfiles/mcp.json'), join(b.home, '.cursor/mcp.json'))
  const r = await setup(b, '--yes', '--agent', 'gemini,qwen,cursor,codex')
  assert.equal(r.code, 1)
  assert.match(r.out, /! Qwen Code: MCP/)
  assert.match(r.out, /! Codex: MCP[\s\S]*Add by hand/)
  assert.equal(readFileSync(join(b.home, '.qwen/settings.json'), 'utf8'), '{ broken')
  assert.equal(readFileSync(join(b.home, '.codex/config.toml'), 'utf8'), 'mcp_servers = { a = { command = "x" } }\n')
  assert.ok(lstatSync(join(b.home, '.cursor/mcp.json')).isSymbolicLink())
  assert.match(readFileSync(join(b.home, 'dotfiles/mcp.json'), 'utf8'), /pathstorm/)
  await setup(b, '--undo', '--yes')
  assert.equal(readFileSync(join(b.home, '.gemini/settings.json'), 'utf8'), mine)
  assert.equal(readFileSync(join(b.home, 'dotfiles/mcp.json'), 'utf8'), '{"x":1}')
  assert.ok(lstatSync(join(b.home, '.cursor/mcp.json')).isSymbolicLink())
})

test('a skill of the same name that was there before is copied away and comes back', async () => {
  const b = project()
  fill(b.home, { '.claude/skills/pathstorm/SKILL.md': 'older', '.claude/skills/pathstorm/notes.md': 'notes' })
  await setup(b, '--yes', '--agent', 'claude')
  assert.notEqual(readFileSync(join(b.home, '.claude/skills/pathstorm/SKILL.md'), 'utf8'), 'older')
  await setup(b, '--undo', '--yes')
  assert.equal(readFileSync(join(b.home, '.claude/skills/pathstorm/SKILL.md'), 'utf8'), 'older')
  assert.equal(readFileSync(join(b.home, '.claude/skills/pathstorm/notes.md'), 'utf8'), 'notes')
})

test('the reminder is shown, never written by --yes alone, and undone', async () => {
  const b = project(), file = join(b.dir, 'CLAUDE.md')
  writeFileSync(file, 'my rules')
  assert.match((await setup(b, '--yes', '--agent', 'claude')).out, /go into your project only if you say so/)
  assert.equal(readFileSync(file, 'utf8'), 'my rules')
  await setup(b, '--write-reminder', '--agent', 'claude')
  assert.equal(readFileSync(file, 'utf8'), 'my rules', 'still only shown')
  await setup(b, '--write-reminder', '--yes', '--agent', 'claude')
  assert.ok(readFileSync(file, 'utf8').includes(REMINDER.join('\n')))
  writeFileSync(file, `${readFileSync(file, 'utf8')}more\n`)
  await setup(b, '--undo', '--yes')
  assert.equal(readFileSync(file, 'utf8'), 'my rulesmore\n')
  assert.ok(readFileSync(join(root, 'docs/install.md'), 'utf8').includes(REMINDER.join('\n')), 'docs/install.md shows the same text')
})

test('a person at the terminal is asked, and no means no', async () => {
  const b = project(), said: string[] = []
  fill(b.home, { '.cursor/mcp.json': '{}' })
  b.ctx.ask = async (q) => { said.push(q); return 'n' }
  await setup(b)
  assert.equal(said.length, 1)
  assert.equal(readFileSync(join(b.home, '.cursor/mcp.json'), 'utf8'), '{}')
  b.ctx.ask = async () => 'y'
  await setup(b)
  assert.match(readFileSync(join(b.home, '.cursor/mcp.json'), 'utf8'), /pathstorm/)
})

test('text edits: adding and removing one entry gives the same bytes in every shape', () => {
  for (const text of ['{}', '{ }', '{\n}\n', '{"a":1}', '{ "a": 1 }', '{\n  "a": 1\n}', '{\n  "a": 1,\n}', '{\n  "m": {}\n}', '{\n  "m": {\n    "o": {"x": [1, {"y": "}"}]}\n  },\n  "z": "// no"\n}\n', '{ // c\n  "m": { /* k */ }\n}', '\uFEFF{\r\n    "a": 1\r\n}']) {
    const path = ['m', 'new'], added = setRaw(text, path, '{\n  "k": 1\n}')
    assert.equal(getRaw(added, path)?.replace(/\s/g, ''), '{"k":1}', text)
    let back = removeAt(added, path)
    if (!/"m"/.test(text)) back = removeAt(back, ['m'])
    assert.equal(back.replace(/\s/g, ''), text.replace(/\s/g, ''), text)
    if (/"a"|"o"/.test(text)) assert.equal(back, text)
  }
  for (const bad of ['{', '{"a":1,,}', '[1]', '{"a":1} x', '{"a":1,"a":2}']) assert.throws(() => setRaw(bad, ['m'], '1'), undefined, bad)
  assert.equal(removeTable(setTable('a = 1\n\n[b]\nc = 2\n', 'm.x', ['k = 1']), 'm.x').trimEnd(), 'a = 1\n\n[b]\nc = 2')
  assert.equal(findTable('[m.x]\nk = """\n[z]\n"""\n[m.x.env]\nA = "1"\n\n# next\n[z]\n', 'm.x')!.text, '[m.x]\nk = """\n[z]\n"""\n[m.x.env]\nA = "1"\n')
})

test('the installed skill has no link that leads nowhere', () => {
  const ship = skillFiles(join(root, 'skills/pathstorm'))
  assert.ok(ship.has('SKILL.md'))
  for (const [file, body] of ship) if (file.endsWith('.md')) for (const m of body.toString().matchAll(/\]\(([^)\s]+)\)/g)) {
    if (/^[a-z]+:|^#/i.test(m[1]!)) continue
    assert.ok(ship.has(posix.join(posix.dirname(file), m[1]!.split('#')[0]!)), `${file}: ${m[1]}`)
  }
})

test('every link of the skill stays in its folder, so a copy by hand and a plugin hold what it names', () => {
  const skill = join(root, 'skills/pathstorm'), own = readdirSync(skill, { recursive: true }).map(String).filter((f) => f.endsWith('.md')), copy = join(tempDir(), 'anywhere')
  cpSync(skill, copy, { recursive: true })
  assert.ok(own.length >= 9)
  for (const file of own) {
    const text = readFileSync(join(copy, file), 'utf8')
    for (const m of text.matchAll(/\]\(([^)\s]+)\)/g)) {
      if (/^[a-z]+:|^#/i.test(m[1]!)) continue
      const to = join(dirname(join(copy, file)), m[1]!.split('#')[0]!)
      assert.ok(to.startsWith(copy) && existsSync(to), `${file}: ${m[1]}`)
    }
    // Named without a link, the place counts from the folder of the skill.
    for (const m of text.matchAll(/(?<![\w/])docs\/[\w-]+\.md/g)) assert.ok(existsSync(join(copy, m[0])), `${file}: ${m[0]}`)
  }
  // What setup installs is the same, file by file.
  const ship = skillFiles(skill)
  assert.deepEqual([...ship.keys()].sort(), readdirSync(skill, { recursive: true, withFileTypes: true }).filter((d) => d.isFile() && !d.name.startsWith('.')).map((d) => posix.join(...relative(skill, join(d.parentPath, d.name)).split(sep))).sort())
})

test('the commands name their guides by a path that can be opened from any project', async () => {
  const b = project()
  for (const said of [(await b.cli('new', 'orders')).out, (await b.cli('bind', '--help')).out, texts.en.testsNeedStepped('f'), texts.tr.testsNeedStepped('f'), texts.tr.made('d')]) {
    const paths = said.match(/(?:[A-Za-z]:)?[\\/][^\n"`]*?(?:authoring|binding)\.md/g) ?? []
    assert.ok(paths.length > 0, said)
    for (const p of paths) assert.ok(existsSync(p), p)
  }
})

test('the start command: by name when the name leads here, else by full path', () => {
  const dir = tempDir(), script = join(dir, 'main.js')
  writeFileSync(script, ''); chmodSync(script, 0o755); mkdirSync(join(dir, 'bin')); symlinkSync(script, join(dir, 'bin/pathstorm'))
  // On Windows the name leads to a .cmd file, which agents cannot start, so it is always the full path there.
  const windows = process.platform === 'win32'
  assert.deepEqual(launcher(script, { PATH: join(dir, 'bin') }, '1.0.0'), windows ? { command: process.execPath, args: [script, 'mcp'] } : { command: 'pathstorm', args: ['mcp'] })
  assert.deepEqual(launcher(script, { PATH: '' }, '1.0.0'), { command: process.execPath, args: [script, 'mcp'] })
  assert.deepEqual(launcher('/x/_npx/1/main.js', {}, '1.0.0'), windows ? { command: 'cmd', args: ['/c', 'npx', '-y', 'pathstorm@1.0.0', 'mcp'] } : { command: 'npx', args: ['-y', 'pathstorm@1.0.0', 'mcp'] })
})

test('doctor: other computers get the exact repair, or a clear no', async () => {
  const good: Machine = { platform: 'darwin', arch: 'arm64', node: '22.18.0', macos: '15.0', translated: false, glibc: null, clang: '17.0.0', linuxTool: null, wsl: false, engine: true, ui: true, skill: true, mysqld: '/x' }
  const bad = (m: Partial<Machine>) => diagnose({ ...good, ...m }, 'en').filter((c) => !c.ok && c.required).map((c) => `${c.id}: ${c.text} -> ${c.fix}`).join('\n')
  const linux = { platform: 'linux', arch: 'x64', macos: null, glibc: '2.39', clang: '18.1', linuxTool: 'apt-get' }
  assert.equal(bad({}), ''); assert.equal(bad(linux), '')
  assert.match(bad({ arch: 'x64' }), /Intel processor are not supported/)
  assert.match(bad({ arch: 'x64', translated: true }), /arm64 version of Node/)
  assert.match(bad({ ...linux, glibc: null }), /musl, for example Alpine/)
  assert.match(bad({ ...linux, glibc: '2.26' }), /glibc 2\.27 or newer/)
  assert.match(bad({ ...linux, clang: null }), /sudo apt-get install clang/)
  assert.match(bad({ ...linux, clang: '14.0' }), /clang 14\.0 -> sudo apt/)
  assert.match(bad({ clang: null }), /xcode-select --install/)
  assert.match(bad({ node: '20.1.0' }), /Install Node\.js 22\.18/)
  assert.match(bad({ macos: '14.6' }), /macOS 15 or newer/)
  assert.match(bad({ engine: false }), /pathstorm doctor --install/)
  assert.match(bad({ platform: 'freebsd' }), /not supported/)
  // What was not tested is said; what was tested is not doubted.
  const doubts = (m: Partial<Machine>) => diagnose({ ...good, ...m }, 'en').filter((c) => c.id === 'untested').length
  assert.deepEqual([doubts({}), doubts(linux), doubts({ ...linux, arch: 'arm64' }), doubts({ ...linux, wsl: true }), doubts({ platform: 'win32', arch: 'x64' })], [0, 0, 1, 1, 1])
  assert.match(bad({ platform: 'win32', arch: 'x64', clang: '14.0' }), /LLVM/)
  // The engine part refuses the same systems.
  const { archiveFor } = await import('../../src/engine/toolchain.ts')
  for (const [m, host] of [[{}, { platform: 'darwin', arch: 'arm64', release: '24.0.0' }], [{ arch: 'x64' }, { platform: 'darwin', arch: 'x64', release: '24.0.0' }], [{ macos: '14.0' }, { platform: 'darwin', arch: 'arm64', release: '23.0.0' }],
    [linux, { platform: 'linux', arch: 'x64', release: '6', glibc: '2.39' }], [{ ...linux, glibc: null }, { platform: 'linux', arch: 'x64', release: '6' }], [{ ...linux, glibc: '2.26' }, { platform: 'linux', arch: 'x64', release: '6', glibc: '2.26' }],
    [{ ...linux, arch: 'arm' }, { platform: 'linux', arch: 'arm', release: '6', glibc: '2.39' }], [{ platform: 'win32', arch: 'x64' }, { platform: 'win32', arch: 'x64', release: '10' }], [{ platform: 'win32', arch: 'arm64' }, { platform: 'win32', arch: 'arm64', release: '10' }]] as const) {
    let accepted = true
    try { archiveFor(host) } catch { accepted = false }
    assert.equal(bad(m) === '', accepted, JSON.stringify(host))
  }
})
