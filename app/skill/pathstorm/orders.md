# Playing an order on the real code

The test is one program. `pathstorm holds` starts it once per order and repeat, in the folder of the old or the new code, and gives it:

| Variable | Meaning |
|---|---|
| `PATHSTORM_CASE` | id of the order to play |
| `PATHSTORM_CALM` | `1`: the same work **without** the disturbance (nobody is held or killed, nothing comes twice). Runs only when an order turned red, to show that the order is the reason. Otherwise empty |
| `PATHSTORM_EVIDENCE` | a file; append one line per event, from every process |
| `PATHSTORM_TMP` | an empty folder of this run, for files and small databases |
| `PATHSTORM_OLD` | only for `leftover`: the folder of the old code |

It starts from fresh data every time, looks at the stored result at the end, and ends red (exit code not 0) only when the rule is broken. Load the code under test by a path from the current folder, not from the folder of the test file and not by a fixed path; else both sides run the same code.

## Evidence

The tool reads from the **order of the lines** whether the disturbance took place. So write each line where the thing happens, right when it happens: `at` from inside the held request, `end` right behind the real call, `killed` after you saw the process gone. Append, never rewrite, and flush at once.

| Line | When |
|---|---|
| `begin <name> <what>` | a start of the real code; each start has its own name (`a`, `b`, `a2`). `<what>`: for `second-writer` the id from `writers`, for `twice` the same job both times |
| `at <name> <write id>` | it stands still right behind this write; the id from `writes` |
| `waited <name>` | you **saw** it wait (lock table, "locked" answer, still no result after a time in which it is otherwise done) |
| `killed <name> SIGKILL` | the process is gone. `exit`: ended at once without cleanup. `abandoned`: in the same process, held for ever and never let go. An exception is no death, because `catch` and `finally` still run |
| `expired <name>` | its lock or lease has run out: clock moved, or time stored in the past |
| `arrived <name>` | the held answer is delivered now |
| `exhausted <name>` | the last allowed try has failed |
| `left old-code <what>` | the record was made by running the old code from `PATHSTORM_OLD`; `left by-hand <what>` if you wrote it yourself |
| `end <name> <answer>` | the call came back, also with a refusal |
| `rule holds <what you read>`, `rule broken <what you read>` | once, after everything has ended, read freshly from the stored data: `rule broken charges=2` |
| `theirs kept <what you read>` | for `second-writer`, after everything has ended: what the one who came in between wrote is still there, read freshly from the stored data. `theirs refused <what it was told>`: it was turned away and knows it. `theirs lost <what you read instead>`: it believes that its work is done, and it is gone |
| `work finished <seen>` | the work was done. `refused`: the user was told no. `handed-over`: somebody or something **that exists in the code** will take care of it; name it. `stuck`: nobody will |

What each kind needs, in this order:

- `second-writer`: `at a W`, then `begin b <writer>` and `end b`, `at b ...` or `waited b`, then `end a`; both end. At last one `theirs` line, or `mayLose` in the settings.
- `dies`: `at a W`, `killed a`, then a new `begin` with its `end`. Start again the way the program really does: the job runner, the next cron run, the user's second click. If nothing in the code would ever start it again, start what does run, and say `work stuck`.
- `expires`: `at a W`, `expired a`, `begin b`, `end b`, then `end a`.
- `late`: `at a W` (the request is out), `end b` (cancel, timeout, retry), `arrived a`, `end a`.
- `twice`: two `begin` with the same `<what>`. Add an overlapping order as `second-writer` with the same path.
- `exhausted`: as many `begin` as `attempts`, then `exhausted`. Afterwards ask who finds the work.
- `leftover`: `left ...` before the first `begin`.

## Stopping a request at a point

Do not use a pause of some milliseconds. It hits on one computer and misses on the next. Choose the first way that fits:

