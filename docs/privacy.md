# Privacy

The tool works on your machine. It has no account and no telemetry, calls no AI model, and sends your code, maps and results nowhere.

## Network

- **Installing the engine** downloads one archive from GitHub (`github.com/anomalyco/blood`), which sees your IP address like for any download. To avoid it, set `PATHSTORM_ENGINE_ARCHIVE` to a copy you already have; it must match the same SHA-256.
- **Exploring, judging and reporting** need no network.
- **`example --proof`** downloads the npm package `mysql2` into a temporary folder, only after a yes.
- **The local page** listens on `127.0.0.1` only, on a random port and with a random token.
- **Comparing with real code** runs your project's code. If that code calls other services, those calls happen. Use fakes and a temporary database.

Your coding agent is a separate program. What it reads, including maps and results, may go to its model provider under that provider's terms.

## Files

The program of 0.5 keeps its results and pages in `.pathstorm/results` of your project, and a copy of your code in the temporary folder of the system while `follow` and `holds` run. It opens no port: a page is one file. The rest of this table is about the older tool.

| Where | What |
|---|---|
| `.pathstorm/` in your project | Rules, maps, your ok with the words you replied, progress and results |
| `~/.cache/pathstorm`, or under `XDG_CACHE_HOME`, or `PATHSTORM_CACHE` | The engine and its build cache |
| `~/.local/state/pathstorm` | The language you chose, and what `setup` needs to undo itself |
| The system's temporary folder | Copies of your code and temporary database servers while a comparison or proof runs; removed at the end, but a crash can leave them behind |

Delete any of these when you like. Deleting `.pathstorm/` also deletes your stored rules.

## Before you share

Maps, results and reports describe your code. They can hold file names, line numbers, quotes from your documents, your own replies, code changes, values from your test database and the output of failing tests. The tool does not remove secrets or personal data from them. Read a report before you send it, and decide whether `.pathstorm/runs/` belongs in your repository. Use made-up data in tests.
