---
name: pathstorm
description: Checks a plan before there is code, then checks that the real code does what the plan says, and checks whether a fix really holds. Open it whenever the user asks for pathstorm or for model checking (in Turkish: model denetimi). Open it also without being asked when you design, write, rewrite or repair something whose result depends on order or timing and where a mistake costs money, data, stock, permissions or leaves work stuck - payments, credits, queues, jobs, retries, cancel and pause, sync, imports, webhooks, bookings, anything that can come twice, stop halfway, overlap or arrive late - and when a bug happens only sometimes or came back. A lock or a transaction that is already there is no reason to skip it. Do not open it for wording, layout, speed, renames, plain queries, or when a single unique key or one SQL statement settles the matter.
---

# Check the plan, then the code

You are good at closing the hole that somebody shows you. This tool walks through every order of events and shows the ones nobody thought of. You write the plan or the test; the tool gives the verdict.

Four things never change:

1. **The tool gives the verdict, not you.** Report UNSURE and UNKNOWN as unknown.
2. **Never say "the code is correct".** Say what was tried and what was not.
3. **If something breaks, repair the plan or the code, not the data you feed the tool.** Leaving out a step, a sentence or a value to get a better word is cheating, and the next reader sees it: everything taken for granted is printed.
4. **Do not ask the user what the project can tell you.** Ask only what neither the code nor the request answers, in the user's language, one short question at a time.

## 1. Which tool?

| The work | Open |
|---|---|
| New or rewritten work with states and rules, no code yet | `plan`, write the code, then `follow` |
| Its plan holds and the code is there | `follow` |
| Repair of a bug that depends on order or timing | repair, then `holds` ([holds.md](holds.md)) |
| Price, permission, who may do what: a finite decision | no tool: one ordinary test with a row on both sides of every limit |
| Anything else | nothing; say in one line why |

In doubt run `pathstorm pick`: six questions, fixed rules. Do not run it for work that is plainly in the last row.

Keep it small. A plan is one piece of work, five to ten steps, not the whole program. If two parts do not touch the same data, they are two plans. If several do the same work at once (three requests, two workers), write it once with `parties` ([plan.md](plan.md)); `pathstorm example file-upload` shows one.

## 2. `plan`: before the code

`pathstorm plan --init` writes `plan.md` and `plan.json`, a small example that runs. Put them where the project keeps its documents, for example `docs/plans/<name>/`.

1. Write `plan.md` in the user's language: what the product does (**AC1**, AC2, ...) and what must never happen, or must be so in the end (**P1**, P2, ...). One sentence, one number. Promises are about what people get ("the customer never pays twice"), not about the inside ("the lock is held").
2. Say the same in `plan.json`: [plan.md](plan.md) has the format and the questions to ask yourself.
3. `pathstorm plan plan.json`, and act on the word:

| Word | Do |
|---|---|
| BREAKS | The steps show how. Change what the product does, first in `plan.md` |
| HOLE | The plan is silent about a moment. If the request or the code answers it, write it down; if not, **this is the question for the user** |
| DISAGREE | Two sentences say different things. Same rule |
| NEVER ENDS | The product's own work goes round in a circle |
| UNSURE | It says why. Usually a promise that nothing can break, or a sentence without data |
| HOLDS | Run it once with `--long`: below every sentence it reads back what was really tried. Does each one say the same as its sentence? Is everything taken for granted true? Then write the code |

The process may die at any moment; the tool tries that by itself, also between "it did it" and "it wrote it down". You only say what is forgotten.

## 3. `follow`: after the code

`pathstorm follow --init node|php|python` writes a driver and its settings. The driver is a small program in the project's language that lets the tool play the steps of the plan on the **real code**: [follow.md](follow.md).

- **SAME**: every move of the plan was played and gave what the plan says.
- **DIFFERS**: "the plan says / the code did", with the steps. Decide which one is wrong. If it is the plan, change it, run `plan` again, then `follow`.
- **UNKNOWN**: it says why. Remove the reason.

Leave `plan.md`, `plan.json`, the driver and its settings in the project. When the plan or the code changes, the old result no longer counts; `--status` says so.

## 4. Tell the user

Short, in this order: the verdict in words; what the plan was silent about and what you decided or asked; what broke on the way and how it was closed; what is taken for granted; **what was not tried**. Then run `pathstorm open` once and give the address: below each sentence of the plan the page shows what was tried for it, and only a person can confirm that both say the same.

If the tool found nothing that you had not already thought of, say that too.

## When it does not work

If `pathstorm` is missing or cannot run the project, say so. You may still go through the questions of [plan.md](plan.md) by hand, but then the verdict is your own opinion, and you say that as well. Do not install servers on the user's computer without asking.
