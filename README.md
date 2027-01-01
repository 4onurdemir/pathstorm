<picture>
  <source media="(prefers-color-scheme: dark)" srcset="ui/brand/logo-a-path-leaves-the-eye-on-dark.svg">
  <img src="ui/brand/logo-a-path-leaves-the-eye-on-light.svg" alt="" width="96">
</picture>

# Pathstorm

**Tests the plan before there is code. Then checks that the real code does what the plan says.**

*Trial version 0.7, written in [Blood](https://github.com/anomalyco/blood). [Türkçe](docs/README_TR.md)*

Pathstorm is for people who write software with a coding agent such as Claude Code, Codex, Cursor, Gemini CLI or Qwen Code. It is about work where the order of things matters: payments, credits, queues, retries, cancel, sync. There, something can come twice, stop halfway, overlap or arrive late.

![The same design before and after the repair, as two storms: 2,752 of 3,481 situations break a promise before, none after](docs/assets/storm-plan.jpg)

## What it does

| When | | What you get |
|---|---|---|
| No code yet | `plan` | Where the plan breaks its own promises, where it is silent (as a question for you), where it contradicts itself |
| The code is written | `follow` | "The plan says / the code did", step by step, on your real code. The process is really killed halfway and started again |
| A bug was repaired | `holds` | The order that broke it on the old and the new code, then everybody else who writes the same data, right after every write |
| Before all that | `pick` | Which of these fits, or "none, because ..." |

You do not type these. You ask your agent as before, and it opens the tool when the work needs it. `pathstorm open` shows you the result on one page. Nothing leaves your computer.

**The storm** on that page is your plan: every dot is a real situation it can get into, further out means more steps, higher and brighter means more situations. The ways that break a promise are lit, and you can play them step by step. If an earlier version of the plan was broken, you see both side by side.

![A plan that is silent about one moment: the question for you, the steps that lead there, the way through the storm of all situations, and a door for every sentence of the plan](docs/assets/plan.jpg)

![The code did something else than the plan says: both values side by side, and the step where they part](docs/assets/follow.jpg)

## The locksmith and the guard

Think of a building with 140 doors. Your agent is a skilled locksmith: show it a door and it locks it. When it says "done", it has looked at the doors that seemed important. Pathstorm is the guard who walks along and tries the handles. The guard is not clever and cannot fit a lock. But he does not say "that one is surely locked", and he writes down which doors he did not try.

The agent writes the plan and the small program that connects it with your code. **What nobody wrote down, the guard does not see either.**

## Install

Tell your coding agent:

> Install https://github.com/4onurdemir/pathstorm and set it up for me. Read docs/for-agents.md first.

It is one file of a few megabytes for macOS (Apple silicon) and Linux (x64, arm64). It needs nothing else, and one command takes it back. By hand: [docs/for-agents.md](docs/for-agents.md).

Try it in an empty folder:

```sh
pathstorm plan --init && pathstorm plan plan.json
pathstorm follow --init node && pathstorm follow follow.json
```

Then turn one line of `pay.mjs` round and run `follow` again.

For the storm above:

```sh
pathstorm example file-upload
pathstorm plan file-upload/before.json; pathstorm plan file-upload/plan.json
pathstorm open
```

## What it does not promise

- It never says that your code is correct. It speaks about what was tried, and always says what was not.
- It cannot know whether the data of a plan says the same as its sentences. It reads the data back below each sentence; you compare.
- It does not play two things at exactly the same moment. It holds one still while the other goes on.
- It is not for bugs that happen every time, for speed, looks or price calculations.
- Windows has not been tried.

**What we measured so far:** in our own small trial on one web application (24 runs, the same agent with and without the tool) we could not show that the agent does better with it. Easy and medium work went well both ways. Two hard repairs were hard both ways; with the tool they took about four times as long. The last version closed more of the hidden gaps there, but we had repaired it by looking at exactly these two, so that proves nothing yet. If you try it, we would like to hear where it helped and where it only cost time.

## More

- [The guide your agent reads](app/skill/pathstorm/SKILL.md)
- [Building it from source](app/README.md)
- [The older tool (0.4)](docs/older-tool.md), with its separate maps
- [Privacy](docs/privacy.md) · [Security](SECURITY.md) · [Changes](CHANGELOG.md) · [Decisions](DECISIONS.md)

## Thanks

`plan` is built on [darq-twin](https://github.com/dark-builders/darq-twin) (MIT). Ideas came from FizzBee, spock, tlz, spec-guardian, porism and Specular: [NOTICE](app/NOTICE.md).

License: [MIT + NO CLAUDE (MITNC-1.0)](LICENSE). Parts of others keep their own licenses.
