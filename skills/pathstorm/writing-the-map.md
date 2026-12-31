# Writing the map

A map is two files in `.pathstorm/maps/<id>/`: `map.json` (names, rules, sources, lines) and `map.blood` (the behavior). Copy the template with `new` and change it. Do not start from an empty file. The language and the parts of the file are described in [docs/authoring.md](../../docs/authoring.md); use only what is shown there.

## Look it up, never guess

The map language is Blood. It is young and changes weekly, so what you remember may be wrong. Never invent a function name, and never carry one over from another language. When you are unsure, look in this order:

1. **[docs/authoring.md](../../docs/authoring.md) and the template.** Most maps need nothing else.
2. **The guide inside the installed engine.** It matches the version in use and works offline:

   ```sh
   pathstorm blood guide list         # the topics
   pathstorm blood guide language     # also useful: traps, ownership, std
   pathstorm blood show Vec.push kit.step --sig
   ```

   `show` prints the exact signature, also of the `kit` names in the template. "Not found" means the name does not exist. Do not use it.
3. **The source at the same version:** `https://github.com/anomalyco/blood/tree/v<version>`, with the installed version that `pathstorm doctor` shows. Not the main branch; it may describe another version.
4. **The compiler.** Run `check` early and after small changes. Read the first error, look the name up, then change. Do not change things at random until it passes.

Do not install Blood on the user's system and do not ask the user to.

If the same point fails again and again, make the **data types** simpler: small numbers, yes/no values and plain enums instead of lists and nested types. Keep every step and every rule.

## Language

`new` writes the chosen language into `map.json`. Replace **all** texts of the template in that language, not only the ones you notice: title, goal, labels, rules, harm, `when`, `offReason`, `why`, assumptions, `willTry`, `notCovered` and `fields`. Quotes in `source` stay as they were written. Ids, field names in `map.blood` and the code stay English.

## What a mistake costs

`"stakes": "low"` or `"high"` in `map.json`, by [section 5 of the skill](SKILL.md#5-one-message-then-wait). A draft needs it. If `check` asks whether "low" is right, answer from the harm in your rules.

## Order of work

1. List the actors: requests, users, workers, scheduled jobs, outside services. Two copies of the same request are two actors.
2. List what is stored: rows, files, counters, queue messages, plus where each actor stands in its own code. Leave out what no rule and no decision looks at.
3. Write the steps, one per place where somebody else can come in between.
   If the map will be compared with the real code: one start state, and a step of its own for every request that does it (`a_send`, `b_send`), also when one request does it twice (`a_send_1`, `a_send_2`). Changing this after the user agreed costs a new round.
4. Write the faults ([faults.md](faults.md)) as steps too.
5. Give safeguards, assumptions and bounds a switch with a name.
6. Write the rules and their two examples.
7. Write what "finished" means, so that stuck work is noticed.
8. Run `check` after every few steps, not once at the end.

Write all labels in the user's language. Ids stay short and in plain letters.

## Where one step ends

Reading, deciding and writing are three things. Join them only if **all** of these hold:

- everybody who touches the data uses the same safeguard;
- the safeguard cannot be lost halfway (expired lock, broken connection);
- a crash cannot leave half of it behind;
- there is no outside call in between.

A database transaction is not automatically one step. It depends on what the decision was read from and on the isolation level. If you are unsure, split. A split that was not needed costs some states; a wrong join hides the bug.

"Not found" and "could not read" are two different steps if the code goes on differently, and also if it wrongly goes on the same way.

## Steps

- Write what the code does, also when it is wrong. Never add a check the code does not have.
- Never write the expected result as a condition of a step. That makes the rule true by construction.
- Do not assume speed. "This finishes before that" needs a line of code that enforces it.
- A step that is refused changes nothing. A bound that is full says so, as the template shows, so the tool can count it.
- A step that cannot happen on purpose gets an `offReason`.

## Rules

- A rule looks at results: money, rows, files, what the user was told. It does not look at the safeguard, and it does not repeat an `if` from the code.
- "If X then Y" needs its X to happen at least once. Fill in `when`.
- Read an important rule in two ways: at once or in the end, at most one or exactly one. If the sources do not decide, choose the reading that protects the user more and make it the one "I assumed" line of the message.
- Ask both kinds: nothing bad happens, and work does not get stuck.

## Examples of a rule

- `allowed`: a short list of steps after which the rule stays silent.
- `forbidden`: a short list of steps that breaks the rule. It is usually possible only with a safeguard off. The tool tries that by itself.
- Forbidden example cannot be played: the map is missing a step, or a condition is hidden inside a step without a name.
- The code really cannot break this rule: do not bend the map or the example until it can. If no order of steps can break it, whatever is switched off, write `"cannotBreak": "<why>"` and `"forbidden": []` for this rule. At least one rule must be able to fail.
- Alarm on the allowed example: the rule is too strict or the example is wrong. Go back to the source, not to the code.

## Assumptions

Everything you believe and the code does not enforce gets a name: "nobody edits this row by hand", "the payment service never answers twice". The tool switches each one off and shows what then breaks. An assumption buried in a step cannot be seen by anybody.

## Too big?

One map, one scenario, but all rules that concern it. If you split, make one more small map for the data the parts share (a balance, a lock, a version number), or list under `notCovered` that the combination was not tried. Do not leave a background job out because it is inconvenient.
