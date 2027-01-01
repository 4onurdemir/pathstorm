# Decisions

Why the tool is shaped the way it is. Each decision can be revisited; say what changed since.

## 1. The agent writes, the tool judges

An agent can read code and draw a map of it. It is a poor judge of its own work: it can stop early, overlook a path or believe its own fix. So the agent writes the map, the rules and the test, and ordinary code explores and gives the verdict. The tool calls no model, which also means no account, no model bill and no tie to one agent.

**Cost:** the tool cannot tell that a map leaves something out. Comparing it with the real code reduces that risk; it does not remove it.

## 2. One ok, before exploring

The user sees one short message with the actors, the rules and what will be tried, and answers once. Approving rule by rule sounds safer, but long lists get waved through. The ok belongs to a hash of the map, so a changed map needs a new one, and silence is never an ok.

**Cost:** an ok means "start", not "these rules are right". Reports say that the user agreed to the map, not that they verified it. It does not cover commits, pushes or anything on a live system.

## 3. Blood, pinned, behind a layer

Exploring every order of steps is a solved problem, so we use the `verify` package of Blood instead of writing a checker. Blood is young and changes quickly. We therefore pin one version (0.0.28), check downloads against a SHA-256 stored in the source, and run maps with known answers after an install. Only `engine/` and `src/engine/` know about it. Everything else reads our own result format, so the engine can be replaced.

**Cost:** about 140 MB to download, a need for `clang`, and only the systems the engine runs on. Every upgrade has to be tested.

### Following the engine

New Blood releases come often and we want them soon, but only those that pass our own checks. A daily workflow looks for a newer release, tries it on macOS and Linux (Windows for information), and opens one pull request if everything passes. If something fails, the current engine stays and one issue names the failing check. A person merges, unless the repository variable `ENGINE_AUTO_MERGE` is set to `true`; it is off by default.

The workflow reads only the version number of a release. The release notes are linked, never read or run. The SHA-256 values come from the same release as the archives, so they show that a download has not changed since we tested it, not that the release itself can be trusted. That is one reason a person looks first.

## 4. Three result lines

A result answers three different questions:

1. **What does the map say?** For example, a possible bug, no bug path, or partial.
2. **How far was the map compared with the real code?** Not at all, one request at a time, or with overlapping requests, always with "n of m".
3. **What is known about each finding?** For example possible, confirmed, or masked by another safeguard.

Put into one word, a clean map that nobody compared with the code looks the same as one that was replayed against it, and a possible bug looks like a confirmed one.

**Cost:** more to read. The lines stay in this order everywhere.

## 5. No single green tick

A tick says "the code is correct", which the tool can never know. The most it can say is: in this map, with these sizes and assumptions, no path breaks these rules. Runs that were cut short, crashed or left a rule untested have their own names, so none of them reads as clean.

**Cost:** there is no badge to show off, and a script has to read the separate fields of the result.

## 6. Written again in Blood, one file

Version 0.4 is a package for npm that also downloads a compiler of 140 MB for maps. The new program is one file without any of that. It is written in Blood because the plan check of darq-twin, on which ours is built, is written in it, and because nobody who uses the tool has to care about its language: the only part inside a user's project is a small driver in the language of that project.

**Cost:** Blood is young. Building needs the pinned compiler, every system needs a build of its own, and Windows is open.

## 7. The tool picks the moments, not the agent

In our own trial the agent chose which moments to try, and four times out of four the bug sat in one it had not chosen. The tool knew it ("not tried") and still said HELD. Now the tool makes the whole table, and a hole in it keeps the answer at UNKNOWN. What an agent calls right about somebody else's loss is put to the user as a question.

**Cost:** more runs, and minutes instead of seconds for slow tests.
