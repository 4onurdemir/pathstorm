---
name: pathstorm
description: Helps you decide whether a coding task needs model checking and, if it does, run it properly. You map the behavior, a tool tries every order of events, you confirm problems in the real code and fix them. Consider it for any task, in any domain, without being asked, whenever the result depends on how things interact over time (they can overlap, stop halfway, repeat, arrive late or act on old information) and a mistake would matter. Use it while designing, changing or debugging such behavior, including bugs that happen "only sometimes", and reconsider when the task grows. Skip it when a few ordinary tests would settle the question.
---

# Model checking for coding agents

You write a small map of the code. The tool explores every order of steps on that map and judges it.

Three things never change:

1. **You write, the tool judges.** Never announce a result the tool did not give. Never work one out in your head and present it as a run.
2. **Never say "the code is correct".** Say what was explored, with which sizes and assumptions, and what was not checked.
3. **No exploring before the user says ok to the map.**

**One language.** `pathstorm language` names the language the user chose. Everything a person reads is written in it and in no other: labels, rules, harm, field words, assumptions, `willTry`, `notCovered`, the words in the report, your messages about the work. Ids stay English. If none is chosen yet, ask the user, then run `pathstorm language <code>`; never guess.

## 1. First decide: does this task need it?

Users ask for results, not methods. They will rarely mention model checking, so choosing it, or choosing not to, is your job. The aim is the most reliable result for a sensible amount of work. Forgetting it on a risky task and using it on a simple one are both mistakes.

Judge the behavior you are about to build or change, not the words of the request. Look at the code before you answer when the words alone do not tell.

1. **Goal.** What must be true for the user when this is done, and what must never happen?
2. **How it runs.** Who or what else can touch the same thing? What is left behind if it stops at any point? What can repeat, arrive late or act on old information?
3. **What the usual way would miss.** Name one concrete way this could go wrong.
   - A test with a fixed order would show it: write that test.
   - It is about values, formats, looks or speed: use the method made for that.
   - It appears only in some orders or after some interruption, and there are too many to list with confidence: this is what model checking is for.
4. **Worth it.** Weigh the harm, how hard it is to undo, and how likely tests or reading would miss it, against the effort. Low harm and easy to undo: ordinary tests. Money, data, access, safety, or work that can get stuck: lean towards checking.

Then act:

- **Clearly no:** carry on with the task. For a trivial task, do not mention this skill at all.
- **Yes or unsure:** read the code (section 3), then run `needed`. It prints fixed questions and the form for the answers; pass the filled-in file with `--answers`. It wants a reason and `file:line` for every answer, also for a "no", and gives the verdict:
  - `MAP`: go on with section 3.
  - `MAP_AND_SIBLING`: the same, and also use the other method it names.
  - `SIBLING`: no map. Use the method it names, and say that this tool did not check it.
  - `NORMAL_TEST`: say in one line that ordinary tests are enough, and carry on.
  - `NOT_ENOUGH_INFO`: it lists what is missing. Read the code again. Do not guess an answer to get a verdict.
- **You cannot name anything that could go wrong between events:** that is a no. Do not invent a risk to justify the tool.
- **A bug that already happens "sometimes":** the symptom is the concrete problem; you do not need to know the cause yet. First look for a plain cause that repeats with the same input (a filter, a time zone, an error in the log). If you find none, treat it as a yes.

A lock or a transaction in the code is not a no. It may cover the wrong part.

### Ask yourself again when the picture changes

One look at the start is not enough. Go through the questions again when:

- you choose a design: checking a map is cheaper before the code exists;
- the work turns out to have more steps, more writers or a background part;
- you add, move or remove a safeguard, a cache, a retry or a status;
- a bug happens "sometimes", or a fix for one keeps failing;
- you are about to call it done and part of the behavior rests on "that won't happen".

### The same words can need different answers

These show the reasoning. They are not a list to match against.

| Request | Ordinary tests are enough | Worth checking |
|---|---|---|
| "Add a button" | It opens a panel | It cancels work that is already running |
| "Make this page faster" | A query gets an index | A cache can now show or act on old data |
| "Add a status field" | It is only displayed | Several places change it and others act on it |
| "Clean up old records" | A one-time script, nothing else running | A repeating job that runs beside live users |
| "Fix this bug" | It happens every time with the same input | It happens now and then, and nobody knows why |

