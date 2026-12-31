# Writing a map

A map is a small program that says what each actor can do. The tool plays every order of the steps and judges. You write two files; copy both from `engine/template/`, which is a complete working map, and change it piece by piece.

- `map.blood`: what happens. The language is Blood. You need only what is on this page.
- `map.json`: words for people, plus where each step stands in the code.

```
node src/engine/cli.ts new DIR                     copy the template
node src/engine/cli.ts check DIR                   compile, compare ids, play the examples; explores nothing
node src/engine/cli.ts explore DIR --unapproved    explore a draft, writes no run
```
Run `check` after every change. The first run installs the engine. Never use `blood test`: it stops after 30 seconds.

## Before you write

1. Read the code. List **every** path that writes the same data: page, API, queue job, cleanup job, admin screen, script.
2. Write the rules as results a user would notice: "one order is charged twice". Not "the lock is held". A rule that repeats a safeguard finds nothing new.
3. Take the smallest numbers that still allow the trouble: two requests, one background job, one crash. Ask a new question before you enlarge a map.

## The seven parts of map.blood

Keep the names `State`, `World`, `switches`, `start`, `steps`, `rules`, `done`, `show`; the tool calls them.

**1. State.** What is stored, plus where each actor stands in its code. Use `u8`, `bool` and enums. Always `@derive(Eq, Hash, Copy)`; add `Show` to enums. Never write `Eq` yourself. Nested structs are fine.

**2. Switches.** One field and one line per switch, with the ids of `map.json`:

| Line | Meaning |
|---|---|
| `k.safeguard("lock")` | A protection the code has today. True, until the tool switches it off. |
| `k.planned("lock")` | A fix that is not in the code yet. False "before", true "after". In `map.json`: `"planned": true`. |
| `k.assumption("no_reset")` | Something you believe and the code does not enforce. True, until the tool drops it. |
| `k.bound("repeats")` | A limit of the map, as `u8`. Its value stands in `map.json`. |

Any of these lists may be empty (`[]` in `map.json`). With no switch at all, write `pub struct World { }` and `pub fn switches(mut _k: kit.Knobs) -> World { World { } }`.

One switch changes one thing. An assumption hidden inside a step makes a clean result worthless; give it a name.

**Bound or not?** A bound cuts something that goes on in real life: users could ask a third time, the map stops at two. A size that belongs to the story is no bound: two tickets, one voucher, three requests that are each sent once. Write it as a plain number or `const`. For "happens at most once" ask: would it go on in real life? Time always passes again and a process can always die again, so these are bounds and answer `.Full`, even if the task itself names the limit.

**The task or the code leaves something out**, for example crashes. If it can happen in real life and matters to a rule, put it in as a `fault` step behind an assumption (`no_crash`); the table then shows what hangs on it. Otherwise leave it out. Either way write it in `notCovered`.

**Which safeguards?** One switch per protection that could be taken away alone in the code. A condition that protects two things in one statement (`WHERE status = 'open' AND owner = ?`) is two safeguards. Do not split further than the code can be changed.

**The code has no lock to switch off.** Look at the statement that keeps the rule true, such as `WHERE free > 0`, and make that the safeguard; switched off, the step ignores it.

**No order at all can break the rule**, whatever is switched off. Do not invent a switch. Write `"cannotBreak": "<why>"` and `"forbidden": []` for this rule.
The tool believes it only after it explored every looser variant and found nothing; otherwise it shows you the way that breaks the rule.
Such a rule is listed apart as "says nothing" and never counts as passed. At least one other rule must be able to fail.

**A protection that exists and changes nothing**: keep it. If the table says "is the switch used?", no step behaves differently: either the step does not read the switch, or other steps already prevent what it protects against. In the second case say so in its `label`.

**3. Start.** A list of start states. Think of an old, half-finished state as well as the empty one.

**4. Steps.** `fn name(mut s: State, w: World) -> kit.Did`. The step gets its own copy of the state, changes it and answers:

- `.Yes`: it happened. - `.No`: not possible in this state. - `.Full("repeats")`: possible in real life, but this bound of the map is used up.

After `.No` and `.Full` your changes are thrown away. If a parameter is not used, name it `_w`.

Where does one step end? Reading, deciding and writing are **separate** steps if anybody can come in between. They are one step only if all of this holds: everybody who touches the data takes the same lock; the lock cannot be lost half way; a crash leaves nothing half written; nothing external is called in between. "It is in a transaction" is not enough by itself. Also give a step of its own to: a crash between two lasting writes, the same request again, an answer that comes late, a cancel in the middle of the work.

