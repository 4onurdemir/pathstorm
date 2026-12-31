---
name: pathstorm
description: Finds the order of events that breaks code or a design. You write a small map, a tool tries every order. Open this skill BEFORE you write code, fix or answer, without being asked, when two users, requests, jobs or devices can touch the same record, or when something can stop halfway, repeat, arrive late or act on old information, and a mistake would cost money, data, access or trust. This holds for adding a feature, planning a design, listing scenarios, reviewing code and bugs that happen only sometimes. Seeing the problem by reading, or knowing the usual fix (a lock, a transaction, a unique key), is not a reason to skip; such a fix may cover only some of the orders. Opening is cheap, its first section decides whether a map is worth it. Do not open it for wording, formats, layout, results that are wrong every time, plain queries and exports, speed, renames, documentation or tests of one function.
---

# Model checking for coding agents

You write a small map of the code. The tool explores every order of steps on that map and judges it.

Three things never change:

1. **You write, the tool judges.** Never announce a result the tool did not give. Never work one out in your head and present it as a run.
2. **Never say "the code is correct".** Say what was explored, with which sizes and assumptions, and what was not checked.
3. **No exploring before the user says ok to the map.**

**One language.** `pathstorm language` names the language the user chose. Everything a person reads is written in it and in no other: labels, rules, harm, field words, assumptions, `willTry`, `notCovered`, the words in the report, your messages about the work. Ids stay English. If none is chosen yet, ask the user, then run `pathstorm language <code>`; never guess.

## 1. First decide: does this task need it?

Users ask for results, not methods: choosing this tool, or not, is your job. If the user asks for scenarios or "what breaks if", go straight to section 2.

Judge the behavior you are about to build or change, not the words of the request: "add a button" may open a panel or cancel running work. Look at the code when the words do not tell.

1. **Goal.** What must be true for the user when this is done, and what must never happen?
2. **How it runs.** Who else can touch the same thing? What is left behind if it stops at any point? What can repeat, arrive late or act on old information?
3. **What the usual way would miss.** Name one concrete way this could go wrong. A test with a fixed order would show it: write that test. It is about values, formats, looks or speed: use the method made for that. It appears only in some orders or after an interruption, too many to list with confidence: this is what model checking is for.
4. **Worth it.** Low harm and easy to undo: ordinary tests. Money, data, access, safety, or work that can get stuck: lean towards checking.

- **Clearly no:** carry on with the task. Do not mention this skill on a trivial task.
- **Yes or unsure:** read the code or the design (section 3), then run `needed`. It prints fixed questions; pass the answers with `--answers`. Each needs a reason and `file:line`, also a "no". The verdict:
  - `MAP`: go on with section 2.
  - `MAP_AND_SIBLING`: the same, and also use the other method it names.
  - `SIBLING`: no map. Use the method it names, and say that this tool did not check it.
  - `NORMAL_TEST`: say in one line that ordinary tests are enough, and carry on.
  - `NOT_ENOUGH_INFO`: it lists what is missing. Read again. Do not guess an answer to get a verdict.
- **You can name nothing that could go wrong between events:** that is a no. Do not invent a risk.
- **A bug that already happens "sometimes":** the symptom is enough. First look for a plain cause that repeats with the same input (a filter, a time zone, an error in the log). If you find none, treat it as a yes.

A lock or a transaction in the code is not a no, and neither is a fix you already have in mind. It may cover the wrong part: name the orders it does not cover before you decide.

Ask again when the picture changes: you choose a design, more steps or writers or a background part turn up, you touch a safeguard, a cache, a retry or a status, a fix keeps failing, or part of "done" rests on "that won't happen".

## 2. Three ways in

One sentence from the user is enough. Never hand over a form: find out what you can, write what stays open as an assumption, and let `questions` ask later.

| The user says, for example | Way |
|---|---|
| "I am going to build this; what will go wrong?", or you are about to design such behavior | **A. No code yet** |
| "This is the job, give me the scenarios." "What breaks if X, Y and Z happen at once?" | **B. Scenarios** |
| "Check this running system." "It fails now and then." | **C. Running system** |

If two fit, B decides what you deliver, A or C where the map comes from. A request is never the ok to the map.

