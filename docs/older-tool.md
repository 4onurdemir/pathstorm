# The older tool: Pathstorm 0.4 (TypeScript, npm)

Back to the [README](../README.md). This page is about the version before 0.5. It is still here for two things that the new program does not have yet: **maps** (every order of a large design, `explore`) and the local page of maps. Everything else is done by the new program.


**Checks whether a fix really held, before anyone says "fixed".**

*Trial version. [Türkçe](older-README_TR.md)*

Pathstorm is for people who write software with a coding agent such as Claude Code, Codex, Cursor, Gemini CLI or Qwen Code. It is about bugs that happen only sometimes: something was charged twice, a record got lost, a job got stuck.

After a fix for such a bug, the agent runs `pathstorm holds`. The tool plays the order of events that caused the bug on your old code, where it must break, and on your new code, where it must not. Then it plays the orders beside it. You see what was tried, and what was not.

![The page of a fix that did not hold: the verdict, the old and the new code side by side, and a door for every order](assets/held.jpg)

## The locksmith and the guard

Think of a building with 140 doors. Your agent is a skilled locksmith: show it a door and it locks it. When it says "done", it has looked at the doors that seemed important. Pathstorm is the guard who walks along and tries the handles. The guard is not clever and cannot fit a lock. But he does not say "that one is surely locked", and he writes down which doors he did not try.

**The agent makes the list of doors.** A door that is not on the list, the guard does not see either.

## What you do

You ask as before: "Fix the double charge, and show me that the fix holds." The agent writes the fix and one test. The tool runs the test and gives one of three answers:

| You read | It means |
|---|---|
| **Held**, in the orders that were tried | The old code broke in the reported order, the new code did not, and the important neighbouring orders were tried and held |
| **Did not hold** | An order still breaks the new code. You see it step by step, and whether the old code was like that too or the fix brought it |
| **Unknown** | The old code could not be shown to break, the code could not be run, or too much was left untried |

The neighbouring orders are always the same seven questions: does it die halfway and start again, does the same work come twice, does another path write in between, does the lock run out, are the tries used up, does the answer come late, is there a record the old version left behind?

`pathstorm open <run>` shows the result on a local page. Nothing leaves your computer.

## Install

Tell your coding agent:

> Install https://github.com/4onurdemir/pathstorm and set it up for me. Read docs/older-for-agents.md first.

It asks in which language you want the results, checks your system, shows you what will be added to your agent's settings, installs the tool and runs a self-test. If a program is missing, it asks first. Start a new session afterwards.

By hand, or if something does not work: [docs/install.md](install.md)

## What it does not promise

- It never says that your code is correct. It speaks about the orders that were tried.
- It does not claim to find more bugs than a good agent that is asked the right question. It makes sure the question is asked, runs the answer on the real old and new code, and shows what was left out.
- The test reports by itself what happened during a run. A careless test can mislead the tool, so the test belongs to what you review.
- What the agent calls impossible is shown as that. The tool does not check it.
- It is not made for bugs that happen every time, speed, looks or price calculations.

More: [What it cannot catch](what-it-cannot-catch.md)

<!-- RESULTS: measured results go here once they are published. Until then, make no claims about how many bugs it finds. -->
We have not published measurements yet.

## Second use: a design without code

If a design would be expensive to undo, the agent can draw a small map of it, and the tool tries every order of steps on that map. This is called model checking. You see the map in one short message first, and nothing starts before your "ok". [How it works](how-it-works.md)

![Every order of events spreads out like a storm on a weather radar; the ones that break a rule are pink](assets/storm.jpg)

## Supported systems

| System | State |
|---|---|
| Mac with Apple silicon, macOS 15 or newer | Works; this is where it is developed |
| Linux x64, glibc 2.27 or newer | Tested automatically on Ubuntu 24.04 |
| Linux arm64, glibc 2.27 or newer | An engine exists, but we have not tested it |
| Windows, x64 | Experimental. Maps are tested automatically on Windows Server 2025. Comparing with running code is not tested there, and the engine's makers call their Windows version experimental |
| Mac with an Intel processor, Alpine Linux | Not supported |

You need Node.js 22.18 or newer. `holds` runs the project's own test command, so it works with any language and database; `pathstorm holds --init` writes a test to start from for PHP, TypeScript and Python. It has been run on macOS and not yet on Windows. clang and the engine are needed only for maps. Holding a request at a database statement by itself works with MySQL 8.4 only.

## Privacy

Pathstorm has no account and no telemetry, and it does not use the network while it runs. The installation downloads the engine once. Your coding agent is separate: it sends what it reads to its own provider, as it always does. [Details](privacy.md)

## More

[How it works](how-it-works.md) · [Install](install.md) · [What it cannot catch](what-it-cannot-catch.md) · [Comparing with real code](../skills/pathstorm/docs/binding.md) · [For agents](older-for-agents.md) · [The agent's instructions](../skills/pathstorm/SKILL.md)

The exploring is done by the `verify` part of [Blood](https://github.com/anomalyco/blood), pinned to one version.

## Licence

The source is public under [MITNC-1.0](../LICENSE): permissive terms like MIT, with a section that grants no rights to Anthropic, its affiliates and those acting for them. Everybody else may use, change and share it under the same licence, with the coding agent of their choice. It is not an OSI-approved open source licence. The LICENSE file is what counts.