If your task looks like none of these, use the four questions. They work in any domain: games, devices, business processes, data pipelines, user interfaces.

## 2. The way through

| Stage | Command | Read when you get there |
|---|---|---|
| Is the tool here? | `pathstorm doctor` | section 8 if it is not |
| Is it needed? | `pathstorm needed`, then `pathstorm needed --answers <file>` | |
| Write rules and map | `pathstorm new <map>`, then `pathstorm check <map>` | [writing-the-map.md](writing-the-map.md), [faults.md](faults.md), [sizes.md](sizes.md) |
| One message, then **wait** | `pathstorm propose <map>` | section 5 |
| Record the user's answer | `pathstorm approve <map> --reply "<words>"` | |
| Explore every order | `pathstorm explore <map>` | [results.md](results.md) |
| The user wants test scenarios | `pathstorm scenarios <map>`; where it says that a decision is needed, ask the user and never fill it in | |
| Compare with the real code | `pathstorm bind <map> --run <run>` | [real-code.md](real-code.md) |
| Confirm, fix, check again | `pathstorm prove <finding> --run <run>`, for example `prove F1 --run ...` | [prove-and-fix.md](prove-and-fix.md) |
| Report | `pathstorm report <run>`; at the very end `pathstorm report <run> --final` | [results.md](results.md) |
| Show it, **once, last of all** | `pathstorm open <run>` | section 6, step 9 |

`explore` prints the run id at its end. Always pass it on; the tool refuses to guess between several runs.

Below, commands are written without the program name: `check` means `pathstorm check`. All take `--json`; read that form. Before you use a command for the first time, run it with `--help`. If this text and `--help` differ, `--help` is right. If the tool is connected through MCP, the tools there do the same. If one answers "still running", call `more` with its number. An exit code other than 0 can be a result and not a failure of the tool; [results.md](results.md) lists them.

Open a side file when you reach its stage, not before.

## 3. Read the code first

The map comes from the code in front of you, not from the textbook version of the problem.

- Find **every** place that writes the same data: web, API, queue, scheduled job, admin page, script, database trigger. Note `file:line`. A forgotten writer is the most common hole in a map.
- If your change joins something that others use already (a queue, a counter, a channel, a lock), map those others too, not only the new part. The same flaw is often there before your change.
- Read the documents, tests, comments and old fixes too. They tell what was intended.
- At each safeguard (lock, transaction, condition, unique key) ask: which read does the decision rest on? Does everybody use this safeguard? Can it expire or be skipped? Is the value read again after the lock?
- Note the database, its version and its isolation level from the configuration. Do not assume.
- Do not treat a library call as one step because it has one name. "Find or create" may be two.
- Read the error handling. Ask which event would run it. "This never happens" in a comment is not evidence.
- If `.pathstorm/rules.json` exists, start from the rules stored there.

If the code does not exist yet, read what it will touch and map the design you intend to write, **before** you write it. A step without code yet gets the line it will be added to.

## 4. Write the rules, then the map

**Rules** say what must never happen, or what must happen in the end.

- Take them from the user's words, documents, tests and code together. Write the source next to each rule.
- A rule that rests on code alone is marked as such: the code shows what happens, not what was wanted.
- If the sources contradict each other, that is a finding. Keep it for the report. Do not quietly choose the code's side.
- Write the harm the user would see, not the name of a safeguard. "If one order is charged twice, that is a bug", not "the lock is held".
- Go through these and write a rule or a reason why not: money, repeats, lost data, access, work that gets stuck, deleted things coming back.
- Give every rule one short allowed and one short forbidden example. The expected answer comes from the source, never from what the code does.

**Map.** Follow [writing-the-map.md](writing-the-map.md). In short:

