# Confirming and fixing

## Is it the map, the rule or the code?

Before you test anything, walk the path step by step and point to the line for each step.

- A step that the code does not allow: the map is wrong. Correct it, explore again.
- The rule asks for something no source supports: the rule is wrong. Change it only with a sentence from the user or a document, and report the change at the top. "So that it passes" is never a reason.
- "This would not happen in practice" is a feeling. Look in the code for what prevents each condition. If you find nothing, it can happen.
- Another safeguard stops the harm for now: status "masked". Name that safeguard.

## Three runs

The first two confirm the bug. The third confirms the fix.

| Run | Must be |
|---|---|
| Old code, requests overlapping or interrupted as in the path | red |
| Old code, the same requests one at a time | green |
| Fixed code, same overlap as the first run | green |

- **Keep the old code before you change it.** `prove` needs both versions. If the old code is not exactly what the last commit holds, or there is no repository, copy the folder to a place outside the project first. Do not commit for this.
- You can run `prove` before the fix exists. It then makes only the first two runs count. Run it again with the fix, on the run in which the bug was found (`--run <run>`).
- The settings go into `prove.<finding>.json` next to the map; [docs/binding.md](../../docs/binding.md) and `prove --help` describe them.
- Red counts only if the rule was seen to break. A compile error, a missing function, a failed setup or a timeout is not evidence.
- The second run is red as well: it is an ordinary bug. Fix it, and report it as such.
- Results change between repeats: report "unstable", not "confirmed".
- Do not leave the timing to luck and do not use sleeps. The tool holds one request at the statement the path names.
- If you are looking for the cause of a reported problem: a path that *can* cause it is not yet *the* cause. Compare it with the logs or the damaged records. If you cannot, write "can cause this; not shown that it did".
- Test what the user would see (balance, record, stuck job), not the name of your fix. Another correct fix should pass too.

If the tool cannot run this project's code, a repeatable failing test in the project's own test setup is still useful. Report it as that. The status stays "possible", because `prove` did not run.

## Fixing

1. List every place that touches the same data. A fix in one door leaves the others open.
2. Put the fix on the map as a planned safeguard. If it uses data the map does not have, add that data first; otherwise the fix was not tried.
   If the fix changes the order of steps, mark a step that exists only today with `"only": "before"` and one that comes with the fix with `"only": "after"`. If normal use then runs in another order, write it as `allowedAfter` next to `allowed`. [docs/authoring.md](../../docs/authoring.md) shows how.
3. Explore with all rules, above all "work does not get stuck". A new lock can stop everything.
4. Read the list of what the fix now allows and now refuses. Explain each line. If the fix skips work, ask what happens to that work.
5. Write the code. Then change the map to the code you **wrote**, not the one you planned, and compare again.
6. Run the three runs, the old bad paths and the project's tests. Switch the fix off once on the map: the alarm must come back.

Do not do these:

- Waiting longer is not a fix. If the bad order is still possible, it is not fixed.
- Do not remove a safeguard from the code because switching it off broke no rule. A rule may be missing, or another safeguard may cover it.
- Do not fix unrelated things on the way. Mention them in the report.

If the bug is in code the task did not ask you to change, or could not be confirmed there, report it and leave the code alone.
