# Writing plan.json

`plan.json` says the sentences of `plan.md` in data, so that a program can try every order. Nothing is compiled.

## From the sentence to the data

| Ask the plan | It is a | Example |
|---|---|---|
| What can be different a moment later, and changes what happens next? | **fact** | the order is open, asked, paid |
| What happens, and who starts it? | **step**, by `Product` if the product does it by itself (a worker, a timer), else by `Others` (a person, another system) | the worker runs; the customer pays |
| What do people or other systems get from the product? | **answer**, with parts | it asks the bank, with a key |
| "If this is so, the product does that" | **entry** in the flow of its criterion | AC2 |
| "Never", "always", "in the end" | **promise**: `Always` or `InTheEnd` | P3 |
| What must a promise remember that the product does not know? | **note** | how often the money was taken |

```json
{
  "name": "paying", "doc": "plan.md",
  "types": {
    "facts":   { "order": { "values": ["Open", "Asked", "Paid"], "start": "Open" } },
    "notes":   { "taken": { "values": ["Never", "Once", "Twice"], "start": "Never" } },
    "answers": { "Nothing": {}, "BankAsked": { "with_key": [false, true] } }
  },
  "dies":  { "forgets": [] },
  "steps": [{ "name": "WorkerRuns", "by": "Product", "answers": ["BankAsked"], "source": { "number": "AC2", "line": 4 } }],
  "flows": [{ "criterion": "AC2", "promises": ["P3"], "entries": [
    { "step": "WorkerRuns", "status": { "order": "Asked" }, "response": { "BankAsked": { "with_key": true } }, "next": { "order": "Paid" }, "source": { "number": "AC2", "line": 4 } } ] }],
  "others": [], "notes": [],
  "promises": [{ "promise": "P3", "when": "Always", "never": { "taken": "Twice" }, "source": { "number": "P3", "line": 9 } }],
  "words": { "WorkerRuns": "the worker runs", "taken": "money taken" }
}
```

The example is cut short, so it gets HOLE: no step leads to `Asked`, and no entry says what the worker does with an open or a paid order. `pathstorm plan --init` writes the whole of it, with the bank as a fact of its own. "Nobody would notice if AC2 were missing" means that a promise is missing, such as "in the end no payment is asked for and unpaid".

- **`status`**: when the entry applies. A value, a list of values, `{ "not": ... }`, or `{ "as": "other" }` (the same as another fact now).
- **`next`**: what changes. A value, `{ "as": "other" }`, or `{ "after": "taken" }` (the value after the present one). In notes also `{ "said": "part" }`.
- **Every situation needs an entry**, also "nothing happens" (an entry without `response` and `next`). That is how the tool finds what the plan forgot. Do not fill holes with "nothing happens" to make them go away; ask whether that is what the plan says.
- **`others`**: changes outside the product without a criterion of their own. On a step of the product: what follows outside from its answer, such as a bank that remembers the key. Name what goes out as the answer of that step. The tool dies between the two either way.
- **`dies`**: `forgets` lists the facts that live only in memory. Rows, files and what others know are not forgotten. `{ "cannot": "reason" }` only if the process really cannot stop halfway.
- **An answer and a write in one entry** are two moments. The tool dies in between, both ways round. `"first": "answer"` or `"write"` says which one the code does first; `"together": "reason"` says that nothing can come in between, for example one database transaction without anybody outside.
- **`source`**: the number and the line in `plan.md`. The tool checks both. Each sentence begins with a number of its own (`- **AC5** ...`), and no number begins two sentences. The result lists the numbers it saw; compare that list with the plan.
- **`words`**: names for people, in the user's language. Results are read by the user.

## Several that do the same

Two requests, three workers, two open screens: write them once.

```json
"parties": { "request": ["first", "second"] },
"types": { "facts": { "request.work": { "values": ["None", "Asks"], "start": "None" }, "paid": { "values": [false, true], "start": false } }, "...": {} },
"steps": [{ "name": "request.Pays", "by": "Product", "answers": ["BankAsked"], "source": { "number": "AC2", "line": 4 } }],
"...": "and in a flow:",
"entries": [{ "step": "request.Pays", "status": { "request.work": "Asks", "every other request.work": "None" }, "response": "BankAsked", "next": { "request.work": "None", "paid": true }, "source": { "number": "AC2", "line": 4 } }]
```

- **Where `request.` stands in a part of the file, that part is there once for each request.** In the results they are `first.Pays` and `first.work`.
- To look at the others: `every request.work`, `every other request.work`, `some request.work`, `some other request.work`. "some" finds the first one in the list, and `that request.work` in `next` is the same one. `first.work` means this one only.
- One of them as a value, such as the holder of a lock: `"lock": { "values": ["free", { "every": "request" }], "start": "free" }`, and then `{ "lock": { "who": "request" } }`.
- **Who dies?** `"dies": { "forgets": [] }` is one process for all. `"dies": { "each": { "request": ["request.work"] } }` lets each request die alone and forget its own work. Use it if they run in processes of their own. `follow` can't play that yet.
- In `words`, name each member, and write `{request}` where the name belongs: `"first": "the first request", "request.Pays": "{request} pays"`.

Two are enough for nearly every bug. Take a third one only if a limit or a lock counts them; each one multiplies the situations. A design with several parties needs no separate map: a plan goes through 20000 situations in under a second. `pathstorm example` writes one, with the bug and repaired.

## Questions before you trust HOLDS

- For each step that takes time: what can happen before it is done? Then the time in between is a value, and the end is a step of its own.
- Who else writes the same data: another page, a job, an admin, an import, an old version? Each one is a step.
- What if the same thing comes twice, at once or much later? What if the answer comes after the cancel?
- What is given up after the last try, and who hears of it?
- For each promise: does it look at what people get, or only at what the product believes?
- `--long` lists wrong answers that people would notice and that no promise forbids. Would one of them do harm? Then a promise is missing.