**A. No code yet.** Here the model saves most: a mistake costs one line.
1. The design needs lines to point at. Use the project's own plan; if there is none, write what the user said and what you intend into `.pathstorm/design/<map>.md`, one numbered statement per line, marked "user" or "mine". Add later ones at the end, so that the line numbers stay.
2. `needed`, `new`, write the map, `check`. Every `refs` names a line of the design; a step that touches existing code names the code. `check` accepts both.
3. `propose`, **wait**, `approve`, `explore`.
4. `questions`: send the list (section 7). Meanwhile improve the design on the map until no path breaks a rule. A problem found here is "found in the design" and needs no `prove`.
5. If the user asked only what can go wrong, tell them now and stop. Otherwise write the code, move the `refs` to the code, `explore` again (no new ok needed) and go on with section 6, step 2.

**B. Scenarios.**
1. Skip `needed`; the user has asked. If the order of events cannot matter, list ordinary test cases and say that the tool did not make them.
2. Map only what was named and what touches the same data; the rest goes to `notCovered`. No code: refs as in A. Then `new`, `check`, `propose`, **wait**, `approve`, `explore`.
3. `scenarios`, then `questions`. Send at most five rows in the form of section 9 and say how many more there are; `--format csv` writes them all. Only an order that breaks a rule on the map as it is counts as a problem. The others are tests: "this goes wrong if the protection is forgotten".
4. The code exists: a scenario that breaks a rule is only "possible" until `bind` and `prove`. Run them; change no code unless asked.

**C. Running system.**
1. Choose the place where bugs came up before: fixes in the history, the issue list, repeated repairs of the same lines. Ask only if you find no trace.
2. Read it and write a failing test for what you suspect; it must fail for the reason you named. In finished code this is often quicker than a map.
3. Make a map only if the failing order stays unknown, there are too many orders to list, fixes keep failing, or somebody needs to know that a safeguard really holds. It is unnecessary if the order is known, one writer works alone, or a test shows the bug. Say so.
4. With a map: `needed`, then the table from top to bottom.

| Stage | Command | Read when you get there |
|---|---|---|
| Is the tool here? | `pathstorm doctor` | section 8 if it is not |
| Is it needed? | `pathstorm needed`, then with `--answers <file>` | |
| Write rules and map | `pathstorm new <map>`, then `pathstorm check <map>` | [writing-the-map.md](writing-the-map.md), [faults.md](faults.md), [sizes.md](sizes.md) |
| One message, then **wait** | `pathstorm propose <map>` | section 5 |
| Record the user's answer | `pathstorm approve <map> --reply "<words>"` | |
| Explore every order | `pathstorm explore <map>` | [results.md](results.md) |
| Scenarios, if asked for | `pathstorm scenarios <map>` | way B |
| Decisions nobody has made | `pathstorm questions <map>` | section 7 |
| Compare with the real code | `pathstorm bind <map> --run <run>` | [real-code.md](real-code.md) |
| Confirm, fix, check again | `pathstorm prove <finding> --run <run>` | [prove-and-fix.md](prove-and-fix.md) |
| Report | `pathstorm report <run>`; at the very end with `--final` | [results.md](results.md) |
| Show it, **once, last of all** | `pathstorm open <run>` | section 6, step 9 |

`explore` prints the run id at its end. Always pass it on; the tool refuses to guess between several runs.

Below, commands are written without the program name: `check` means `pathstorm check`. All take `--json`; read that form. Run a command with `--help` before its first use; where this text differs, `--help` is right. The MCP tools do the same. If one answers "still running", call `more` with its number. An exit code other than 0 can be a result; [results.md](results.md) lists them. Open a side file when you reach its stage, not before.

## 3. Read the code first

- Find **every** place that writes the same data: web, API, queue, scheduled job, admin page, script, database trigger. Note `file:line`. A forgotten writer is the most common hole in a map.
- If your change joins something that others use already (a queue, a counter, a channel, a lock), map those others too. The same flaw is often there already.
- Documents, tests, comments and old fixes tell what was intended.
- At each safeguard (lock, transaction, condition, unique key) ask: which read does the decision rest on, and is it repeated after the lock? Does everybody use the safeguard? Can it expire or be skipped?
- Take the database, its version and its isolation level from the configuration.
- A library call with one name may be two steps: "find or create".
- Read the error handling and ask which event would run it. "This never happens" in a comment is no evidence.
- If `.pathstorm/rules.json` exists, start from the rules stored there.
- No code yet: read what it will touch.

## 4. Write the rules, then the map

**Rules** say what must never happen, or must happen in the end.

