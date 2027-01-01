# Pathstorm 0.6 (trial, written in Blood)

Checks the plan before there is code, then checks that the real code does what the plan says, and checks whether a fix really held.

*[Türkçe](README_TR.md)*

| When | Command | What you get |
|---|---|---|
| Before the work | `pathstorm pick` | Which of these tools fits, or none, and why |
| No code yet | `pathstorm plan plan.json` | Where the plan breaks its own promises, where it is silent, where it contradicts itself |
| The code is written | `pathstorm follow follow.json` | "The plan says / the code did", step by step, on the real code, with real deaths of the process |
| A bug was repaired | `pathstorm holds holds.json` | The order that broke it on the old and the new code, then the orders beside it |
| To look at it | `pathstorm open` | The verdict, every step with a play button, and a door for everything that was tried. One file, nothing leaves the computer. `--plain`: only text |

You do not type these yourself. Your coding agent does; the guide is in [skill/pathstorm](skill/pathstorm/SKILL.md).

## Try it in one minute

```sh
pathstorm plan --init && pathstorm plan plan.json
pathstorm follow --init node && pathstorm follow follow.json
```

Then turn one line of `pay.mjs` round and run `follow` again.

## Build and install

Needs Blood 0.0.28 to build; the finished program is one file and needs nothing.

```sh
blood test && blood build --release -o pathstorm
tools/install.sh ./pathstorm        # shows what it does and asks first
```

The page of `open` is drawn by `../ui/src/result` and lies ready in `src/page/made.blood`, so building the program needs no Node. After a change there: `npm ci --prefix ../ui && npm run result --prefix ../ui`. A test fails as long as the two do not fit.

The program goes to `~/.local/bin/pathstorm`, the guide to `~/.claude/skills/pathstorm`. What was there before is kept, and `tools/install.sh --undo` brings it back, also after an installation that was interrupted. The settings of your agent are not touched: the last line it prints is the one command that offers the program to Claude Code as tools.

## What it does not promise

- It never says that the code is correct. It speaks about the moves that were played.
- It cannot know whether the data says the same as the sentences of the plan. It reads the data back below each sentence; a person has to compare.
- `follow` never plays two things at exactly the same moment; it holds one still while the other goes on.
- It is not for bugs that happen every time, for speed, looks or prices.
- Tried on macOS and on Linux (Debian, arm64) so far.

Where the ideas come from: [NOTICE.md](NOTICE.md).
