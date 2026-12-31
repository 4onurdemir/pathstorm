# Reading results and reporting

A result has three separate parts. Never fold them into one "passed".

Exit codes: 0 fine, 1 a problem was found, 2 wrong use, 3 the user has not agreed, 4 partial, undecided, or a draft that found nothing, 5 broken map, 6 something is missing here.

## 1. What the map says

| Verdict | Meaning | Next |
|---|---|---|
| `POSSIBLE_BUG` | At least one path breaks a rule, or work gets stuck. Valid even if the run is partial | Map, rule or code? Then confirm |
| `NO_BUG_PATH` | Every state of this map was visited and every check passed | Compare with the code; report sizes and assumptions |
| `PARTIAL` | Stopped before the end | Never clean. Repair or report how far it got |
| `SAMPLED` | Only some paths were tried | Never clean |
| `UNDECIDED` | Finished, but something was not really tested | Read `reason`, repair, run again |
| `UNDECIDED` in a draft | No order breaks a rule, but the rules are yours alone | Use it for your own work and say so. For more: `propose` |
| `BROKEN_MAP` | The map does not work | Says nothing about the code. Repair |

Also read, for each run:

- **Rules:** each is `broken`, `held` or `untested`. Untested is not held.
- **Steps that never changed anything:** a mistake in the map, or an impossible step that needs its `offReason`.
- **Safeguards switched off:** if no rule raises an alarm, ask in this order: is a rule missing? Does the map not see the effect? Is a size too small? Does another safeguard cover it (switch both off)? Write the reason.
- **Assumptions switched off:** what breaks belongs in the report, in words the user understands.
- **Bounds:** which were full, and what one more changed.

Read two or three whole paths yourself before you trust a verdict. If a path makes no sense in the real system, the map is wrong.

## 2. How close to the real code

`UNBOUND` (not compared), `BOUND_SEQUENTIAL` (compared one request at a time, n of m), `BOUND_RACE` (compared with overlapping requests, n of m; no contradiction, but not every order was run). Write it in plain words, with the numbers from the tool.

## 3. Each finding

`possible`, `confirmed`, `masked`, `env-insufficient` (could not be run here), `map-wrong`, `rule-wrong`, `accepted` (only the user decides this), `unknown`. Say where it came from: the map, reading, a test or a reviewer. Do not credit the map with something you saw while reading.

## The report

Use `report` for the facts and the coverage; do not describe the coverage from memory. You add your own words with `report <run> --words <file>`: for each finding its id, `summary`, `actual`, `expected`, the status and where it came from, and `pendingDecisions`. The harm comes from the rule in map.json; give your own only if this case differs. A contradiction you found while reading goes in here too, with the origin `reading`. Only `prove` can set "confirmed", and "accepted" needs the user's own words in `userReply`.

```json
{ "findings": [{ "id": "F1", "summary": "An employee can be paid twice for the same month.", "actual": "Two payroll runs read the same list, and both send the money.", "expected": "Each month is paid once.", "status": "possible", "origin": "map" }], "pendingDecisions": [] }
```

- `summary`: one sentence, what goes wrong **for whom**. No step names, no ids, no values.
- `actual` and `expected`: plain words, in the chosen language. Until you write them, the report shows a raw line of the tool ("After 6 steps ... A = Expired") and marks it as not meant for people.

`report <run> --html <file>` writes a page the user can keep. `report <run> --final` closes the work; run it last, on the newest run of the map. It stops while a finding lacks one of its three sentences.

Then, and only then, show the page with `open <run>`, once. If the work ends early, show it at that point instead. If the user is watching already, the open window turns into the report by itself.

What you write in the chat has the form of [section 9 of the skill](SKILL.md#9-what-the-user-reads). If the user asks for the details, give them in this order:

1. The result, how it was compared with the code, and **what was not checked**.
2. Any rule or size that was loosened after the ok.
3. Decisions you are waiting for.
4. Assumptions and sizes.
5. Confirmed bugs, then possible bugs, then contradictions between documents, tests and code.
6. What was fixed, and what the fix now allows or refuses.
7. What turned out not to be a bug, and why.

Leave out points that are empty, except the first.

For each bug: the harm in one sentence; what happened and what should have happened; a short table of the steps with who, what and which value changed, with the breaking moment marked; file and line; the fix; the status. Raw output goes last or in a file.

Example of an honest clean result:

> No path breaks the 4 rules in this map. Compared with the real code one request at a time (<n> of <m>), not with overlapping requests. Tried with 2 requests, 1 cleanup job and 1 crash. I assumed that nobody edits these rows by hand. Not checked: speed, the payment provider's own behavior.

If nothing was found, say that. Do not make small remarks look like bugs.
