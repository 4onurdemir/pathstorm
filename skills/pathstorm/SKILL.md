---
name: pathstorm
description: Finds the order of events that breaks code or a design. You write a small map, a tool tries every order. Open this skill BEFORE you write code, fix or answer, without being asked, when two users, requests, jobs or devices can touch the same record, or when something can stop halfway, repeat, arrive late or act on old information, and a mistake would cost money, data, access or trust. This holds for adding a feature, planning a design, listing scenarios, reviewing code and bugs that happen only sometimes. Seeing the problem by reading, or knowing the usual fix (a lock, a transaction, a unique key), is not a reason to skip; such a fix may cover only some of the orders. Opening is cheap, its first section decides whether a map is worth it. Do not open it for wording, formats, layout, results that are wrong every time, plain queries and exports, speed, renames, documentation or tests of one function.
---

# Model checking for coding agents

You write a small map of the code. The tool explores every order of steps on that map and judges it.

It is an engine for you, not a source of ideas. Think first. Where you are not sure what overlapping, stopping halfway or repeating does, map that place only, take the answer, and finish the work yourself. The user gets your work, not the output of the tool.

Three things never change:

1. **You write, the tool judges.** Never announce a result the tool did not give. Never work one out in your head and present it as a run.
2. **Never say "the code is correct".** Say what was explored, with which sizes and assumptions, and what was not checked.
3. **No exploring before the user says ok to the map.** The one exception is a draft, for a small doubt of your own (section 5).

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

## 2. Four ways in

One sentence from the user is enough. Never hand over a form: find out what you can, write what stays open as an assumption, and let `questions` ask later.

| The user says, for example | Way |
|---|---|
| "I am going to build this; what will go wrong?", or you are about to design such behavior | **A. No code yet** |
| "This is the job, give me the scenarios." "What breaks if X, Y and Z happen at once?" | **B. Scenarios** |
| "Check this running system." "It fails now and then." | **C. Running system** |
| "This happened in production. How can it have come about?" | **D. One incident** |

If two fit, B decides what you deliver, the other one where the map comes from. A request is never the ok to the map.

**A. No code yet.** Here the model saves most: a mistake costs one line.
1. The design needs lines to point at. Use the project's own plan; if there is none, write what the user said and what you intend into `.pathstorm/design/<map>.md`, one numbered statement per line, marked "user" or "mine". Add later ones at the end, so that the line numbers stay.
2. `needed`, `new`, write the map, `check`. Every `refs` names a line of the design; a step that touches existing code names the code. `check` accepts both.
3. `propose`, **wait**, `approve`, `explore`.
4. `questions`: send the list (section 7). Meanwhile improve the design on the map until no path breaks a rule. A problem found here is "found in the design" and needs no `prove`.
5. If the user asked only what can go wrong, tell them now and stop. Otherwise write the code, move the `refs` to the code, `explore` again (no new ok needed) and go on with section 6, step 2.

**B. Scenarios.**
1. Write the whole list yourself first, from the job as the user told it: orders, values, rights, security, outside services, what people do. Most of it needs no map, and no map can give it to you.
2. Go through your list and mark where you **doubt** the order: you cannot say for sure how it ends, or what is expected holds only if nothing comes in between. Things that repeat, arrive late, get cut or are tried a second time deserve a second look. No doubt: no map. Send the list.
3. Skip `needed`. Make one small map for one doubt: a handful of steps, only the data it is about. Do not map the whole job, and do not try to draw the list from the map. Write the design as it stands, without a protection nobody has mentioned. Write down what you expect. Then `new`, `check`, and `explore --draft` if section 5 allows it; otherwise `propose`, **wait**, `approve`, `explore`. No code: refs as in A.
4. `scenarios <map>` answers in short: orders that break a rule, orders that break one if a protection or assumption is missing, moments no rule decides. Hold it against your list:
   - an order you did not have: write it as a scenario of your own, in the user's words;
   - your scenario ends differently, or a shorter order does the same harm: correct yours;
   - it only confirms you: change nothing, and do not make the list longer to show that the tool ran.
5. The user gets **one** list, in your order, with nothing marked as "from the tool". Say "possible" where only the map shows it, until `bind` and `prove`; both need the ok. Change no code unless asked. A moment nobody has decided goes under it as a question (section 7).

**C. Running system.**
1. Choose the place where bugs came up before: fixes in the history, the issue list, repeated repairs of the same lines. Ask only if you find no trace.
2. Read it and write a failing test for what you suspect; it must fail for the reason you named. In finished code this is often quicker than a map.
3. Make a map only if the failing order stays unknown, there are too many orders to list, fixes keep failing, or somebody needs to know that a safeguard really holds. It is unnecessary if the order is known, one writer works alone, or a test shows the bug. Say so.
4. With a map: `needed`, then the table from top to bottom.

**D. One incident.** You know the end and look for the way there.
1. Collect what the records say: rows, times, logs, what the user saw. Look for a plain cause first (section 1).
2. Write the **symptom** as a rule that forbids it: "never two charges and one booking". Map the code as it was that day, with every writer of these rows. Do not leave out a step because "that cannot have happened"; make it an assumption with a name.
3. Skip `needed`; `new`, `check`, then `explore --draft` if section 5 allows it, otherwise `propose`, **wait**, `approve`, `explore`. An incident with money, lost data or access is never a draft. It stops at one shortest order. `scenarios <map> --rule <symptom> --level pair` gives the other short ones, also those that need an assumption to fail, and what each leaves behind.
4. Hold every order against the records: does `leaves` fit the rows, and does the order fit the times? Name the record that decides between two orders. If it does not exist, say which log line would have shown it. An order that fits is "possible"; only `prove` confirms it, after the ok.
5. No order gets there: the map lacks a writer or an event, or the cause is not the order. That is an answer too. Say it, and look there.

