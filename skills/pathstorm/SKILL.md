---
name: pathstorm
description: Checks whether a fix really holds before anyone says "fixed". Open it, without being asked, after you fixed, or when you review a fix for, a bug that depends on order or timing - it happens only sometimes, something was charged, sent or created twice, a record got lost or overwritten, a job got stuck, two requests raced, a retry or a crash left half the work - and when such a bug came back. For money or data, run it before you say that the fix holds. It runs your test on the old and the new real code, first the order that broke it, then the neighbouring orders (dies halfway, lock runs out, same job twice, another writer, late answer), and says HELD, DID NOT HOLD or UNKNOWN. Seeing the cause by reading, or having used a lock or a transaction, is no reason to skip. Also for one case without code, a design with overlapping or interrupted work that would be expensive to undo. Do not open it for a bug that happens every time, for one that a single unique key, constraint or SQL statement closes with little harm if it is wrong, or for wording, layout, speed, renames and plain queries.
---

# Did the fix hold?

A fix closes the order you thought of. The next bug sits in the order beside it: the same crash one line later, the other job that writes the same row, the lock that runs out. You can judge each of these when asked. You rarely ask yourself all of them. This is the exam: `pathstorm holds` plays them on the real code.

Four things never change:

1. **The tool gives the verdict, not you.** Never say "held" without a run that says HELD. Report UNKNOWN as unknown.
2. **Never say "the code is correct".** Say which orders were tried and which were not.
3. **A run counts only if the disturbance really happened.** Write evidence where things happen, never "to make it count". Never call something impossible to get a better verdict.
4. **Do not bend the exam to the fix.** If an order breaks the new code, repair the code. Change the test only if you can show with `file:line` that the order cannot happen.

Work without asking the user for approval. Ask once, and only this, if neither the code nor the request tells it: **what must never happen?** Write to the user in the user's language.

## 1. Read before you test

1. **The difference.** Read the fix (`git diff`), and what it replaced.
2. **What must not happen.** One sentence about results a person would notice: "one order is charged twice". Not "the lock is held".
3. **Every path that writes the same data.** Search the whole project for the table, the model and the file: other endpoints, workers, scheduled commands, webhooks, admin pages, scripts, imports. Note `file:line` for each. Fixes most often fail here: one path got the lock, the others did not.
4. **Every lasting write of the repaired path**, in order: rows, files, messages, calls to outside services. Between any two of them the process can die.

## 2. Is there something simpler?

If one unique key, constraint, conditional `UPDATE ... WHERE` or a single transaction makes the bad result impossible **for all writers**, propose that instead of the fix, or as the fix. Is it in place, does it cover every path of step 1, and is the harm small? Then one ordinary test is enough: say so and stop here.

It is not enough when something outside the database takes part (payment, mail, file, queue), when work can get stuck, or when a path goes round it. Write the reason into `whyNotOneConstraint` and go on.

## 3. The order that broke it

`pathstorm holds --init <php|typescript|python>` writes a test and settings that run as they are, on a small example. Run it once, then change the places marked CHANGE. For another language use the closest one as a pattern.

Write one test program in the project's own language that plays an order by its id. It has to call the **real code**, on a throwaway database and folder, with stand-ins only for outside services. [orders.md](orders.md) shows how to stop a request at a point, kill it for real, and write the evidence. Read it before you write the test.

`pathstorm holds --help` prints a complete settings file and all lines of evidence. Put the settings beside the test, for example `tests/holds/<name>.json`:

- `old` and `new`: a commit or a folder. Not committed yet: `"old": "HEAD", "new": "."`.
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
| `second-writer` | another path writes while the first stands still; one order for **each** writer | Does it take the same lock? Does the first one write over it? |
| `expires` | lock, lease or claim runs out while the first still works | Can the first one still write when it goes on? |
| `exhausted` | the last allowed try fails | Who knows about it? Is the work lost silently? |
| `late` | the answer arrives after the timeout, the cancel or the retry | Is it applied to something that has moved on? |
| `leftover` | a record as the old version left it, before the new code runs | Does the new code understand it, or wait for ever? |

Think of the order that would hurt **this** fix most and play it first. A fix that adds a lock: die while holding it, let it run out. A fix that adds a status: die right after it is set. A fix that adds a retry: the first try succeeded, only its answer was lost. A fix that moves a write: die between the old and the new place.

At the end of every order the test says two things: did the rule hold, and **was the work done**. A fix that never charges twice because it no longer charges at all has not held.

**Too many orders to choose from by hand?** Then a small throwaway model may pick them: five to ten steps, only this data, `pathstorm explore <map> --pick` (how to write it: [writing-the-map.md](writing-the-map.md)). No approval is needed, and its result says nothing about the code. Play the orders it finds with `holds`, then delete the map. Most fixes do not need this.

## 5. Run all of it and act on the verdict

```sh
pathstorm holds tests/holds/pay.json
```

- **HELD** (exit 0): the breaking order is red on the old code and green on the new, and the important neighbours were tried and held.
- **DID NOT HOLD** (exit 1): the shortest order that breaks it is at the top, with its command. Repair the code for that order, keep the order in the test, and run **everything** again, because a repair can open the order beside it. After the third failed repair, stop patching: say what the design cannot do and propose another one (section 2, or a map).
- **UNKNOWN** (exit 4): it says why: the old code was not shown to break, an important neighbour was not tried, runs differ, a writer is on no list. Remove the reason. If you cannot, say "I do not know whether it holds", and why.

The answer also says whether an order went wrong on the old code too (the fix does not reach it) or only since the fix (the fix made it). Tell the user which. If an order can be closed only by a decision of the user, for example a second mail now and then or a lost one, say so and let the user choose; the verdict stays what it is.

If a red order looks wrong to you, check the test first: does it use the code as the program does? Is the control run (`PATHSTORM_CALM=1`) green? Then decide, with `file:line`.

"Seems to write the same data" is found by words. Look at each line: a writer goes into `writers` with an order of its own, anything else into `notWriters` with the reason.

## 6. Tell the user

In this order, short:

1. The verdict, in words: it held in the orders that were tried; it did not hold; or I do not know.
2. Old code: what went wrong, once. New code: the same order, what happens now.
3. The neighbouring orders that were tried, one line each, by what the user would see.
4. **What was not tried**, and what you ruled out and why. Never leave this out, also when all is green.
5. If it did not hold: the shortest order as numbered steps, and what you did about it.

The last line of `holds` names a command, `pathstorm open <run>`. Run it once, at the end, and give the user the address. The page is filled by the tool; write nothing for it.

Leave the test in the project. If the user only asked for a review, change no code: hand over the verdict, the order and the test.

## When the tool cannot run it

No database here, no way to start the project, an outside service without a stand-in: that is UNKNOWN. Say what is missing. You may still name the orders you doubt from reading, called "possible, not tried". Do not install servers on the user's computer without asking; for MySQL the tool can start a throwaway one if `mysqld` is there. If `pathstorm` itself is missing, say so and play the same orders with an ordinary test; the verdict is then your own, and you say that too.

## Second use: a design without code

Only if the user asks for it, or a mistake would be expensive to undo (money, moved data, a protocol between systems), and the work can overlap or stop halfway. Write a small map of the design, a handful of steps, and let the tool try every order: `new`, `check`, `propose`, wait for the user's ok, `explore`. The steps are in [maps.md](maps.md). Tell the user the shortest order that breaks the design, and what would close it. Once the code exists, this exam is still due.

Do not use a map to look for bugs in finished code in general. It gives back what you drew.
