# For agents: installing Pathstorm

Read this when a user asks you to install this repository. To *use* the tool, read [the guide](../app/skill/pathstorm/SKILL.md) instead.

The user's request covers the steps below. Ask before anything that needs an administrator password, and before you write into the user's agent instruction file. Change no other settings.

## 1. Look at the system

| `uname -sm` | Package |
|---|---|
| `Darwin arm64` | `macos-arm64` |
| `Linux x86_64` | `linux-x64` (glibc 2.27 or newer; not Alpine) |
| `Linux aarch64` | `linux-arm64` (the same) |
| anything else | Stop and say so. Intel Macs and Windows have no package |

## 2. Download and check

Work in a temporary folder, not in the user's project. Take the newest release; releases are marked as trial versions.

```sh
tag=$(curl -fsSL 'https://api.github.com/repos/4onurdemir/pathstorm/releases?per_page=1' | grep -m1 '"tag_name"' | cut -d'"' -f4)
name=pathstorm-macos-arm64            # from the table
base=https://github.com/4onurdemir/pathstorm/releases/download/$tag
curl -fsSLO "$base/$name.tar.gz" && curl -fsSLO "$base/$name.tar.gz.sha256"
shasum -a 256 -c "$name.tar.gz.sha256"     # Linux: sha256sum -c
tar -xzf "$name.tar.gz" && cd "$name"
```

If the sum does not fit, stop. Do not go on with the file. If there is no package for this system in the newest release, say so; building it is described in [app/README.md](../app/README.md).

## 3. Install

```sh
tools/install.sh ./pathstorm          # shows what it would do and asks; --yes after the user agreed
```

It puts the program into `~/.local/bin` and the guide into `~/.claude/skills/pathstorm`, and keeps what was there before. `tools/install.sh --undo` takes it back. It prints one command that connects Claude Code with the tool's server; run it after the user agreed.

If it says that another `pathstorm` comes first in the PATH, that is the older npm version. Tell the user and offer `npm uninstall -g pathstorm`.

**Other agents** (Codex, Cursor, Gemini CLI, Qwen Code, OpenCode): copy the folder `skill/pathstorm` to where that agent looks for skills, and add a server with the command `~/.local/bin/pathstorm mcp` in its own settings format.

## 4. Language and check

1. Ask the user one question: **"In which language should I write the results?"** Then `pathstorm language en` or `pathstorm language tr`. The tool's own sentences exist in these two.
2. `pathstorm doctor` shows what is missing. Lines about languages you do not use are no errors.
3. In an empty temporary folder: `pathstorm plan --init && pathstorm plan plan.json` has to end with exit code 0.

## 5. Tell the user

Short: what was installed where, how to take it back, and that a new session is needed before the agent sees it. Then one sentence they can try: "Plan how a customer pays once, test the plan, then write the code and check it against the plan."

Do not promise that the tool finds more bugs. What was measured so far stands in the [README](../README.md).

## Build it yourself

[app/README.md](../app/README.md).
