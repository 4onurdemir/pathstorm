# Tying a map to real code

A clean map says nothing about the code until the two have been compared. There are four comparisons:

| | What runs | What it finds |
|---|---|---|
| Replay | every step in every state the map reaches one request at a time, refused steps too | missing guards, steps drawn wrongly, forgotten commits |
| Write log | the same run, read from the database's own log | writes, tables and extra commits the map does not have |
| Stepped replay | requests held after each map step, so that they overlap in every way the map knows; waits and deaths too | wrong or missing locks, half-done work, wrong interleavings |
| Race | two processes, one held at a chosen statement | bugs that need overlap |

## 1. Write the driver

Copy the loop for your language from `src/bind/drivers/` (`pathstorm.php`, `pathstorm_driver.py`, `pathstorm.ts`) next to a file of your own:

```php
require __DIR__ . '/pathstorm.php';
require __DIR__ . '/../app/shop.php';
pathstorm_drive([
  'reset'   => function () { /* empty the tables, insert the map's start state */ },
  'observe' => fn () => ['stock' => (int) db()->query('SELECT stock FROM items')->fetchColumn()],
  'sql'     => fn (string $q) => db()->query($q)->fetchAll(),
  'steps'   => ['buy' => fn () => buy(1)],
]);
```

- A step calls the real code and returns what it answered: `true` for done, `false` for refused. Turn the code's own refusal (a 409, a known exception) into `false`; let every other exception through.
- `observe` reads the stored result, with the names and values the map's `show` uses. Read committed data: open a new connection, or end the open transaction first.
- **Never work out the expected answer in the driver.** The tool does not send it. No `if stock > 0` here.
- Take the connection from `PATHSTORM_DB_HOST`, `_PORT`, `_USER`, `_PASSWORD`, `_NAME`, over TCP. The tool listens there to know which statements belong to which process. `sql` must use the same connection code as the steps.

## 2. Say how requests relate to steps

A map usually cuts one request into several steps. The replay drives whole requests:

```ts
calls: { buy: { steps: ['read', 'write'], when: { request: 'Idle' } } },
skip: ['process_dies'],          // cannot be driven
notObserved: ['request'],        // where a request stands; not stored anywhere
writes: { write: ['update items', 'insert orders'] },
```

`when` is for "this request is not at that point". Do not use it to avoid a refusal the code should make. All three lists shorten what is checked, and the result names them.

The exported map is one JSON object per line; `src/bind/transitions.ts` describes it.

## 3. Stepped replay

Half-finished requests are where overlap bugs live, and only this run visits them. Say where each map step ends in the code:

```ts
requests: {
  letter_a: {                                   // the driver's step that runs the whole request
    parts: [
      { step: 'a_begin', until: { marker: 'printer.start' } },
      { step: 'a_write', until: { before: "set status = 'sent'" } },
      { step: 'a_finish' },                     // the last part runs to the answer
    ],
    dies: 'a_dies',                             // the process is killed where it is held
    when: { A: { anyOf: ['None', 'Queued'] } },
  },
},
byHand: ['a_ages'],          // the driver does it: time passes, a person edits a row
nothingToDo: ['a_again'],    // exists in the map only
```

A step belongs to one request and stands in it once. If two requests do the same thing, or one request does it for row 1 and then for row 2, draw a step for each (`send_1`, `send_2`). Settings that break this are refused before anything runs.

