# Did the fix hold?

A fix closes the order you thought of. The next bug sits in the moment beside it: the same crash one line later, the other job that writes the same row, the hours between two processes. `pathstorm holds` plays them on the old and the new real code and says HELD, DID NOT HOLD or UNKNOWN. **You say who writes and what is written. The tool decides who meets whom, and when.**

Ask the user once, and only this, if neither the code nor the request tells it: **what must never happen?** A run counts only if the disturbance really happened; write evidence where things happen.

## 1. Read before you test

1. **The difference.** Read the fix (`git diff`), and what it replaced.
2. **What must not happen.** One sentence about results a person would notice: "one order is charged twice". Not "the lock is held". And beside it: **who else writes this data, what do they write, and who would notice if it got lost?** The money can be right while the text an editor typed by hand, a new address or a cancel is gone.
3. **All who write the same data** (`writers`). Search the whole project for the table, the model and the file: other endpoints, workers, scheduled commands, webhooks, admin pages, scripts, imports, the page where people type. Note `file:line` for each.
4. **All lasting writes of the whole work, in their order** (`writes`): rows, files, messages, calls to outside services. The work is not over when the first process ends: if a worker takes the money and a command delivers hours later, both belong here. In the time between them everybody can come, and this is the moment that is forgotten most.

What is missing in 3 or 4 is never tried, and no result will say so.

## 2. Is there something simpler?

If one unique key, constraint, conditional `UPDATE ... WHERE` or a single transaction makes the bad result impossible **for all writers**, propose that instead of the fix, or as the fix. Is it in place, does it cover every path of step 1, and is the harm small? Then one ordinary test is enough: say so and stop here.

It is not enough when something outside the database takes part (payment, mail, file, queue), when work can get stuck, or when a path goes round it. Write the reason into `whyNotOneConstraint` and go on.

## 3. The order that broke it

`pathstorm holds --init <php|typescript|python>` writes a test and settings that run as they are, on a small example. Run it once, then change the places marked CHANGE. For another language use the closest one as a pattern.

Write one test program in the project's own language that plays an order by its id. It has to call the **real code**, on a throwaway database and folder, with stand-ins only for outside services. [orders.md](orders.md) shows how to stop a request at a point, kill it for real, and write the evidence. Read it before you write the test.

`pathstorm holds --help` prints a complete settings file and all lines of evidence. Put the settings beside the test, for example `tests/holds/<name>.json`:

- `old` and `new`: a commit or a folder. Not committed yet: `"old": "HEAD", "new": "."`. Once the fix is committed, `HEAD` is the new code: write the number of the old commit there.
- `carry`: the test and installed packages, copied into the old code. Never the repaired files.
- `breaking`: the order from the bug report. It must be red on the old code for the reason in your sentence, and green on the new code.

```sh
pathstorm holds tests/holds/pay.json --only two-clicks
```

A run that cannot count is not repeated, so `--only` answers quickly while you work on the test. What the tool made itself is played once, and again only if it does not simply hold. Nine writers and five writes are 50 encounters: with runs of one to four seconds that takes MIN minutes, and with `"parallel": 4` PAR. `parallel` needs `sharesNothing`, the reason why two runs cannot meet (own folder, no common port or queue; with `mysql` each has a server of its own). In doubt leave it out.

If the old code does not turn red, stop and find out why: the test misses the moment, or the cause is another one. A fix for a bug nobody has shown proves nothing.

## 4. The encounters, and the other kinds

The tool makes the table itself: every writer right after every write, and the death of the process right after every write, on the **new** code. You do not pick moments and write no orders for them. Your test reads `PATHSTORM_KIND`, `PATHSTORM_AT` and `PATHSTORM_WRITER` and plays what they say ([orders.md](orders.md); the pattern of `--init` does it already).

- **Right after a write** means: this write is there for good, and the next one has not begun. If the next one belongs to another process, end the first, let the other one come, and only then start the second.
- **It cannot come in between?** Play it all the same. If it has to wait for a lock, the test says `waited`, and that counts as tried.
- **It cannot happen at all?** One reason for one encounter, with the line that shows it: `"cancel@closed": "a closed order has no cancel button, src/cancel.ts:11"`. There is no way to leave out a writer as a whole. A write that ends together with a later one in the same transaction may say so once, as `together`.
- **Every encounter that was neither tried nor given a reason keeps the answer at UNKNOWN.** The first lines of the result name them.