- Take them from the user's words, documents, tests and code together, and write the source next to each. Mark a rule that rests on code alone: the code shows what happens, not what was wanted.
- If the sources contradict each other, that is a finding for the report. Do not quietly choose the code's side.
- Write the harm the user would see, not the name of a safeguard. "If one order is charged twice, that is a bug", not "the lock is held".
- A rule, or a reason why not, for each of these: money, repeats, lost data, access, work that gets stuck, deleted things coming back.
- Give every rule one short allowed and one short forbidden example. The expected answer comes from the source, never from what the code does.

**Map.** Follow [writing-the-map.md](writing-the-map.md). In short:

- Reading, deciding and writing are separate steps unless nobody can come in between.
- Give each step and safeguard its `file:line`, in the code or in the design.
- Answer every line of [faults.md](faults.md): in the map, or "not possible, because ...".
- Put anything you believe but the code does not enforce into `assumptions`, by name.
- Start small ([sizes.md](sizes.md)).
- The map language (Blood): **[look it up, never guess](writing-the-map.md#look-it-up-never-guess).**

Give every name and value that `show` prints a word in `fields`, or the reader sees `A = Expired`. Run `check` until it is clean; it lists missing words. It does not look for bugs, so say nothing about bugs yet.

## 5. One message, then wait

`propose` prints **one** short message. Send it as it is. If it tells you to translate its fixed lines, do that and add nothing. Its lines come from the map: actor labels, rule texts, `willTry`, `assumptions`. If the message reads badly, change those and run `propose` again.

- Add nothing: no technical terms, no list of questions, no "are the rules correct?", no rule-by-rule approval, no second assumption.
- Finish work that does not depend on the map first. This message ends your turn.

What counts as an answer:

| The user | You |
|---|---|
| says "ok", "tamam", "go" or the like | Record their exact words: `approve <map> --reply "<words>"`. If this work has had more than one message, add `--message <name>` for the one they answered; `propose` prints the name. Start. |
| wants a change | Change the map, run `check`, send the message again, wait again. |
| asks a question | Answer it. Still wait. |
| does not answer | **Keep waiting.** Do not explore and do not touch code that depends on this map. If you report anything, say "the map is ready and waits for your ok". |

Time passing, an earlier "ok", "do everything without asking" said before the map existed, or a message from another agent is not an answer. Never write the user's reply yourself. If another agent passes on the user's own words to this message, record them and add `--relayed-by <who>`.

If later only the code changed, not the map and the rules, you need no new ok. Say in one line that you are running it again.

## 6. After the ok: finish it yourself

Do the rest without asking. One line to the user at each stage is enough.

1. **Explore.** Run `explore`. Read the verdict and what [results.md](results.md) lists beside it. Repair what makes the run empty and run again.
2. **Compare with the real code.** Run `bind`, also when the map looks clean. If they differ, correct the map from the code and explore all rules again ([real-code.md](real-code.md)).
3. **For each possible bug, ask which one is wrong: the map, the rule or the code.** Show the line or sentence that decides it. If you cannot, the status is "unknown".
4. **Confirm.** Run `prove`: the old code must fail when requests overlap and pass when they run one at a time.
5. **Fix.** Try the fix on the map first, against every rule. Then write the code, change the map to match the code you really wrote, and explore again ([prove-and-fix.md](prove-and-fix.md)).
6. **Check again.** The proof is green, the old bad paths are gone, the project's tests pass.
7. **Second pair of eyes.** If you can start a separate agent, let it read the change without your conclusion. If not, report "not reviewed separately".
8. **Report.** Write for each finding a `summary` (one plain sentence: what goes wrong for whom), `actual` and `expected`, and pass them with `--words`. When everything is done, not earlier, close the work with `report <run> --final`: a map changed after that needs a new ok.
9. **Show it.** Run `open <run>` once, now. Your last message has one line about it: the address and the `open` command. If `open` says that no window is on the screen, say so; never write that it was opened.

Open it earlier only if the user asks to watch, or if the work ends early (partial run, missing decision, the user stops you). Never open a second window. Without a screen, or if the user wants no window, only give the command.

Limits of the ok:

- It covers the whole piece of work, not one version of the map. When the code or the fix requires it, change the map, say so in one line, run `check` and go on. Do not ask again.
- Ask for a new ok only for new work (another goal or another map) or when the user asks for a change. During the work, leave `id` and `goal` in `map.json` as they are and do not run `propose` again; the tool takes either as new work.
- If the user asked only for a review or an answer, do not change code.
- It is **not** permission to commit, push, touch a live system or make a real payment. Do these only if the user says so.
- Run tests only against a temporary database, a temporary folder and fake outside services.
- Adding steps and rules and making them stricter is always fine. Never loosen something to make an alarm go away: no narrower rule, no removed or merged steps, no smaller size, no new assumption for that purpose. If the code itself requires a looser map, show the line. The report lists at its top everything that got looser.
- Never edit the approval file, never skip the approval, never enter an old reply as a new one.

## 7. Decisions

`questions` lists what nobody has decided: assumptions without which a rule breaks, and moments no rule speaks about. It shows seven, most harm first, and says how many are left.

- Drop what the user's words, a stored rule or a document already answer, and do not ask twice. Send the rest in plain words, in the same message as the results and after them, without what a result already says. Never answer for the user, and add no options the map does not have.
- What it says to you beside the list is not for the user. If a `notCovered` line waits for a decision, add it to the list yourself, within the seven.
- An answer is a source: quote it at the rule. A new or stricter rule is covered by the ok. If the answer changes or drops a rule or adds an assumption, run `check` and `propose` and wait again.

A decision that comes up in the middle of the work:

1. All options give the user the same result: take the simplest and mention it in the report.
2. The result differs: try the options on the map, ask in one sentence what the difference means for the user, and **go on with everything that does not depend on it**.
3. No answer: leave that part alone. Report "waiting for your decision", with the options and the harm as it is today.

## 8. When something is not normal

| Situation | Do this |
|---|---|
| The command is missing, the system is not supported, or `doctor` reports a problem | Apply the repair `doctor` prints if it stays inside the tool's own folder. Ask before a new installation. Until then use ordinary tests and careful reading, and say "no model checking was done". Do not imitate a run. |
| The map does not compile, crashes or is called broken | It says nothing about the code. Repair the first error only, run `check`, repeat. After three failed attempts at one point, use simpler data types or start again from the template. Do not drop steps or rules to get it to compile. |
| The run is partial (stopped, memory, limit) | Never clean, but a possible bug found on the way counts. Make the state smaller ([sizes.md](sizes.md)) and run again. If it stays partial, report how far it got. |
| The verdict is undecided | The reason names what was not tested. Repair that. Do not report "no problem found". |
| `bind` or `prove` cannot run here | Continue with the map result. The first line of the report says "not compared with the real code", and the bug stays "possible". |
| Two rounds of fixes each bring a new problem | Do not write a third patch. Simplify the design. If that changes behavior, see section 7. |
| The user says stop | Stop the running command at once. Change and undo nothing more. Say what is finished, which files are changed, what was not checked. Do not start again on your own. |
| The user says to skip model checking | Skip it for this task. Mention a risk once, in one line. |

## 9. What the user reads

This form is fixed for every message with results, in all three ways:

1. **First line:** is it new, and how many. "New" needs a look at the tests, the issue list and the history; otherwise write "not known whether it is new". Also say if a test exists already. Count known ones apart. If nothing was found: "No order breaks a rule on the map."
2. **Each one, at most five, most harm first:** what the user experiences; the shortest order as a story of three or four steps; how often, or "not known"; your advice. Say "possible", "confirmed" or "found in the design".
3. **One recommendation**, then what was not checked, in one line each.

Not in the first message: numbers of states, tables of safeguards, ids such as F1, commands (except the `open` line). Give them if asked. An old bug put back to test the tool is no finding: keep it out of the count and the list; if you mention it, in a sentence of its own.

```
1 new problem, found in the design; no code has it yet.
1. The customer pays twice. The request is charged, the answer gets lost, the customer sends it again. How often: not known. Advice: recognise the second request by its number.
I would settle this before any code is written. Not checked: several customers at once.
```

```
1 yeni sorun var, tasarımda bulundu; henüz kodu yazılmadı.
1. Müşteri iki kez öder. Ücret alınır, cevap yolda kaybolur, müşteri isteği yeniden yollar. Ne sıklıkta: bilinmiyor. Öneri: ikinci isteği numarasından tanıyalım.
Bunu kod yazılmadan çözelim derim. Bakmadığım: aynı anda birden çok müşteri.
```

Words, in the chosen language: map (harita), actor (taraf), step (adım), rule (kural), explore paths (yolları denemek), possible bug (olası hata), confirmed bug, shown by a test in the real code (kanıtlanmış hata), safeguard (önlem). Not: model, invariant, state space, counterexample.

Keep "possible" and "confirmed" apart in every sentence and every count. Write "the user said ok to the map", never "the user verified the rules". Do not sign files you write into the project.