After every step a separate process observes the stored state. The run walks first the `bugPaths` (the engine's shortest path per rule), then every pair of neighbouring steps from different requests, then as much as `maxMs` allows.

- The map refuses, the code waits: this counts only when the database names a lock held by another request of this run. Any other standstill is listed as not driven.
- The map refuses, and no such request stands there: nothing was tried, so it is **not** counted as checked.
- `checked` is what really ran. `notDriven` lists every other transition with its reason. A small share is normal: most refused lines of a map are of the kind above.
- `code-waits`: the map lacks a lock. `code-does-it`: the map claims a protection that the code does not have. `code-not-there`: the request ended earlier than the map says.
- A part with `until` that ends early counts as refused only if the map refuses it and the state did not change.
- In a request with several parts the driver's yes or no is not compared, only the state is. The walk with one request at a time (`calls`) does compare it.
- Draw a refusal at the step where the code gives it. Code that first reads and then says no has two steps: a read that is accepted, then the refusal. A map that refuses at the read shows up as `code-does-it` with nothing under `differs`.
- The comparison needs a map with **one** start state. If the map has several, give the others as steps from it, or compare a copy of the map with one.

Put markers in the driver's own stand-ins (disk, mail) where you can, then the code stays as it is. Each border between two map steps should be a commit or an effect outside the database; `observe` cannot see work that is not committed.

### A quick look

`bind <map> --run <run> --quick [--steps a,b]` walks the ways of the findings, and of each step in `--steps` one place where the map allows it, one where it refuses it, and its pairs with the steps of other requests. It needs `stepped` and stops after 20 seconds. If the map with the fix refuses a step of an old bad way, the code is asked at the same place.

It is no comparison. The state is `QUICK_LOOK_ONLY`, the exit code is never 0 (1: a difference, 4: everything else), the outcome goes to `quick.json` and never to `binding.json`, and the report still says that the map was not compared. The output lists what was not tried.

The driver is asked for its calls and one `observe` before the first long walk, so a missing call is named at once.

## 4. Race and proof

Name the point: `{ before: 'update items' }`, `{ after: 'select stock' }` (regular expressions on the statement), or `{ marker: 'checked' }` with `pathstorm_point('checked')` in the code for a gap that is not a statement. The rule is data, for example `stock >= 0`, checked on `observe` and on `accepted.a` and `accepted.b`.

A proof is three runs, each repeated: overlapping on the old code must be red, one at a time on the old code must be green, overlapping on the fixed code must be green. Then the fixed code is held before each of its statements in turn, which finds fixes that only move the gap. `invalid` means the rule could not be judged (does not compile, times out, point not reached, deadlock). It is never evidence. Both versions run as copies in a temp folder.

`raceFitsMap` asks whether the map can produce what the race really did. If not, correct the map and ask every rule again.

## 5. Scenarios as tests

The test that stays in the project is written by the agent, in the project's own way. The tool gives what an agent alone gets wrong, and judges the result.

1. `pathstorm tests <map> --scenario S1` prints a recipe: start, steps with file and line, which request to hold after which step, the rule, the same steps without overlap. With `stepped` in `bind.json` the holding points are exact; without it they come from the actors of the map.
2. Write the test. It appends the lines of the recipe to the file in `PATHSTORM_EVIDENCE` (or prints them), and with `PATHSTORM_ORDER=alone` runs the steps without overlap. `examples/file-upload/story/keptTest.ts` is one such test.
3. `pathstorm testcheck <map> --scenario S1 --command "<command for this one test>" --old <folder|commit> --fixed <folder|commit>`. A folder is used as it is; a commit is unpacked into a temporary folder, and `--carry` puts the test and what is not in git (`vendor`, `node_modules`) over it.

| Result | Means |
|---|---|
| red for the right reason | in every repeat the rule of the recipe broke and the overlap was seen, and one after another the rule holds |
| red for another reason | another rule, another assertion, or it breaks without overlap too |
| could not be set up | the test never said `started`, stopped before the rule was judged, or had no end |
| unstable | repeats differ |
| green | the rule holds, and the requests did meet or a lock kept them apart |
| not certain | a line is missing or contradicts the exit code |

The exit code is 0 only for red for the right reason, and with `--fixed` only if the repaired code is green. The lines are the test's own word: a test that prints them without doing it is not noticed, so read the test.

**With a driver** no test is needed to try a scenario: `pathstorm tests <map> --run` leads the real code through it with the `stepped` settings and answers passed, failed, not certain or could not be set up. The verdict comes from the map: the state that `observe` returns is looked up in the map as it is, with the planned repair, and with each protection off. A state none of them has is "not certain". A step in `skip`, a second copy of a running request, and a refusal where no request stands cannot be set up. A scenario for an assumption can fail on correct code; the result says so.

## 6. Reading the result

- `difference`: the path, the step, what the map allows and what the code did. Decide which one is wrong; do not delete the path from the map to get a match.
- `needsHistory`: the shortest path does not show it. The code keeps something that the map does not hold.
- `checked` of `total`: always show both. The rest was only explored in the map.

## The database

Use a throwaway server (`startTempMysql`). `reset` empties tables, so the tool refuses a database whose data folder is not in a temp place, unless you allow exactly that `host:port/name`. The write log changes a server setting and runs on a temporary server only.

## What this cannot show

- A match covers the states and values of the map. It is not proof that the code is right.
- A wrong `observe`, or a `when` or `skip` that is too wide, can hide a difference.
- A race covers two requests and one held point. Stepped replay covers all requests of the map, but only holds them at the borders the map draws. A gap the map does not know is not tried there; the proof's statement-by-statement run looks for it with two requests.
- A death is a killed process. A power cut, a crash of the database and lost messages are not driven.
- `BOUND_RACE` means: no contradiction, every drivable step and pair walked. It does not mean that every order was run.
- A statement point sees only the database. Files, caches and queues need a marker, and their locks show up as "waited outside the database".
- One process per request, no web server: sessions, middleware and connection pools are only there if your driver goes through them.
- The write log sees the database it was given: no files, mail, other services or other databases.
- Reads are not compared, and neither is a write that belongs to the right table but the wrong row, unless `observe` returns it.
- MySQL 8.4 was tested. **PostgreSQL is not supported yet** and was never tried. MariaDB is refused. SQLite cannot show these races.

## Functions of `src/bind/index.ts`

| Function | Gives |
|---|---|
| `replay(options)` | whole requests, one at a time; `writes` adds the write log |
| `steppedReplay(options)` | overlapping requests, held at every map step |
| `race(bench, driver, spec)`, `oneAtATime`, `everyStatement` | one race, the same requests in order, the first request held before each statement |
| `raceFitsMap(map, stepsOfA, stepsOfB, result, notObserved)` | can the map produce this race result |
| `prove(options)` | the three proof runs on copies of the old and fixed code |
| `quickLook(options, steps)` | the ways of the findings and the named steps only; never counts as a comparison |
| `driverProblems(input)` | calls and names the driver lacks for the stepped replay |
| `bindingOf({ replay, stepped, races })` | the `binding` field of the contract |
| `Bench.open(db, allowDatabase)` | a checked database for `race`; close it afterwards |
| `startTempMysql()`, `findMysqld()` | a throwaway server; call `stop()` |
| `parseTransitions(text)`, `wholeCalls` | reads the engine's export |

Each run answers with `outcome` and, for `invalid`, a `reason`; `race`, `prove`, `replay` and `steppedReplay` do not throw. `invalid` is never evidence for or against the code.

`bindingOf` grants `BOUND_RACE` only without any contradiction or unmapped write, and only if stepped replay earned it, or if replay matched and every given race overlapped, was judged and fits the map.
