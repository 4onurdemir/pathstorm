# Playing an order on the real code

The test is one program. `pathstorm holds` starts it once per order and repeat, in the folder of the old or the new code, and gives it:

| Variable | Meaning |
|---|---|
| `PATHSTORM_KIND` | what to play: `second-writer`, `dies`, or the kind of an order of your own |
| `PATHSTORM_AT` | the write right after which it happens, an id from `writes` |
| `PATHSTORM_WRITER` | for `second-writer`: who comes, an id from `writers` |
| `PATHSTORM_CASE` | id of the order: `clerk@charged` if the tool made it, else the one you gave it |
| `PATHSTORM_CALM` | `1`: the same work **without** the disturbance (nobody is held or killed, nothing comes twice). Runs only when an order turned red, to show that the order is the reason. Otherwise empty |
| `PATHSTORM_EVIDENCE` | a file; append one line per event, from every process |
| `PATHSTORM_TMP` | an empty folder of this run, for files and small databases |
| `PATHSTORM_OLD` | only for `leftover`: the folder of the old code |

It starts from fresh data every time, looks at the stored result at the end, and ends red (exit code not 0) only when the rule is broken. Load the code under test by a path from the current folder, not from the folder of the test file and not by a fixed path; else both sides run the same code.

**Write the test once, for every moment.** It knows the whole work as a list: which processes run one after the other, and which writes each of them makes. Then `KIND`, `AT` and `WRITER` are enough to play any of the encounters, also those you did not think of. Do not write a branch for each order.

## Right after a write

`AT` means: **this write is there for good, and the next one has not begun.** Look which of the two comes next:

- **The same process goes on.** Hold it right behind the write, let the other one come, then let it go. Inside a transaction the write is not there for good yet: hold it all the same. The other one reads the old state or waits; write down what you see.
- **Another process does the next write**: a worker takes the money, and a command that runs every minute, or an answer that arrives hours later, writes the document. Let the first process end, write `at <name> <write id>`, let the other one come and finish, and only then start the next process. Nothing is locked in this time and it is the longest of all. People edit, cancel and delete in it. Tests forget it most, because nothing has to be held.


## Evidence

The tool reads from the **order of the lines** whether the disturbance took place. So write each line where the thing happens, right when it happens: `at` from inside the held request, `end` right behind the real call, `killed` after you saw the process gone. Append, never rewrite, and flush at once.

| Line | When |
|---|---|
| `begin <name> <what>` | a start of the real code; each start has its own name (`a`, `b`, `a2`). `<what>`: for `second-writer` the id from `writers`, for `twice` the same job both times |
| `at <name> <write id>` | this write is there for good and the next one has not begun: the process stands still, or it has ended (then the line comes behind its `end`); the id from `writes` |
| `waited <name>` | you **saw** it wait (lock table, "locked" answer, still no result after a time in which it is otherwise done). Waiting is an answer: this one cannot come in between here, and the encounter counts as tried |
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

- `second-writer`: `at a W`, then `begin b <writer>` and `end b`, `at b ...` or `waited b`, then `end a`; both end. Or between two processes: `end a`, `at a W`, `begin b <writer>`, `end b`, then a `begin` and `end` of the next process. At last one `theirs` line, or `mayLose` in the settings.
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
3. **MySQL, held by the tool.** Put `"mysql": {"schema": "tables.sql"}` into the settings and `"hold": {"after": "^insert into charges"}` into the write (or into an order of your own). The tool starts a throwaway server, empties it before each run, holds process `a` at that statement and writes `at a` and `waited b` itself. The test starts `a` as a process of its own with `PATHSTORM_DB_PORT_A`, waits until the evidence file has the `at a` line, then starts `b` with `PATHSTORM_DB_PORT_B`, or kills `a`. For looking: `PATHSTORM_DB_PORT`. Also given: `PATHSTORM_DB_HOST`, `_USER`, `_PASSWORD`, `_NAME`. It works for any language. Give no `hold` to the last write of a process that another one follows: end that process instead, and write `at a <write id>` yourself. `PATHSTORM_MYSQLD` names the `mysqld` program if it is not found.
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
const { PATHSTORM_KIND: kind, PATHSTORM_AT: at, PATHSTORM_WRITER: writer, PATHSTORM_CALM: calm, PATHSTORM_EVIDENCE: file } = process.env
const say = (line) => appendFileSync(file, line + '\n')
const { pay, writeLetters, editLetter } = await import(pathToFileURL(join(process.cwd(), 'src/pay.mjs')).href)
const db = await freshDatabase(), taken = []                 // the project's own helper