1. **A stand-in the code already takes**: the payment client, the mailer, the clock, the queue, a repository passed in. It does the real write, writes `at a W`, and waits until it is let go.
2. **Wrap one function from outside** (monkeypatch, prepended module, test container, a stand-in program first in `PATH`). The code stays unchanged.
3. **MySQL, held by the tool.** Put `"mysql": {"schema": "tables.sql"}` into the settings and `"hold": {"after": "^insert into charges"}` into the order. The tool starts a throwaway server, empties it before each run, holds process `a` at that statement and writes `at a` and `waited b` itself. The test starts `a` as a process of its own with `PATHSTORM_DB_PORT_A`, waits until the evidence file has the `at a` line, then starts `b` with `PATHSTORM_DB_PORT_B`, or kills `a`. For looking: `PATHSTORM_DB_PORT`. Also given: `PATHSTORM_DB_HOST`, `_USER`, `_PASSWORD`, `_NAME`. It works for any language. `PATHSTORM_MYSQLD` names the `mysqld` program if it is not found.
4. **PostgreSQL, SQLite and others:** a trigger or a row lock taken by the test makes the request wait at that write; ask `pg_stat_activity` / `pg_locks` whether it really waits.

Never the project's own database. Laravel, Django and others read the project's `.env` by themselves, so name the throwaway one in the test, and stop if the connection is another one.

Use the same kind of database as the project. A race on SQLite says nothing about a server database. Two requests at once need two connections, and usually two processes or threads.

If the new code makes the second one wait, do not wait for its end before you let the first one go: wait until it ended **or** is seen waiting, then let go.

## Killing

Start `a` as a process of its own, let it write `at a W` and stand still, send SIGKILL, wait until it is gone, then write `killed a SIGKILL`. In a language with one event loop, `abandoned` is enough if the held call never goes on: but its open transaction and its locks have to go too, so close its connection.

## A complete small one

```js
// node tests/holds/charge.mjs
import { appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
const { PATHSTORM_CASE: order, PATHSTORM_CALM: calm, PATHSTORM_EVIDENCE: file } = process.env
const say = (line) => appendFileSync(file, line + '\n')
const { pay } = await import(pathToFileURL(join(process.cwd(), 'src/pay.mjs')).href)
const db = await freshDatabase(), taken = []                 // the project's own helper

function start(name, what, stopAt) {
  let reached, go
  const at = new Promise((r) => { reached = r }), gate = new Promise((r) => { go = r })
  const bank = { charge: async (id, amount) => {             // stand-in for the payment service
    taken.push(id)
    if (stopAt === 'charged') { say(`at ${name} charged`); reached(); await gate }
  } }
  say(`begin ${name} ${what}`)
  const done = pay(db, bank, 'order-1').then((x) => say(`end ${name} ${x}`), (e) => say(`end ${name} error ${e.message}`))
  return { at, go, done }
}

if (calm) await start('a', 'checkout').done
else if (order === 'job-meets-click') {
  const a = start('a', 'checkout', 'charged'); await a.at
  await start('b', 'retry-job').done                         // use the real entry of the retry job here
  a.go(); await a.done
} else if (order === 'dies-after-charge') {
  const a = start('a', 'checkout', 'charged'); await a.at
  say('killed a abandoned'); await start('a2', 'checkout').done
}
const paid = await db.isPaid('order-1'), broken = taken.length > 1
say(`rule ${broken ? 'broken' : 'holds'} charges=${taken.length}`)
say(paid ? 'work finished the order is paid' : 'work stuck paid=false, no job looks for it')
// The job came in between. Here it wants the same as the click; an editor would want its own text back.
if (!calm && order === 'job-meets-click') say(paid ? 'theirs kept the order is still paid' : 'theirs lost the order is open again')
process.exit(broken ? 1 : 0)
```

## What the verdict rests on

- What looks broken or stuck counts only if every repeat says the same and the control run is fine. Runs that differ are UNKNOWN: hold the order more firmly.
- A stuck order on the new code is played on the old code as well. If it was stuck there too, it is shown but not counted against the fix.
- An order with a second writer counts only if the test says what became of its work. `theirs lost` counts like a broken rule, and is played on the old code as well: it says whether the fix made it.
- HELD needs: the breaking order red on the old and green on the new code; no file of the project changed meanwhile; `twice`, every write under `dies` and every path under `second-writer` tried or ruled out; at least half of the other kinds that can happen; no unstable, hanging or always red order; no unexplained line that seems to write the same data.

## What it cannot see

- The evidence is what your test writes. A test that says `at a W` without standing there fools the tool, and you.
- Writes and writers you did not name. The search goes by words and finds only some of them: one line for each file nobody spoke of, and one for each other function of the files you named. Where a function begins it reads from the indentation.
- Orders with two disturbances at once (dies, and then the lock runs out), unless you write one.
- Power cuts, a full disk, replicas that lag, another isolation level than the one of the test database.