At the end of every order the test says two things: did the rule hold, and **was the work done**. A fix that never charges twice because it no longer charges at all has not held. Where a second writer came it says a third: **is the work of the other one still there?** (`theirs kept`, `theirs refused`, `theirs lost`). Read what that one wrote, not your own result. A loss counts like a broken rule. If it is right that it gets lost, because a cancel or a newer version replaces it, write the reason into `mayLose`; it stands in the result.

The other kinds need steps of their own. For each one add an order to `neighbours`, or write why it cannot happen (`notPossible`), or that you did not try it (`notTried`).

| Kind | Order | Ask |
|---|---|---|
| `twice` | the same job, click or message comes again, during the first and after it | What recognises the second one? |
| `expires` | lock, lease or claim runs out while the first still works | Can the first one still write when it goes on? |
| `exhausted` | the last allowed try fails | Who knows about it? Is the work lost silently? |
| `late` | the answer arrives after the timeout, the cancel or the retry | Is it applied to something that has moved on? Does it undo what somebody decided in between? |
| `leftover` | a record as the old version left it, before the new code runs | Does the new code understand it, or wait for ever? |

An order of your own with `second-writer` or `dies` is welcome where it needs special steps. It counts for its encounter.

**The work itself is too tangled to list its writes?** Then the repair needs a plan: write a small one ([plan.md](plan.md)).

## 5. Run all of it and act on the verdict

```sh
pathstorm holds tests/holds/pay.json
```

- **HELD** (exit 0): the breaking order is red on the old code and green on the new, and every encounter that can happen was tried and held. It says how many: "40 of 40".
- **DID NOT HOLD** (exit 1): the shortest order that breaks it is at the top, with its command. Repair the code for that order, keep the order in the test, and run **everything** again, because a repair can open the order beside it. After the third failed repair, stop patching: say what the design cannot do and propose another one: section 2, or a `plan`.
- **UNKNOWN** (exit 4): it says why: the old code was not shown to break, encounters are missing, the test does not say what became of the other one's work, runs differ, a writer is on no list, a file changed while the orders were played (do not edit the project while it runs). Remove the reason. If you cannot, say "I do not know whether it holds", and why.

Exit 2: something in the settings is wrong, and nothing ran. Exit 130: stopped by Ctrl-C, no result.

The answer also says whether an order went wrong on the old code too (the fix does not reach it) or only since the fix (the fix made it). Tell the user which. If an order can be closed only by a decision of the user, for example a second mail now and then or a lost one, say so and let the user choose; the verdict stays what it is.

If a red order looks wrong to you, check the test first: does it use the code as the program does? Is the control run (`PATHSTORM_CALM=1`) green? Then decide, with `file:line`.

"Seems to write the same data" is found by words. Look at each line: a writer goes into `writers`, anything else into `notWriters` with the reason. In a file you have named, it shows the other functions that seem to write; `"src/pay.ts:58": "..."` speaks of the one function around that line.

## 6. Tell the user

In this order, short:

1. The verdict, in words: it held in the orders that were tried; it did not hold; or I do not know.
2. Old code: what went wrong, once. New code: the same order, what happens now.
3. How many encounters were tried, and each one that broke, by what the user would see.
4. **What gets lost.** If the result asks "Is that right?", put that question to the user, in plain words, with what the person loses. `mayLose` only says what you think; whether somebody's own writing may disappear is not yours to decide, and it is never a footnote.
5. **What was not tried**, and what you ruled out and why. Never leave this out, also when all is green.
6. If it did not hold: the shortest order as numbered steps, and what you did about it.

The last line of `holds` names a command, `pathstorm open <run>`. Run it once, at the end, and give the user the address. The page is filled by the tool; write nothing for it.

A result belongs to the files it was made from. When the repaired code, the test or the settings change, the page says UNKNOWN; run `holds` again before you repeat an old verdict.

Leave the test in the project. If the user only asked for a review, change no code: hand over the verdict, the order and the test.

## When the tool cannot run it

No database here, no way to start the project, an outside service without a stand-in: that is UNKNOWN. Say what is missing. You may still name the orders you doubt from reading, called "possible, not tried". Do not install servers on the user's computer without asking; for MySQL the tool can start a throwaway one if `mysqld` is there. If `pathstorm` itself is missing, say so and play the same orders with an ordinary test; the verdict is then your own, and you say that too.