// The whole work, process by process, with the writes of each. Hours may lie between the two.
const work = [{ who: 'worker', writes: ['charged', 'closed'] }, { who: 'letters', writes: ['letter'] }]
function start(name, who, stopAt) {
  let reached, go
  const standing = new Promise((r) => { reached = r }), gate = new Promise((r) => { go = r })
  const stand = async (write) => { if (stopAt === write) { say(`at ${name} ${write}`); reached(); await gate } }
  const bank = { charge: async (id) => { taken.push(id); await stand('charged') } }       // stand-in for the payment service
  const store = { ...db, close: async (id) => { await db.close(id); await stand('closed') }, letter: async (...x) => { await db.letter(...x); await stand('letter') } }
  const entry = { worker: () => pay(store, bank, 'order-1'), letters: () => writeLetters(store), clerk: () => editLetter(db, 'order-1', 'by hand') }[who]
  say(`begin ${name} ${who}`)
  const done = entry().then((x) => say(`end ${name} ${x}`), (e) => say(`end ${name} error ${e.message}`))
  return { standing, go, done }
}

if (kind === 'twice' && !calm) await start('b', 'worker').done
for (const [i, { who, writes }] of work.entries()) {
  const name = `w${i + 1}`
  if (calm || kind === 'twice' || !writes.includes(at)) { await start(name, who).done; continue }
  if (kind === 'second-writer' && at === writes.at(-1) && i + 1 < work.length) {
    await start(name, who).done                              // this process is over, and the next one has not begun
    say(`at ${name} ${at}`); await start('b', writer).done
    continue
  }
  const a = start(name, who, at); await a.standing
  if (kind === 'dies') { say(`killed ${name} abandoned`); await start(`${name}-again`, who).done }
  else { await start('b', writer).done; a.go(); await a.done }
}
const order = await db.read('order-1'), broken = taken.length > 1
say(`rule ${broken ? 'broken' : 'holds'} charges=${taken.length}`)
say(order.letter ? 'work finished the letter is written' : 'work stuck no letter, and no job looks for it')
if (kind === 'second-writer' && !calm) say(writer === 'clerk' ? `theirs ${order.letter === 'by hand' ? 'kept' : 'lost'} the letter says "${order.letter}"` : 'theirs kept the order is closed')
process.exit(broken ? 1 : 0)
```

## What the verdict rests on

- What the tool made itself is played once. Whatever does not simply hold is played again, as often as `repeats` says.
- What looks broken or stuck counts only if every repeat says the same and the control run is fine. Runs that differ are UNKNOWN: hold the order more firmly.
- A stuck order on the new code is played on the old code as well. If it was stuck there too, it is shown but not counted against the fix.
- An order with a second writer counts only if the test says what became of its work. `theirs lost` counts like a broken rule, and is played on the old code as well: it says whether the fix made it.
- HELD needs: the breaking order red on the old and green on the new code; no file of the project changed meanwhile; every writer and a death right after every write tried or ruled out, each with a reason of its own; `twice` tried or ruled out; at least half of the other kinds that can happen; no unstable, hanging or always red order; no unexplained line that seems to write the same data.

## What it cannot see

- The evidence is what your test writes. A test that says `at a W` without standing there fools the tool, and you.
- Writes and writers you did not name. They are missing in the table, and it looks complete without them. The search goes by words and finds only some of them: one line for each file nobody spoke of, and one for each other function of the files you named. Where a function begins it reads from the indentation.
- Orders with two disturbances at once (dies, and then the lock runs out), unless you write one.
- Power cuts, a full disk, replicas that lag, another isolation level than the one of the test database.
