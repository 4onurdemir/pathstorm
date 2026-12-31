# What the command line tool must serve

The interface is the folder `dist/ui`. It is static, loads nothing from the internet and only calls the addresses below.

## Files

| Address | File |
|---|---|
| `/` | `dist/ui/index.html` |
| `/app.js`, `/app.css`, `/fonts/*` | the same path under `dist/ui` |

- Listen on `127.0.0.1` only, on a random free port. Refuse any request whose `Host` header is not `127.0.0.1:<port>` or `localhost:<port>`.
- Routes live after `#`, so there is nothing to rewrite.
- Suggested header: `Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'self'`.
- Content types: `.js` `text/javascript`, `.css` `text/css`, `.woff2` `font/woff2`, `.html` `text/html; charset=utf-8`.

## Token

Open `http://127.0.0.1:<port>/?token=<token>#/run/<runId>`. Without `#/run/<runId>` the list of runs opens. The page takes the token out of the address, keeps it for the tab, and sends `Authorization: Bearer <token>` with every `/api` request, the event stream included. Static files need no token. Answer `401` when it is missing or wrong.

## `GET /api/settings`

```ts
{ language: string }              // chosen at installation, for example 'tr'
```

The whole frame of the page uses this language; there is no switch. A language the page has no texts for falls back to English. When a run was written in another language (`map.language`), the page says so in one quiet line and leaves its texts alone. A `404` is accepted: then the language of the run decides, and after it the browser.

## `GET /api/page`

Held open by every page as long as it lives. `event: show` with `data: {runId: string | null, language}` leads the page to that run (`null`: the list) and sets the language. A `404` is accepted and not tried again.

## `GET /api/runs`

```ts
{ runs: RunSummary[] }            // newest first; { runs: [] } when there are none

type RunSummary = {
  runId: string; title: string                       // map.title
  startedAt: string; finishedAt: string | null
  state: 'running' | 'finished' | 'interrupted'
  before: Verdict | null                             // the code as it was found; null unless finished
  after: Verdict | null                              // with the fix, planned or real; null when there was no second search
  binding: Binding | null
  findings: Partial<Record<Status, number>>          // how many findings have each status, e.g. { confirmed: 2, possible: 1 }; {} when none
  fixed: number                                      // how many of the confirmed ones are really fixed, see below
  codeChanged: boolean                               // at least one finding carries a `fix`; false means `after` is only a plan
  states: number | null                              // all explorations of the run together
}
```

`before`, `after`, `findings`, `fixed` and `codeChanged` replace the earlier `verdict`, `confirmed` and `possible`. One verdict cannot be honest here: `after` alone makes an unfixed bug look clean, `before` alone makes a fixed one look open. Send all fields, the page chooses the words. For a run that is not finished send `null` verdicts, `fixed: 0` and `codeChanged: false`, and count the bugs already found as `possible`.

A finding counts as `fixed` only when all of these hold. The report page uses the same rule (`fixState` in `ui/src/judge.ts`; `tally` there builds these fields from a result):
1. `status` is `confirmed` and the finding carries a `fix`.
2. `proof` is `overlappedOld: 'red'`, `serialOld: 'green'`, `overlappedFixed: 'green'`.
3. In the `after` exploration `controlRuleCaught` is true and the rule is `held`. For `ruleId: 'stuck'` the `after` verdict is `NO_BUG_PATH`.

`before` and `after` follow the strict reading under "How the page reads a result".

The list then says, for example: "2 bugs confirmed and fixed", "3 possible bugs, code not changed", "No bug path, not compared with the real code".

`state`:
- `finished`: `result.json` exists.
- `running`: no `result.json`, and the process that writes `events.ndjson` is alive (`started.pid`).
- `interrupted`: no `result.json` and that process is gone. Never list such a run as finished.

The list is fetched again every five seconds while the page is visible.

## `GET /api/runs/:id`

```ts
{ state: 'finished', result: Result }                // result.json, unchanged
{ state: 'running' | 'interrupted', runId: string, startedAt: string, map: MapDoc | null }
```

`404` for an unknown id. Match ids against the folder names in `runs/`; never join the raw value into a path.

A finished run with a summary has it in `result.work`, a draft has `result.draft`; a run that is not finished has `draft: true` beside `state`. `RunSummary` has `draft?` and `work?: {title, kind, rows, decided}`. The shapes are in docs/CONTRACT.md. Without `work` the page opens with the overview as before.