A lock that another request waits for: answer `.No` while it is held.

**5. Rules.** `kit.rule("id", broken)`, true when the state is wrong. `kit.rule_when("id", when, broken)` if the rule speaks about a situation; the tool checks that the situation occurred. Give `rule_when` exactly to the rules that have a `when` text in `map.json`. A rule sees only the state. If it needs history ("the user was told it is finished"), add a field that remembers it, and call `v.hide("name")` for it in `show`.

**6. Done.** True when nobody waits for anything. States that are not done and have no way on are reported as stuck. If `done` is always true, the check says nothing and the result is undecided.

Waiting only because a bound is used up is **not** done. Example: the message gets lost, the user would ask again, but `asks` is full. The user still waits, so `done` is false; the step answers `.Full("asks")`, and the tool reports "can only go on by using a bound that is full" instead of a wrong "stuck". Raise the bound, or add the step that really rescues the work. If the request got its answer, or the user gave up, it is done, also when more requests would be possible. With a fixed story ("each is sent once") nothing more can come: a request that waits then is really stuck, and that is a finding.

Example from a mail queue: a worker died with the job, and another worker may take it after a minute. The map lets a minute pass once, and that minute is used up. In real life the next minute comes, so this is neither done nor stuck: `minute` answers `.Full("minutes")`. With `.No` the tool would report stuck work that does not exist.

**7. Show.** The state in plain words: `v.num`, `v.flag`, `v.name` (an enum with `Show`), and `v.text` for anything you compute: `v.text("taken by", if s.by == 0 { "nobody" } else { "worker" })`. `v.hide("name")` marks a value the real code cannot show: a counter that exists only for a rule, or what a request holds in its own variables ("has read balance 5"). Hide does not replace the value; write both lines, `v.num("A saw", ..)` and `v.hide("A saw")`. Show every field that decides whether a step is possible, otherwise the map cannot be replayed on real code.

**A file and a power cut.** `kit.Kept<File>` holds what programs read now (`seen`) and what is on the disk (`safe`): `kit.kept(File.Old)`, `f.write(.New)`, `f.save()` for an fsync, `f.unsaved()`. When the power fails, `f.lose()` brings the old content back and `f.tear(.Empty)` leaves the file without its content. A killed process loses neither. Ready pieces for the usual interruptions: `skills/pathstorm/faults.md`.

## map.json

Every id must appear in both files. Ids: letters, digits, `_`, `-`.

