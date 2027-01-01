# Changelog

Notable changes for users. Versions follow [semantic versioning](https://semver.org); before 1.0 a minor version may change file formats.

## Unreleased

## 0.7.0

Fast, and big enough for the designs that used to need a map.

- `plan` is about ten times faster: 20,000 situations in 0.3 seconds instead of 3.4, 177,000 in about 5. It stops at 1 GB of memory and then says UNSURE.
- New: `parties`. Work that several do at once (three requests, two workers) is written once. One can look at the others, and each can die alone. `follow` cannot play the death of one party alone yet and says so.
- New: `pathstorm example file-upload` lays out a design with two real kinds of bugs, before and after the repair. Its storm has 3,481 situations.
- A test that depended on the speed of the computer no longer does; it had kept the Linux packages of 0.6.0 back.

## 0.6.0

The pages of 0.4 are back, in the new program.

- `pathstorm open` shows the page with the doors, for all three: `holds` (everybody who writes the same data, as doors), `plan` (a door for every sentence of the plan) and `follow` ("the plan says / the code did" side by side). Every way can be played step by step.
- The storm is back: every dot is a real situation of your plan, and the ways that break a promise are lit. It needs no compiler and no separate map any more; it comes with every `plan`.
- If an earlier version of the same plan was broken, the storm shows before and after.
- `pathstorm open --plain` gives the simple page, for screen readers and without JavaScript.
- Still one file, and no network.

- `pathstorm open` has the page with the doors again, now for all three commands, in one file that asks the network for nothing. `holds`: the old and the new code side by side with the play button, and who comes right after which write as a table of doors; what somebody may lose stands right below the verdict. `plan`: what was found, step by step, and every sentence of the plan as a door; where the plan is silent, the question for you is the largest thing on the page. `follow`: the plan beside the code up to the place where they part, and the moves that were played by the sentence they come from.
- The storm is back: every situation of the search of a plan, drawn as on a weather radar, with the way to what was found in it. When an earlier result of the same plan broke, the two stand side by side.
- `pathstorm open --plain` keeps the page of text, for screen readers and browsers without JavaScript.
- Results say more for the page, and older ones are still shown: which sentences of a plan nobody tried, which steps a sentence speaks of, what the plan says on the way to a difference, and how the moves of each sentence went.

## 0.5.0

A trial version, and a new program: written again in Blood, one file without installation, in `app/`. The tool of 0.4 stays beside it for maps ([docs/older-tool.md](docs/older-tool.md)).

- New: `pathstorm plan` tests a plan before there is code. It tries every order of the steps and says where a promise breaks, where the plan is silent (as a question for the user), where two sentences disagree and where work never ends. The process dies by itself at every moment, also between "it did it" and "it wrote it down". Built on darq-twin (MIT); on 18,000 random plans both give the same result.
- New: `pathstorm follow` plays every move of such a plan on the real code, kills the process for real, and shows "the plan says / the code did". It takes the code away for a moment to see that the exam notices; an exam that does not look at the code is never SAME.
- `pathstorm holds` makes the table of encounters itself: everybody who writes the same data, and every death, right after every write. As long as one of them was neither tried nor given a reason, the answer is not HELD. The test also says whether the work of the other one was still there; if it got lost, that stands first, as a question for the user.
- New: `pathstorm pick`: six questions, fixed rules, and "none, because ..." is an answer.
- Results know the files they belong to. If the plan or the code changes, the old result counts no more.
- `pathstorm open` shows every result on one plain page, in English and Turkish, light and dark.
- A server for coding agents (`pathstorm mcp`), and an installer that can be taken back.
- macOS (Apple silicon) and Linux (x64, arm64). Windows has not been tried.

## 0.4.0

A trial version with a new main job: checking whether a fix held.

- New: `pathstorm holds <settings.json>` answers "did the fix hold?" without a map and without an approval. It runs the project's own test, in any language and with any database, on the old and the new code: the order that broke it, then the neighbouring orders on the new code (dies behind each write, same job twice, another writer, lock runs out, tries used up, late answer, record of the old version). The answer is HELD (in the orders that were tried), DID NOT HOLD (shortest order and command) or UNKNOWN. Runs in which the disturbance did not happen, unstable runs, hanging runs and tests that are red for another reason never count, and what was not tried is always listed. With MySQL the tool can hold a request at a statement and sees by itself that the other one waits.
- `pathstorm open <run>` shows the result of `holds` on the local page: the verdict, the old and the new code side by side, step by step, and a door for every order that was tried, not tried or said to be impossible. The page is filled from the runs; the agent writes nothing for it. In English and Turkish, light and dark. Pages of maps look as before.
- `pathstorm holds --init php|typescript|python` writes a test and a settings file that run at once on a small example. While the example is in place the answer is never HELD.
- `holds` does not repeat a run that cannot count, for example one that hangs. Orders run side by side only with `parallel` and a written reason why they share nothing; whatever does not go well there is played again alone.
- The page no longer shows another run than its address names when the address changes while it is opening.
- The skill is about that question now. The former way over maps is in `maps.md`, for designs without code. No command was removed.
- `explore --pick` tries a small throwaway map of any stakes without the user's ok, only to pick orders for `holds`.

## 0.3.1

Repairs only, no new features.

- `scenarios`, `tests` and `questions` no longer run out of memory on large maps. They used to write down every refused step of every state; now they keep only what is possible. A map of 39,000 states and 53 steps needs under 1 GB instead of more than 4.
- A map that still does not fit gives the shortest order for each broken rule, marked `PARTIAL RESULT` (exit code 4 for `scenarios`), and says how to make it smaller. The limit for these commands is 100,000 states instead of 50,000.
- `open` no longer calls a run unfinished after `report --final` closed the work with bugs nobody has proved. Both now ask the same record, and the final report names those bugs.
- `pathstorm example` without a name only lists the examples when the folder already holds something. In an empty folder it works as before.
- The two guides `authoring.md` and `binding.md` live inside the skill's folder now (`skills/pathstorm/docs`), so a copy by hand and a plugin have them too, not only `setup`. Commands name them by their full path.
- Comparing a step's answer with `==` gets the right advice (`is .No`) instead of a `derive` for a type of the tool.
- `testcheck` ends also when the test left a process running that holds its output. On Windows it stops everything the test started, not only the shell.

## 0.3.0

A version to try, not a stable one. Known problem: on a large map `scenarios` and `tests` can run out of memory (seen at about 4 GB); `explore` is not affected. Keep the map small.

- The skill description and the MCP texts say when to open the skill: before writing, fixing, planning or reviewing, also when the agent already sees the problem or knows the usual fix. Agents used to go straight to a lock.
- `report <run> --work <file>` takes the agent's summary of the whole work: scenarios, a symptom and the orders that lead to it, a design, or an audit over several runs. Every path is walked on the map before it is stored, all mistakes are named at once, and a row that is not on the map says so.
- The page opens with that list. Each row unfolds into its order, step by step and on the storm; a symptom is told from the result back. Three decisions per row (plan it, knew it, not needed; keys 1, 2, 3) are kept in `decisions.json` beside the run and end in a list to copy. Runs without a summary look as before.
- A draft is marked on every page, in the list of runs and in the copied list, and nothing from it can be called confirmed.
- The four examples come with such a summary.
- The page no longer breaks when it changes from a bug to a shorter order after the fix.
- One language, chosen once: `setup` asks for it and never guesses, `pathstorm language` shows or changes it. The agent writes everything a person reads in it, and `check` refuses a map in another. An existing installation needs `pathstorm setup --language <code> --yes` once.
- `pathstorm example [name]` puts an example into the current folder, code included, and explores it; `--proof` also shows its bugs in the real code. The examples exist in English and Turkish.
- Maps can give words to the names and values of `show` (`fields`). Findings have a `summary`, and `report --final` waits until every finding has its sentences.
- `pathstorm scenarios <map>` lists test scenarios from the map: orders that break a rule first, then for every safeguard and assumption the shortest ways that go wrong without it, then deaths, delays and repeats, then the rest. `--level` covers every step, pair or triple of steps, `--count` keeps the most valuable ones, `--format` writes a table, CSV, Gherkin or JSON lines. What should happen comes from the rules; where none speaks it says that a decision is needed.
- `scenarios` now answers the agent in short by default (`--format brief`): orders that break a rule today, orders that break one without a protection or assumption, both with what they leave behind, and moments no rule decides. `--rule <id>` asks for one rule only, for example a symptom from production. The list of whole scenarios is still there with `--format table`, and starts from one sentence instead of the ordinary first steps.
- `explore --draft` tries a small doubt without the user's ok. The map has to say `"stakes": "low"`; money, lost data, security, access and anything that cannot be undone are `"high"` and still need the ok. A draft is marked everywhere, is never clean or confirmed, cannot be bound, proved or closed, and never turns into an agreed run. `check` asks back when a "low" map speaks of money, loss or access.
- The skill treats the tool as an engine: the agent writes the scenarios itself and maps only the places where it doubts the order. A new way in explains one incident: the symptom becomes a rule, and the orders that lead there are held against the records.
- `pathstorm questions <map>` turns decisions nobody has made yet into a short list for the user, most harm first: assumptions without which a rule breaks, and moments no rule speaks about.
- The skill has three ways in (a design without code, a request for scenarios, a running system) and fixes the form of what the user is told: is it new, how many, what does the user experience.
- `pathstorm tests <map>` gives a recipe for each scenario, for the agent that writes the test: steps with file and line, where two requests meet and how to hold one there, the rule, and what makes a red result count. With a driver for `bind`, `--run` runs the scenarios on the real code at once.
- `pathstorm testcheck <map> --scenario S1 --command "<test command>"` runs the written test in any language, repeated, on the code with the bug and on the repaired code, and says red for the right reason, red for another reason, could not be set up, unstable, green or not certain.
- The double-charge example can be compared with real code: its map said that a launch had died, but not whose.
- `check` warns when a rescue, an undo or a cleanup on the map cannot be interrupted. Steps say it with `repairs`, faults with `cuts`, exceptions with `cannotBeCut`. It is advice and changes no result.
- The guide to faults has a box of ready interruptions: killed, connection lost, power gone, disk full, started twice, timed out but done. Each says what survives, how to try it in real code and how to prove that the cut happened where it was meant. Maps can use `kit.Kept` for files that a power cut may lose.
- New example `update-script`: an update that is cut short, its way back, and a watchdog that comes every five minutes.
- Results are told when they are found: `explore` names each broken rule with a shortest way, `bind` each difference, while the run goes on. Over MCP the first answer comes with the first finding.
- `bind` with a write log is several times faster on large maps: it no longer reads the whole log again after every call. Waiting for a lock is noticed sooner. A call the driver lacks is named before the first walk, not after it.
- `explore --quick` leaves out the tables that switch each safeguard and assumption off, and says so in the result. `bind --quick` looks only at the ways of the findings and the steps in `--steps`; it is no comparison, never ends with exit code 0 and leaves the report as it was. Both commands print how long they took.
- The page is shown once, at the end. `open` uses the page and the server that are there already.

## 0.2.5

- `bind` works with large maps. It used to stop with "Invalid string length" when the exported map was longer than one string can be.
- Mistakes in the `stepped` settings are all named at once and before anything runs, not after the first walk.
- `prove` no longer fails when the project folder holds a socket, for example of a running database.
- A comparison that is interrupted no longer leaves its temporary MySQL server and the project's processes running.
- The file-upload example no longer fails now and then because one process removed the folder another was starting in.
- The guides say early that the comparison needs one start state, and one step per request.
- The skill asks to map what already uses the part a change joins, not only the new part. The list of faults has a line for a message that was sent but not seen yet.

## 0.2.4

- `open` says "opened" only after the page has really called. If the window dies at once it tries the normal browser, and if nothing appears it says so and gives the address.
- A run no longer dies in an environment that forbids `ps`; only the memory watch is off there.
- `bind` names every kind of difference it met, not only the first, ends sooner once the map and the code differ, and says why the walk with one request at a time could not be done. A value that is hidden in the map and also listed in `notObserved` is counted once.
- The agent ends its last message with the address of the page and the command that shows it again.

## 0.2.3

- Clearer examples in the guides.

## 0.2.2

- The label of a step no longer flickers or jumps when the pointer passes over the storm.
- The browser no longer offers to translate the page.

## 0.2.1

Found by using the tool on its own interface:

- An open window now shows the newest report; before, a fixed bug could still read "possible".
- A late answer can no longer replace a newer report or the chosen language.
- Space, the back button during the opening, and opening a bug from a zoomed view work again.
- A second `open` right after the first does not start another window.

## 0.2.0

- The interface is three-dimensional: turn, zoom and move through the storm, click a situation to see how one gets there.
- One switch between bugs, one plain sentence for each, and the same order shown after the fix.
- The language is chosen once with `setup --language`; everything the agent writes is in that language.
- `pathstorm example` runs a ready example in the current folder, in English or Turkish.
- The interface opens once, when the work is finished.
- Windows and Linux are tested in CI; Windows stays experimental.

## 0.1.0

First complete version, for trial use. Developed and tested on a Mac with Apple silicon only.