| Stage | Command | Read when you get there |
|---|---|---|
| Is the tool here? | `pathstorm doctor` | section 8 if it is not |
| Is it needed? | `pathstorm needed`, then with `--answers <file>` | |
| Write rules and map | `pathstorm new <map>`, then `pathstorm check <map>` | [writing-the-map.md](writing-the-map.md), [faults.md](faults.md), [sizes.md](sizes.md) |
| One message, then **wait** | `pathstorm propose <map>` | section 5 |
| Record the user's answer | `pathstorm approve <map> --reply "<words>"` | |
| Explore every order | `pathstorm explore <map>`; a draft with `--draft` | [results.md](results.md), section 5 |
| The orders in short, for your own work | `pathstorm scenarios <map>` | ways B and D |
| A test that stays, for a scenario | `pathstorm tests <map> --scenario S1` gives the recipe; you write the test; `pathstorm testcheck <map> --scenario S1 --command "<test command>" --fixed <folder or commit>` judges it | [real-code.md](real-code.md) |
| Decisions nobody has made | `pathstorm questions <map>` | section 7 |
| Compare with the real code | `pathstorm bind <map> --run <run>` | [real-code.md](real-code.md) |
| Confirm, fix, check again | `pathstorm prove <finding> --run <run>` | [prove-and-fix.md](prove-and-fix.md) |
| Report | `pathstorm report <run>`; at the very end with `--final` | [results.md](results.md) |
| Show it, **once, last of all** | `pathstorm open <run>` | section 6, step 9 |

`explore` prints the run id at its end. Always pass it on; the tool refuses to guess between several runs.

Below, commands are written without the program name: `check` means `pathstorm check`. All take `--json`; read that form. Run a command with `--help` before its first use; where this text differs, `--help` is right. The MCP tools do the same. If one answers "still running", call `more` with its number. An exit code other than 0 can be a result; [results.md](results.md) lists them. Open a side file when you reach its stage, not before.

**How deep: harm and doubt decide, not the clock.** Choose a level, say it with the reason in one line, and raise it when the work grows.

| Level | When | What you do |
|---|---|---|
| Light | one doubt, small harm or easy to undo | small map, `explore --quick`, one ordinary test for what it finds. No `bind`. Say "not compared with the real code". |
| Medium | several actors, a customer sees it | `explore`, then each finding tested in the real code: `prove`, or `bind --quick --steps <changed steps>` for a first look |
| Heavy | money, lost data, access, safety, no way back | all of section 6: full `bind`, `explore` without `--quick`, the fix explored again, `prove`. As long as it takes. |

- Tell the user the first finding when it appears, as "possible"; do not wait for the report. `explore` prints `FOUND` with a shortest way while it runs, so run a long one in the background and read its output; over MCP the first answer brings it. That way stays a shortest one for its rule; other rules may follow.
- `bind --quick` is no comparison (`QUICK_LOOK_ONLY`, never exit code 0). Pass on its "NOT TRIED" line; never write "compared" or "bound" after it.
- Raise the level if a quick look differs or is incomplete, a fix opens a new problem, or money, data or access turns up. Levels change how much is tried, never whether the ok is needed (section 5).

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

**Draft or ok?** `map.json` says what a mistake costs: `"stakes": "high"` for money, lost data, security or access, and anything that cannot be undone; `"low"` for the rest. Not sure: `"high"`. Judge the harm, not the size of the map.

- **Draft**, `explore <map> --draft`: a small map for a doubt of your own, stakes low. No message, no waiting. `scenarios`, `questions` and `tests` then work too.
- **Ok**, as below: stakes high; or the user asked for the check itself; or you would change behavior nobody asked for because of the map; or you want `bind`, `prove` or `report --final`. A draft never turns into this: `propose`, wait, `approve`, then `explore` again.
- Whatever you tell the user from a draft carries this sentence, in their language: "I wrote the rules, you have not agreed to them." ("Kuralları ben yazdım, sen onaylamadın.") Never "clean", never "confirmed".
- Once you have sent the message, the draft is over: wait for the answer. Never lower the stakes or copy the map under another name to get round the ok.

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
   Then give the page your result: `report <run> --work <file>`, also for a draft. It holds what you tell the user (section 9), so write both from one text:
   `{"kind":"scenarios"|"debug"|"design"|"audit","title":"...","rows":[{"id":"r1","happens":"what the user experiences","path":["step_id"],"story":["short step"],"known":"new"|"known"|"has-test"|"unknown","status":"possible"|"confirmed"|"found-in-design"|"idea","advice":"..."}],"recommendation":"...","notChecked":["..."],"questions":["..."]}`
   `finding` (F1) can stand for `path`; `often` and `test` (`{"state":"red"|"green"|"none","where":"file"}`) are optional; in `debug` the title is the symptom. The tool walks every path and names all mistakes at once. Ideas you did not map go in without `path`; the page says so. The user decides on each row there. `report <run> --json` has these `decisions`: read them before you go on.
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

This form is fixed for every message with results. Only in way B the list itself is what the user asked for: send all of it, and begin with the first line below.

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
