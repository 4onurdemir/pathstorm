# Install, update, remove: the older tool (0.4)

For the program of 0.5 read [for-agents.md](for-agents.md); it is one file and needs none of this.

Back to the [README](../README.md). The easiest way is to ask your coding agent; it follows [older-for-agents.md](older-for-agents.md). This page is for doing it by hand.

## What you need

| | |
|---|---|
| System | Mac with Apple silicon, macOS 15 or newer |
| Node.js | 22.18 or newer |
| clang | On a Mac: `xcode-select --install` |
| Disk and network | The engine is downloaded once, about 140 MB |

`pathstorm holds` itself needs only Node.js and whatever your project's tests need. clang and the engine are for maps.

If the tool shall hold requests at a MySQL statement by itself, it also needs MySQL 8.4 on your computer (the `mysqld` program). It starts its own temporary server and does not use your existing databases.

**Linux** x64 (glibc 2.27 or newer, clang 16 or newer) is tested automatically on Ubuntu 24.04. For arm64 an engine exists, but we have not tested it. **Windows** x64 is experimental: maps are tested automatically on Windows Server 2025, comparing with running code is not, and the makers of the engine call its Windows package experimental. It needs clang 16 or newer with the Visual Studio Build Tools (C++ workload and Windows SDK). Linux inside WSL2 may work; nobody has tried that. **Intel Macs and Alpine Linux** are not supported.

## Install

```sh
git clone --depth 1 https://github.com/4onurdemir/pathstorm.git
cd pathstorm && npm pack && npm install -g ./pathstorm-*.tgz
pathstorm setup
pathstorm doctor
pathstorm selftest
```

`npm pack` builds the tool and its local page into one package file, and that file is installed. Do not install with `npm install -g git+https://...`. You need the folder again only for updates.

`setup` asks once for your language, for example `en` or `tr` (or give it: `pathstorm setup --language tr`). From then on the agent writes everything you read in that language. The tool's own sentences exist in English and Turkish; for another language they stay English. `pathstorm language` shows the choice, `pathstorm language de` changes it, and `--this-project` changes it for one project only.

Then `setup` does two things:

1. It installs the engine into the tool's own cache folder, after comparing it with a fixed checksum. Nothing else on your system uses it.
2. It connects the tool to the coding agents it finds. In a terminal it shows the changes and asks. Without a terminal, for example when an agent runs it, it writes only with `--yes`. `--dry-run` never writes, and `--no-engine` leaves the engine out. It keeps copies of the files it changes, and `setup --undo` takes everything back.

`doctor` looks for missing parts and prints the command that repairs them. `selftest` runs maps with known answers. If it fails, do not trust any result.

To see the tool at work without an own project: make an empty folder and run

```sh
pathstorm holds --init python        # or typescript, php
pathstorm holds tests/holds/holds.json
```

It writes a small example with a test and plays it: the old code breaks, the new code stands. The answer is UNKNOWN, because it is the example and not your code. The last line names the command that shows the result on a page.

For a map: make an empty folder and run `pathstorm example` in it. It puts an example there, code included, and explores it. (In a folder with files of your own, `pathstorm example` only lists the examples; give a name to put one there.) `pathstorm example --proof` also shows its bugs in the real code; that needs MySQL and downloads the package `mysql2` into a temporary folder, after asking you.

Then **start a new session** in your coding agent. A running session usually does not see new tools.

## Which agents

`setup` knows Claude Code, Codex, Cursor, Gemini CLI, Qwen Code and OpenCode. It connects those it finds on your computer. To name them yourself, use `--agent` with `claude`, `codex`, `cursor`, `gemini`, `qwen` or `opencode`, separated by commas.

Each agent gets two things: the skill (its instructions) and the MCP server, which offers the commands as tools. Claude Code reads the skill from `~/.claude/skills/`, the others from `~/.agents/skills/`.

For another agent, copy [`skills/pathstorm`](../skills/pathstorm) as a whole folder to where that agent reads skills. If it supports MCP, the server is started with `pathstorm mcp`:

```json
{ "mcpServers": { "pathstorm": { "command": "pathstorm", "args": ["mcp"] } } }
```

## The reminder

Agents forget tools they rarely use. `setup` can add this reminder to your agent's instruction file (`CLAUDE.md`, `AGENTS.md`, `GEMINI.md` or `QWEN.md`). It writes it only if you run `pathstorm setup --write-reminder` **in the folder of your project**. The text is:

```
After a fix for something that happens only sometimes, twice, or gets lost or stuck (overlap,
interruption, repetition, late answers), use the pathstorm skill before you say that the fix holds.
If one constraint or a few ordinary tests settle it, use those.
```

## In your projects

The tool writes to one folder, `.pathstorm/`. The rules and maps in it are worth keeping with your code. The folders `holds/` and `runs/` inside can be deleted at any time; you lose the old results. The test and settings of `holds` lie where your agent put them, usually in `tests/holds/`, and belong to your project.

## Update

```sh
cd pathstorm
git pull
rm -f pathstorm-*.tgz
npm pack && npm install -g ./pathstorm-*.tgz
pathstorm setup --yes
pathstorm selftest
```

An installation from before the language was asked needs it once: `pathstorm setup --language <code> --yes`.

The engine has its own update. `pathstorm update` looks for a newer version that passed this project's checks, installs it beside the old one, tests it, and switches only if the test passes. `pathstorm update --check` only looks. Nothing updates by itself.

## Remove

1. `pathstorm setup --undo` takes back the changes to your agents' settings, the skill, the reminder and the chosen language. Do this first, while the command still exists. What you connected by hand, you also remove by hand.
2. `npm uninstall -g pathstorm`
3. Delete the cache folder, by default `~/.cache/pathstorm`.
4. Delete `.pathstorm/` in your projects if you do not want to keep the rules.

## If something fails

| You see | Do |
|---|---|
| clang is missing | Mac: `xcode-select --install`, then run `setup` again |
| No engine for this system | It is not supported. See the top of this page |
| The checksum does not match | Do not go around it. Delete the download and try again; if it happens again, open an issue |
| The agent does not know the tool | Start a new session, then run `doctor` |
| `selftest` fails | Do not use the results. Open an issue with the output of `doctor` and `selftest` |