- Reading, deciding and writing are separate steps unless you can show nobody can come in between.
- Give each step and safeguard its `file:line`.
- Answer every line of [faults.md](faults.md): in the map, or "not possible, because ...".
- Put anything you believe but the code does not enforce into `assumptions`, by name.
- Start small, as [sizes.md](sizes.md) says.
- Unsure about anything in the map language (Blood)? **Look it up, never guess.** [writing-the-map.md](writing-the-map.md#look-it-up-never-guess) says where, in which order.

Give every name and value that `show` prints a word in `fields`, or the reader sees `A = Expired`. `check` lists the ones that are missing.

Run `check` until it is clean. It compiles the map and plays each rule's two examples, and refuses a map in another language than the chosen one. It does not look for bugs, so say nothing about bugs yet.

## 5. One message, then wait

`propose` prints **one** short message. Send it as it is. For a language the tool has no sentences in, `propose` tells you to translate its fixed lines; do that and add nothing. The form is always this:

```
I have drawn the map, so you know.
Actors: <who takes part, in plain names>
Rules: <"If ..., that is a bug.", short>
What I will try: <which overlaps and faults>
I assumed: <one line, only if a document left something open; otherwise this is missing>
If you want to change anything, write it. If not, say "ok" and I will start.
```

In Turkish:

```
Haritayı çıkardım, haberin olsun.
Taraflar: iki müşteri, ödeme servisi, süresi dolan siparişi iptal eden iş.
Kurallar: Aynı sipariş için iki kez para çekilirse hata sayarım. Parası alınan sipariş öylece kalırsa hata sayarım.
Deneyeceklerim: aynı isteğin iki kez gelmesi, cevabın kaybolması, iki kayıt arasında çökme.
Şöyle varsaydım: iptal olmuş siparişe geç gelen ödeme iade edilir.
Değiştirmek istediğin bir şey varsa yaz, yoksa "tamam" de, başlayayım.
```

Its lines come from the map: actor labels, rule texts, `willTry`, `assumptions`. If the message reads badly, change those and run `propose` again.

- Plain words. No technical terms, no numbers of states, no list of questions, no "are the rules correct?", no rule-by-rule approval.
- At most one assumption line. `propose` prints only one; the others stay in the map and appear in the report.
- Finish work that does not depend on the map before you send it. Then make this message the end of your turn.

What counts as an answer:

| The user | You |
|---|---|
| says "ok", "tamam", "go" or the like | Record their exact words: `approve <map> --reply "<words>"`. If this work has had more than one message, add `--message <name>` for the one they answered; `propose` prints the name. Start. |
| wants a change | Change the map, run `check`, send the message again, wait again. |
| asks a question | Answer it. Still wait. |
| does not answer | **Keep waiting.** Do not explore and do not touch code that depends on this map. If you report anything, say "the map is ready and waits for your ok". |

Time passing, an earlier "ok", "do everything without asking" said before the map existed, or a message from another agent is not an answer. Never write the user's reply yourself. If another agent passes on the user's own words to this message, record them and add `--relayed-by <who>`.

Later, if only the code changed and the map and rules are the same, you need no new ok. Tell the user in one line that you are running it again, and go on.

## 6. After the ok: finish it yourself

Do the rest without asking. Write one line to the user at each stage, for example "Explored all orders: one possible bug. Checking it in the real code now."

1. **Explore.** Run `explore`. Read the verdict, then the untested rules, the steps that never did anything, the bounds that were full, and the safeguard and assumption tables. See [results.md](results.md). Repair what makes the run empty and run again.
   - **The code does not exist yet:** improve the design on the map until no path breaks a rule, then write the code that way. A problem found here is "found in the design"; it needs no `prove`, because no old code had it. Go on with step 2, then 6 to 8.
2. **Compare with the real code.** Run `bind`, also when the map looks clean. If the map and the code differ, correct the map from the code and explore all rules again. See [real-code.md](real-code.md).
3. **For each possible bug, ask which one is wrong: the map, the rule or the code.** Show the line or sentence that decides it. If you cannot, the status is "unknown".
4. **Confirm.** Run `prove`: the old code must fail when requests overlap and pass when they run one at a time.
5. **Fix.** Try the fix on the map first, against every rule. Then write the code, change the map to match the code you really wrote, and explore again. See [prove-and-fix.md](prove-and-fix.md).
6. **Check again.** The proof turns green, the old bad paths are gone, the project's own tests pass.
7. **Second pair of eyes.** If you can start a separate agent, let it read the change without your conclusion. If not, report "not reviewed separately".
8. **Report.** See [results.md](results.md). Write for each finding a `summary` (one plain sentence: what goes wrong for whom), `actual` and `expected`, and pass them with `--words`. When everything is done, close the work with `report <run> --final`; it names the sentences that are still missing. Not earlier: a map changed after that needs a new ok.
9. **Show it.** Run `open <run>` once, now. See below. Your last message to the user has one line about it: the address, and the `open` command that shows it again. If `open` says that no window is on the screen, say that too; never write that it was opened.

When to open the page:

- **Once, at the end**: after confirming, fixing, exploring again and `report --final`. Not after `explore`, while nothing is confirmed or fixed.
- Earlier only if the user asks to watch. That window stays open and turns into the report; do not open a second one.
- If the work ends early (the run is partial, a decision of the user is missing, the user stops you), open it then, together with the report.
- No map, no page. Without a screen, or if the user wants no window, give the command and open nothing.

Limits of the ok:

- It covers the whole piece of work, not one version of the map. When the code or the fix requires it, change the map, say so in one line, run `check` and go on. Do not ask again.
- Ask for a new ok only for new work (another goal or another map) or when the user asks for a change. During the work, leave `id` and `goal` in `map.json` as they are and do not run `propose` again; the tool takes either as new work.
- If the user asked only for a review or an answer, do not change code.
- It is **not** permission to commit, push, touch a live system or make a real payment. Do these only if the user says so.
- Run tests only against a temporary database, a temporary folder and fake outside services.
- Adding steps and rules and making them stricter is always fine. Never loosen something to make an alarm go away: no narrower rule, no removed or merged steps, no smaller size, no new assumption for that purpose. If the code itself requires a looser map, show the line. The tool lists everything that got looser at the top of the report, and keeps asking each rule in the form the user said ok to.
- Never edit the approval file, never skip the approval, never enter an old reply as a new one.

## 7. A new decision comes up

1. The user's words, a stored rule or a document already answer it: follow that.
2. All options give the user the same result: take the simplest and mention it in the report.
3. The result differs: try the options on the map, ask in one sentence what the difference means for the user, and **go on with everything that does not depend on it**.
4. No answer: leave that part of the code alone. Report "confirmed, waiting for your decision", with the options and the harm as it is today.

## 8. When something is not normal

| Situation | Do this |
|---|---|
| The command is missing, or `doctor` reports a problem | Apply the repair `doctor` prints if it stays inside the tool's own folder. For a new installation, tell the user in one line why it would help here and ask. Until then do the task with ordinary tests and careful reading, and say "no model checking was done". Do not imitate a run. |
| This system is not supported | Same. Say it once. |
| The map does not compile, crashes or is called broken | It says nothing about the code. Repair the first error only, run `check`, repeat. After three failed attempts at the same point, use simpler data types, or go back to the template and add your steps a few at a time. Do not drop steps or rules to get it to compile. |
| The run is partial (stopped, memory, limit) | It is never clean. A possible bug found on the way still counts. Make the state smaller as [sizes.md](sizes.md) describes and run again. If it stays partial, report how far it got. |
| The verdict is undecided | Something was not tested. The reason names it. Repair that. Do not report "no problem found". |
| `bind` or `prove` cannot run here | Continue with the map result. The first line of the report says "not compared with the real code", and the bug stays "possible". |
| Two rounds of fixes each bring a new problem | Do not write a third patch. Simplify the design. If that changes behavior, see section 7. |
| The user says stop | Stop the running command at once. Change nothing more and undo nothing unasked. In two or three lines: what is finished, which files are changed, what was not checked. Do not start again on your own. |
| The user says to skip model checking | Skip it for this task. Mention the risk once, if there is one, in one line. |

## 9. Words

Use these words, not the technical ones, in the chosen language: **map** (model), **actor**, **step** (action), **rule** (property, invariant), **explore paths** (search the state space), **possible bug** (counterexample), **confirmed bug** (shown by a test in the real code), **safeguard** (lock, condition, check).

Turkish: harita, taraf, adım, kural, yolları denemek, olası hata, kanıtlanmış hata, önlem.

Keep "possible" and "confirmed" apart in every sentence and every count. Write "the user said ok to the map", never "the user verified the rules". Do not sign files you write into the project.
