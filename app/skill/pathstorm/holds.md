# Did the fix hold?

A fix closes the order you thought of. The next bug sits in the order beside it: the same crash one line later, the other job that writes the same row, the lock that runs out. `pathstorm holds` plays them on the old and the new real code and says HELD, DID NOT HOLD or UNKNOWN.

Ask the user once, and only this, if neither the code nor the request tells it: **what must never happen?** A run counts only if the disturbance really happened; write evidence where things happen.

## 1. Read before you test

1. **The difference.** Read the fix (`git diff`), and what it replaced.
2. **What must not happen.** One sentence about results a person would notice: "one order is charged twice". Not "the lock is held". And beside it: **who else writes this data, what do they write, and who would notice if it got lost?** The money can be right while the text an editor typed by hand, a new address or a cancel is gone. Each of them is a writer with an order of its own (4).
3. **Every path that writes the same data.** Search the whole project for the table, the model and the file: other endpoints, workers, scheduled commands, webhooks, admin pages, scripts, imports. Note `file:line` for each. Fixes most often fail here: one path got the lock, the others did not.
4. **Every lasting write of the repaired path**, in order: rows, files, messages, calls to outside services. Between any two of them the process can die.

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

A run that cannot count is not repeated, so `--only` answers quickly while you work on the test. Slow tests: `"parallel": 2` plays neighbours side by side, but only with `sharesNothing`, the reason why two runs cannot meet (own database, own folder, no common port or queue). In doubt leave it out.

If the old code does not turn red, stop and find out why: the test misses the moment, or the cause is another one. A fix for a bug nobody has shown proves nothing.

## 4. The neighbouring orders

Go through all seven, on the **new** code. For each one add an order, or write why it cannot happen (`notPossible`, with `file:line`), or that you did not try it (`notTried`). The tool counts them and lists what is missing.

| Kind | Order | Ask |
|---|---|---|
| `dies` | killed right behind a write, then started again; one order for **each** write | Who comes back, and what does it find? Is it done twice, or never? |
| `twice` | the same job, click or message comes again, during the first and after it | What recognises the second one? |
| `second-writer` | another path writes while the first stands still; one order for **each** writer | Does it take the same lock? Is what it wrote still there when the first one has gone on? |
| `expires` | lock, lease or claim runs out while the first still works | Can the first one still write when it goes on? |
| `exhausted` | the last allowed try fails | Who knows about it? Is the work lost silently? |
| `late` | the answer arrives after the timeout, the cancel or the retry | Is it applied to something that has moved on? |
| `leftover` | a record as the old version left it, before the new code runs | Does the new code understand it, or wait for ever? |

Think of the order that would hurt **this** fix most and play it first. A fix that adds a lock: die while holding it, let it run out. A fix that adds a status: die right after it is set. A fix that adds a retry: the first try succeeded, only its answer was lost. A fix that moves a write: die between the old and the new place.

At the end of every order the test says two things: did the rule hold, and **was the work done**. A fix that never charges twice because it no longer charges at all has not held.

At the end of every `second-writer` order it says a third: **is the work of the other one still there?** (`theirs kept`, `theirs refused`, `theirs lost`, see [orders.md](orders.md)). Read what that one wrote, not your own result. Without this line the order does not count; a loss counts like a broken rule. If it is right that it gets lost, because a cancel or a newer version replaces it, write the reason into `mayLose` of this order; it stands in the result. For `late` and `expires` the line is not asked for, but write it when somebody else decided something in between: does the late answer undo the cancel?

**Too many orders to choose from by hand?** Then the repair needs a plan: write a small one ([plan.md](plan.md)), and play the orders that break it here.

## 5. Run all of it and act on the verdict

```sh
pathstorm holds tests/holds/pay.json
```

- **HELD** (exit 0): the breaking order is red on the old code and green on the new, and the important neighbours were tried and held.
- **DID NOT HOLD** (exit 1): the shortest order that breaks it is at the top, with its command. Repair the code for that order, keep the order in the test, and run **everything** again, because a repair can open the order beside it. After the third failed repair, stop patching: say what the design cannot do and propose another one: section 2, or a `plan`.
- **UNKNOWN** (exit 4): it says why: the old code was not shown to break, an important neighbour was not tried, the test does not say what became of the other one's work, runs differ, a writer is on no list, a file changed while the orders were played (do not edit the project while it runs). Remove the reason. If you cannot, say "I do not know whether it holds", and why.

Exit 2: something in the settings is wrong, and nothing ran. Exit 130: stopped by Ctrl-C, no result.

The answer also says whether an order went wrong on the old code too (the fix does not reach it) or only since the fix (the fix made it). Tell the user which. If an order can be closed only by a decision of the user, for example a second mail now and then or a lost one, say so and let the user choose; the verdict stays what it is.

If a red order looks wrong to you, check the test first: does it use the code as the program does? Is the control run (`PATHSTORM_CALM=1`) green? Then decide, with `file:line`.

"Seems to write the same data" is found by words. Look at each line: a writer goes into `writers` with an order of its own, anything else into `notWriters` with the reason. In a file you have named, it shows the other functions that seem to write; `"src/pay.ts:58": "..."` speaks of the one function around that line.

## 6. Tell the user

In this order, short:

1. The verdict, in words: it held in the orders that were tried; it did not hold; or I do not know.
2. Old code: what went wrong, once. New code: the same order, what happens now.
3. The neighbouring orders that were tried, one line each, by what the user would see.
4. **What was not tried**, and what you ruled out and why. Never leave this out, also when all is green.
5. If it did not hold: the shortest order as numbered steps, and what you did about it.

The last line of `holds` names a command, `pathstorm open <run>`. Run it once, at the end, and give the user the address. The page is filled by the tool; write nothing for it.

A result belongs to the files it was made from. When the repaired code, the test or the settings change, the page says UNKNOWN; run `holds` again before you repeat an old verdict.

Leave the test in the project. If the user only asked for a review, change no code: hand over the verdict, the order and the test.

## When the tool cannot run it

No database here, no way to start the project, an outside service without a stand-in: that is UNKNOWN. Say what is missing. You may still name the orders you doubt from reading, called "possible, not tried". Do not install servers on the user's computer without asking; for MySQL the tool can start a throwaway one if `mysqld` is there. If `pathstorm` itself is missing, say so and play the same orders with an ordinary test; the verdict is then your own, and you say that too.