## `POST /api/runs/:id/decisions`

The only address that writes, and all it writes is `decisions.json` of that run.

```ts
{ work: string; row: string; decision: 'plan' | 'known' | 'no' | null }   // null takes a decision back
-> { decisions: Record<string, Decision> }                                // all of them, as stored now
```

- Token, `Host` and `Origin` as everywhere. The type must be `application/json` (else `415`), the length announced and at most 2048 bytes (else `413`), and there are exactly these three fields (else `400`).
- `work` is `result.work.id`, the version the page shows. `409` when the summary was replaced or has no such row; the page then loads the run again. `404` without a run or a summary, `503` while another process holds the lock.
- Every other method and address stays `405`.
- An exported file cannot write; it shows the decisions of that moment.

## `GET /api/runs/:id/events`

`text/event-stream`. Each line of `events.ndjson` becomes one message, from the first line on, then new lines as they are written:

```
id: 41
data: {"t":"progress","states":81920,"edges":310233,"depth":14,"elapsedMs":412}

```

- `id` is the line number from zero. With a `Last-Event-ID` request header, continue after that line.
- When `result.json` has been written, or the run is known to be interrupted, send `event: end` with `data: {}` and close. The page then loads the run again and shows the report. Send `end` only after `result.json` is in place.
- If the connection closes without `end`, the page says so and reconnects after 1.5 seconds.
- `progress` about ten times a second is enough. With `layers` the page draws finished rings exactly; without it the rings are labelled as estimates.

## Single file export

`dist/ui/report.html` holds everything, fonts included. It contains exactly one

```html
<script type="application/json" id="embedded-result">null</script>
```

Replace `null` with the result as JSON (with `others: {runId: Result}` when its summary speaks of more runs), with every `<` written as `\u003c`. Use a replacement function, not a replacement string, because `$` in a diff would be interpreted. The page then never calls `/api`.

## How the page reads a result

- `explorations` with `variant: 'before'` is the main storm; `'after'` is drawn beside it on the same scale.
- Shape of the storm: distance from the middle is `depth`; height and colour are both the number of situations per 360th of a ring, on a log scale; the place around the ring comes from the parent links of the sample.
- A verdict is never shown cleaner than its data: `NO_BUG_PATH` is shown as a broken map without `controlRuleCaught`, and as undecided when no rule held, or with an untested rule (one with an accepted `cannotBreak` is listed apart and never called held) or a step that changed nothing and has no `offReason`.
- "Fixed" follows the rule given under `GET /api/runs`.
- The state before the first step comes from `rules[].start`. Without it the page says it was not recorded.
- A path is lit on the storm by following `sample` from the start, matching `step` ids, to a dot whose `bad` contains the rule (any dot for `stuck`). A finding made only with the planned fix is drawn on the second storm. The sample should therefore always include the shortest path of every broken rule. If it does not, the steps still work and the page says the path is not among the drawn dots.
- `finding.path` holds steps only, each with the state after it. A first entry with an empty `step` is accepted as the start state.

## Plain words

- `map.fields` gives names and values of states their words. Without an entry the raw name is shown.
- `finding.summary` is the sentence shown as title of a bug, in the player, beside the storm and in the opening. Without it the page uses `harm`.
- `finding.actual` is shown as it is, unless `automatic` names it or it is a raw list like `A = Expired, file A = false`. Then the page says which values the last step changed, using `map.fields`.

## The same order after the fix

The second view of a bug reads `finding.afterFix` (docs/CONTRACT.md). It shows the steps that are still possible, then:
- `differs`: the step after which things stand differently, with the values without and with the fix, and `because`;
- `refused`: the step that is not possible any more, with `instead`; with `replaced` it says that the order does not exist any more;
- `breaks`: the fix only moved the bug. This is shown as a broken rule, never as a good end.

Without the field the page says that the rule held in all situations of the fixed map and that the replay was not recorded. The path is drawn along `afterFix.nodes`. Without them the page looks for the order in the parent links of the sample.

## Development

```
npm install && npm run fixtures && npm run build && npm run dev     # http://127.0.0.1:4177
```

`dev/server.mjs` serves the fixtures and any `examples/**/result.json`. `UI_LANGUAGE=tr` sets the language, `EMPTY=1` shows the empty list, `GAP=30` speeds up the live run, `?nowebgl` in the address forces the plain canvas, `/export/<runId>` serves the single file.
