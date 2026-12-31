<picture>
  <source media="(prefers-color-scheme: dark)" srcset="ui/brand/logo-a-path-leaves-the-eye-on-dark.svg">
  <img src="ui/brand/logo-a-path-leaves-the-eye-on-light.svg" alt="" width="96">
</picture>

# Pathstorm

**Finds bugs that appear only when things happen in an unlucky order, before your users do.**

*Working name, early version. [Türkçe](docs/README_TR.md)*

Pathstorm is a tool for people who write software with a coding agent such as Claude Code, Codex, Cursor, Gemini CLI or Qwen Code. The agent draws a small map of how your code behaves. Pathstorm walks through every order in which the steps on that map can happen and reports the ones that break a rule. Then the agent checks each problem in your real code and fixes it.

This method is called model checking. It has been around for decades, but writing the map by hand takes time and practice. Here your agent writes it, and a program that contains no AI does the judging.

![Every order of events spreads out like a storm on a weather radar; the ones that break a rule are pink](docs/assets/storm.jpg)

![One bug, step by step: who did what, and where the rule breaks](docs/assets/bug.jpg)

## Did the fix hold?

After a fix for a bug of this kind the agent runs `pathstorm holds`. It plays the order that caused the bug on the old code, where it must fail, and on the new code, where it must not. Then it plays the orders beside it: the program dies one line later, another job writes the same record, the lock runs out, the answer comes late. You read one of three answers: **held** in the orders that were tried, **did not hold** with the shortest order that breaks it, or **unknown**. What was not tried is always listed. This works with the project's own test command, in any language, and needs no map.

## What goes wrong in ordinary code

A test usually runs steps in one order: upload, then finish. Real life mixes them. A user presses Cancel while the upload is ending. A payment answer gets lost and the request is sent again. The server restarts between two writes. A nightly job deletes something a slow request is still using.

Each part can be fine alone and pass its tests. The bug lives in the order, and there are too many orders to write a test for each. These are the bugs people describe as "it happens sometimes".

## A short example

This is the cleanup job from [examples/file-upload](examples/file-upload). It removes uploads that were abandoned for more than an hour:

```ts
const old = await db.all("SELECT id, user FROM uploads WHERE status = 'uploading' AND started < now() - ?", OLD)
for (const { id, user } of old) {
  // ...
  await t.run("UPDATE uploads SET status = 'expired' WHERE id = ?", id)
  // ... and the file is deleted
}
```

It looks right. The agent wrote a map of the upload, the cancel button and this job, with the rule "if an upload the user saw as finished disappears, that is a bug". Pathstorm found this path:

| | Who | What happens |
|---|---|---|
| 1 | Upload | starts |
| 2 | Upload | the file arrives on the disk |
| 3 | Upload | is slow, and by now older than an hour |
| 4 | Cleanup job | reads the list of abandoned uploads; this one is on it |
| 5 | Upload | is marked ready, and the user sees "finished" |
| 6 | Cleanup job | removes the upload it read in step 4. **The finished file is gone** |

The job decides in step 4 and acts in step 6 without looking again. The fix is to add `AND status = 'uploading'` to the `UPDATE`, and to go on only if a row was changed. With that change on the map, no path breaks this rule any more.

Up to here it is a *possible* bug: it exists on the map. It becomes a *confirmed* bug only when the real code does the same. [examples/file-upload/story](examples/file-upload/story) does that with a small program and a real MySQL database, then applies the fix and tries again. The example was written for this repository; it does not come from a customer.

## Install

Tell your coding agent:

> Install https://github.com/4onurdemir/pathstorm and set it up for me. Read docs/for-agents.md first.

It asks in which language you want the maps and reports, checks your system, shows you what will be added to your agent's settings, installs the tool and runs a self-test. If a program is missing, it asks first. Start a new session afterwards.

By hand, or if something does not work: [docs/install.md](docs/install.md)

## What using it looks like

You ask for things as before: "let users cancel an export". You do not need to know when model checking helps. For each task the agent decides whether it is worth it, and for most small tasks the answer is no.

If it is, you get one short message:

```
I have drawn the map, so you know.
Actors: User, Export worker, Job that deletes old files
Rules:
- If a cancelled export still shows up as ready, that is a bug.
- If an export stays "in progress" forever, that is a bug.
What I will try:
- cancelling at every moment
- a worker that dies
- two workers taking the same export
If you want to change anything, write it. If not, say "ok" and I will start.
```

Nothing is explored until you answer. After your "ok" the agent does the rest: it tries every order, compares the map with your code, confirms the bugs, fixes them, and tells you what it did and what it did not check. It does not commit, push, or touch live systems or real payments unless you say so.

## What a result means

| You read | It means |
|---|---|
| **Possible bug** | A path on the map breaks a rule. It may turn out that the map or the rule was wrong |
| **Confirmed bug** | Shown in your real code: it fails when the requests overlap and works when they come one at a time. After the fix, the same overlap has to pass |
| **No bug path** | Every path on this map was tried, with these sizes and assumptions, and none breaks these rules |
| **Partial** or **undecided** | The run did not finish, or something was not really tested. It is never shown as clean |

Each result also says whether the map was compared with your real code. There is no single green tick.

## What it does not promise

- It does not show that your code is correct. It speaks about the map, the rules and the sizes that were tried.
- It cannot see behavior that is missing from the map, or notice every rule nobody wrote down.
- It is not made for speed, load, looks, price calculations or parsing.
- Your agent can still misread your code. The tool catches some of those mistakes, not all.

The full list: [What it cannot catch](docs/what-it-cannot-catch.md)

<!-- RESULTS: measured results go here once the test series has been run. Until then, make no claims about how many bugs it finds. -->
We have not published measurements yet. When we do, they will include the bugs it missed and its false alarms.

## Supported systems

| System | State |
|---|---|
| Mac with Apple silicon, macOS 15 or newer | Works; this is where it is developed |
| Linux x64, glibc 2.27 or newer | Tested automatically on Ubuntu 24.04 |
| Linux arm64, glibc 2.27 or newer | An engine exists, but we have not tested it |
| Windows, x64 | Experimental. Maps are tested automatically on Windows Server 2025. Comparing with running code is not tested there, and the engine's makers call their Windows version experimental |
| Mac with an Intel processor, Alpine Linux | Not supported |

You need Node.js 22.18 or newer and clang. The map can describe code in any language. Comparing it with running code is ready for PHP, Python and TypeScript, and overlapping requests are tested with MySQL 8.4 only. PostgreSQL is not supported yet. [Details](skills/pathstorm/docs/binding.md)

## Privacy

Pathstorm has no account and no telemetry, and it does not use the network while it runs. The installation downloads the engine once. Your coding agent is separate: it sends what it reads to its own provider, as it always does. [Details](docs/privacy.md)

## More

[How it works](docs/how-it-works.md) · [Install](docs/install.md) · [What it cannot catch](docs/what-it-cannot-catch.md) · [Comparing with real code](skills/pathstorm/docs/binding.md) · [For agents](docs/for-agents.md) · [The agent's instructions](skills/pathstorm/SKILL.md)

The exploring is done by the `verify` part of [Blood](https://github.com/anomalyco/blood), pinned to one version.

## Licence

The source is public under [MITNC-1.0](LICENSE): permissive terms like MIT, with a section that grants no rights to Anthropic, its affiliates and those acting for them. Everybody else may use, change and share it under the same licence, with the coding agent of their choice. It is not an OSI-approved open source licence. The LICENSE file is what counts.