- `actors`: `kind` is `person`, `service` (a request, an API), `job` (worker, scheduled task), `store` (database, disk) or `external` (somebody else's system).
- `refs`: `file` starts from the project folder, `line` counts from 1.
- `steps`: `label` for people, `actor`, `kind` (`normal` or `fault`), `refs` with file and line. `offReason` only for a step that rightly never changes anything; say why.
  - `"repairs": true` on every step of a rescue, an undo or a cleanup; `false` if it only sounds like one.
  - `"cuts": ["restore", "switch_back"]` on a fault: the steps it cuts short or keeps from happening.
  - `check` warns about a repair that no fault cuts. If nothing can interrupt it, write `"cannotBeCut": "<why>"`. The warning is advice and changes no result.
- `rules`: `text`; `harm`, the damage to a person when the rule breaks ("The customer pays twice."), not the rule again; `source` (whose words: `user`, `doc`, `test`, `code`), and two short examples, lists of step ids from the start state:
  - `allowed` must be playable in the map as it is, before and after the fix, and the rule stays silent. If the fix changes the order of steps, add `allowedAfter`, see below.
  - `forbidden` must end in the wrong state, so that the rule speaks. Usually the safeguards prevent it. The tool therefore also plays it with all safeguards off, all assumptions off, and each planned fix alone.
  - Both are played in the variant "before", from each start state in turn; one start state that works is enough. `check` plays them in the map as it is, then with **all** safeguards off together, all assumptions off, both, and each planned fix alone.
  - A safeguard that is off may change which steps exist. Without a lock, `read` and `write` are two steps; with it they are one or the other has to wait. Write the forbidden example for the variant in which it can happen.
- `fields`: words for what `show` prints. `map.blood` keeps short names and values, and here they get their meaning. Numbers, yes and no need no words. `check` lists what is missing.

  ```json
  "fields": { "A": { "label": "Letter A", "values": { "Queued": "waiting to be sent", "Sent": "sent" } }, "stamps left": { "label": "Stamps left" } }
  ```
- `language`: the one the user chose (`pathstorm language`). All texts of the file are in it; ids are not.
- `bounds`: `value`, and in `why` the event this number makes possible.

## Blood in one minute

```blood
@derive(Eq, Hash, Copy, Show)
pub enum Req { Idle, Waiting, Paid }

fn pay(mut s: State, w: World) -> kit.Did {
    if s.a != Req.Idle { return .No }        // compare with the full name, Req.Idle
    let before = s.paid                      // `let` can be changed later; there is no `let mut`
    s.paid += 1
    s.a = .Paid                              // assign with the short name
    .Yes                                     // the last line is the answer, without `return`
}
fn helper(mut s: State, n: u8) { s.paid += n }     // call it with `mut`: helper(mut s, 1)
fn a_pay(mut s: State, w: World) -> kit.Did { door_pay(mut s.a, mut s.paid, w) }   // fields one by one
```

- One statement per line, without `;`. Two statements on one line need `;` between them, also after a closing brace: `if s.n > 1 { return .No }; s.n += 1`.
- `if c { 1 } else { 2 }` is a value. `&&`, `||`, `!` as usual. Comments: `//` only.
- Struct: `Job { status: .Open, tries: 0 }`; copy with a change: `Job { tries: 1, ..old }`.
- Numbers do not mix: `s.paid.to_u64()`. Untyped number: `let n: u8 = 0`.
- `match s.a { .Idle => 0, .Waiting | .Paid => 1 }` must name every case.
- A function in a list (`{ s => s.paid > 1 }`) cannot use variables from outside.
- No `+` on text; write `"job ${n}"`.

## Reading the answer

| Verdict | What to do |
|---|---|
| `POSSIBLE_BUG` | Follow the way step by step in the real code. First suspect the map: a forgotten safeguard, or a limit of the map itself. |
| `NO_BUG_PATH` | Holds for this map, these numbers and these assumptions. Read the tables for assumptions and bounds before you say so. |
| `PARTIAL` | The run was cut. It proves nothing. Make the map smaller. |
| `UNDECIDED` | A check was empty; the reason names it. |
| `BROKEN_MAP` | Does not compile, crashed, or the two files differ. Not a finding. |

- *never changed the state*: the step's condition is wrong, or the step is really impossible; then write `offReason`.
- *no impl of `std.Eq` for `kit.Did`*: ask a step's answer with `is`, not with `==`: `if helper(mut s) is .No { return .No }`.
- *cuts silently*: some step answers `.No` where a bound is full. Answer `.Full("id")`.
- *the condition never occurred*: the map cannot reach the situation the rule is about.
- *forbidden example never raises its alarm*: the rule cannot fail as written, or the example takes a way that no variant allows.
- *can only go on by using a bound that is full*: raise the bound, or `done` is too strict.
- *compiled with engine A and does not compile with engine B*: the language changed, not your code. The message names the option that explores the map with the old engine.
- *nothing changes at all, is the switch used?*: no step reads that switch.
- *no further rule breaks* without a safeguard: a rule is missing, the map does not see the danger, or another safeguard covers it. Find out which. It is not a reason to delete the safeguard.

**A fix that changes the order of steps.** A step that exists only today gets `"only": "before"`, a step that comes with the fix `"only": "after"`; in `map.blood` they ask the planned switch (`if w.log_first { return .No }`). If normal use then runs in another order, write that order as `allowedAfter` next to `allowed`:

```json
"allowed": ["write_file", "write_log"], "allowedAfter": ["write_log", "write_file"]
```

It must be the same use: only steps marked `only` may be missing or new. The tool checks that such a step really is impossible in the other variant.

For a fix: add it as `k.planned`, explore, and read "the fix now allows". All rules are asked again, because the first idea often breaks another one (`examples/double-charge`).

## Mistakes that cost us time

1. **Too few places.** A map with two job slots reused a slot that was still busy and reported a bug that does not exist. If something can run out, answer `.Full`. If it cannot, write `assert condition`; the map then crashes loudly instead of lying.
2. **Numbers below zero.** `u8` cannot go below 0; the map crashes. Use `i8` for a counter that a bug may push down, or test first.
3. **The rule asked the wrong thing.** "Ready, but the file is gone" stayed silent because the job also changed the status. The harm was that something the user saw as finished disappeared. Remember what the user was told.
4. **A rule that could never fail.** It looked fine and was always true. The forbidden example shows this at once, so write that first.
5. **Changing a field and then reading it.** The step changes the state directly. Keep the old value in a `let` first.
6. **An example that only works before the fix.** With a shared job, the second door no longer has a job of its own. Choose an allowed example that is normal use either way.
