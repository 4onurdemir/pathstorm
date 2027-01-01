# Writing the driver for follow

The driver lets the tool play the steps of the plan on the real code. The tool compares and kills; the driver only does and looks.

```sh
pathstorm follow --init node      # or php, python: driver and follow.json
pathstorm follow follow.json --only rc7c803f664   # one way; its name stands in the result
pathstorm follow follow.json
```

`follow.json`: `plan`, `command` (starts the driver), `code` (the files that do the work), `root` (the folder of the project, for example `"../../.."`, if the settings are not in it: `command` and `code` count from there), and `broken`: a commit or folder with code that is known to be wrong, on which the exam must turn red. Give one whenever there is one (the code before a repair), and for money make one: a copy with the one line turned round that your plan is about. It is written like this: `"broken": {"code": "HEAD~1", "carry": ["driver.mjs"]}`; `carry` puts files of today over it, the driver and installed packages. Without `broken` the tool takes lines out of the code in a copy of the project, and if the exam misses none of them, or cannot run in the copy, the result is UNKNOWN.

One JSON object per line. The tool writes, the driver answers with the same `id`:

| `do` | The driver | Answers |
|---|---|---|
| `start` | empties its throwaway store, goes to the start of the plan | `status` |
| `step` | does this step with the real code | `answer`, `status` |
| `step` with `stop` | goes only so far, then holds still for ever | `stopped` |
| `resume` | is a new process after a death: opens the store as it is, repairs nothing | `status` |

`status` is `{ "facts": {...}, "notes": {...} }`, with every name of the plan.

- **Call the real code.** The driver must not know the plan. If it works out what should happen, it proves nothing. In a copy of the project the tool takes the code away and expects the exam to fail; your own files are never written to.
- **Read `status` from where the truth is**: the database with a connection of its own, the files, the stand-in of the bank. Never from a variable the driver set itself.
- **Stand-ins only for what is outside** (bank, mail, other companies). They are as strict as the real thing: a bank that does not know a key takes the money again. They keep what they know in a file under `PATHSTORM_TMP`, because a bank does not forget when your process dies.
- **How to stop halfway without touching the code:** the code calls the stand-in, and the stand-in does not come back. `after-answer`: it did its work, and the code has not heard of it yet. `after-write`: the write is done, the call has not gone out.
- **Two at once:** let one call wait inside the stand-in while the next one begins.
- **Never the real database, the real mail or the real payment service.** A throwaway schema or a file.
- If a step of the plan has no place in the code, one of them is wrong. Do not invent an answer.
- `notCompared` and `notPlayed` need a reason and stay visible in the result; with `notPlayed` the word is never SAME.
