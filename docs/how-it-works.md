# How it works

Back to the [README](../README.md).

## Did the fix hold?

`pathstorm holds <settings.json>` needs no map. Your agent writes one test that can play an order of events by its name, and a settings file that names the old and the new code, every place that writes the data, and the orders. The tool runs the test, three times for each order:

1. The reported order on the old code. It must break, and the same work without the disturbance must be fine.
2. The same order on the new code. It must hold.
3. The neighbouring orders on the new code. If one breaks, it is played on the old code as well, to tell whether the fix brought it.

While it runs, the test writes one line for each event, in the order in which things happen. From these lines the tool reads whether the disturbance really took place. A run in which nobody died, or in which the two requests never met, counts as not tried. All rules: [orders.md](../skills/pathstorm/orders.md).

The rest of this page is about maps, the second use.

## The idea

Take two requests that each do three things: read, decide, write. They can mix in 20 different orders. Add a retry, a crash and a background job, and nobody can list the orders by hand.

A program can, if the behavior is written down in a small, exact form. That form is the **map**. It leaves out screens, texts and most of the data, and keeps what matters for the order: who takes part, what each step reads and changes, and what is stored in between.

## Who does what

| | Does |
|---|---|
| Your coding agent | Reads your code, writes the map and the rules, writes the driver, confirms and fixes |
| The tool | Decides from the agent's evidence whether a map is needed, explores, judges, compares, writes the coverage |
| You | Say what you want, look at one short message, say "ok" or change something |

There is no AI inside the tool. The agent cannot declare a result by itself.

## Words

- **Actor:** somebody or something that acts, such as a user, a request or a scheduled job.
- **Step:** one thing an actor does that nobody can interrupt.
- **Rule:** something that must never happen, or that must happen in the end.
- **Safeguard:** a lock, a condition or a check in the code that is supposed to protect a rule.
- **Assumption:** something the map takes for granted and the code does not enforce.

## From request to report

**1. Is it needed?** The agent asks this for every task. If a few ordinary tests would settle the question, it writes those. If not, or if it is unsure, it gives the tool files and lines, and the tool decides by fixed rules.

**2. Rules and map.** The map comes from the code. The rules come from your words, the documents, the tests and the code together, each with its source. If these contradict each other, that is already a finding.

**3. A check of the map itself.** The map must compile. Each rule has a small allowed example and a small forbidden one, and it must tell them apart. No bugs are searched for yet.

**4. Your ok.** You see the actors, the rules and what will be tried. The agent waits for your answer. One ok covers the whole piece of work, including corrections to the map and the fix. If something on the map gets looser afterwards, the report says so at the top. The ok allows the work to start; it does not prove that the rules are right.

**5. Every order.** The tool visits every state the map can reach and asks all rules everywhere. For each broken rule you get a shortest path. It then repeats the run with each safeguard switched off, each assumption switched off and each size raised by one, to show what the result depends on.

**6. The real code.** The steps of the map are played against your code in a temporary database, including steps the code should refuse, and with requests held halfway so that they overlap. If map and code differ, the map is corrected and all rules are asked again, or a bug has been found. [More](../skills/pathstorm/docs/binding.md)

**7. Confirming.** A possible bug becomes a confirmed one when the old code fails with overlapping requests and works with the same requests one at a time. A third run has to show that the fixed code works with the overlap.

**8. Fixing.** The fix is tried on the map first, because a fix for this kind of bug easily creates another one. Then it goes into the code, the map is updated to the code as written, and everything runs again.

**9. The report.** It closes the work your ok was for. It starts with the result, how it was compared with the code, and what was not checked.

## When a run counts as clean

"No bug path" needs all of these:

- the run reached the end; a stopped, crashed or cut run is partial;
- a rule that is wrong on purpose was caught, which shows that the checking worked;
- every rule raised its alarm on its forbidden example and stayed silent on its allowed one;
- every step changed something at least once, or has a written reason why it cannot;
- no size limit cut paths off unnoticed;
- "is the work stuck?" was a real question on this map.

If one is missing, the result says so and names it.

## What is stored

In your project, in `.pathstorm/`: the rules with their sources, the maps, your ok, and the results of each run. The next task starts from the stored rules, and you are shown only what is new or changed.

## Limits

[What it cannot catch](what-it-cannot-catch.md)
