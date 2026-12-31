# Internal contract

Shared by the engine, CLI, MCP server, skill, report and UI. Change it here first, then in code.
The product name is a working name: read it from `src/product.ts` (`name`, `bin`, `dir`), never hard-code it in UI text.

## Principles
- The agent writes, the tool judges. No model is called by the tool. No account, no telemetry, no network at run time.
- No single green tick. A partial, crashed or interrupted run can never read as clean.
- Every number shown comes from a real run. Sampled or aggregated data says so.

## Words shown to users
map, actor, step, rule, explore paths, possible bug, confirmed bug, safeguard
(TR: harita, taraf, adım, kural, yolları denemek, olası hata, kanıtlanmış hata, önlem)

## Stack
Node >= 22, TypeScript, ESM, built to plain JS in `dist/`. As few runtime dependencies as possible.
Engine: Blood `verify`, behind `src/engine/`. `engine/engine.json` is the only place that names its version, packages, hashes and lock; `scripts/engine-bump.mjs` changes it. A newer, valid manifest in the tool's cache, or the one named by `PATHSTORM_ENGINE_MANIFEST`, takes its place (`src/engine/version.ts`). UI: static bundle in `dist/ui`, served by the CLI on 127.0.0.1 with a random port and token.

## In the user's project
```
.pathstorm/
  settings.json              {language}, only if this project differs from the user's own choice
  rules.json                 stored rules, sources, allowed/forbidden examples
  maps/<mapId>/map.json      description (below)
  maps/<mapId>/map.blood     the map itself
  maps/<mapId>/approval.json {mapHash, userReply, at, ...}
  runs/<runId>/events.ndjson live progress, append only
  runs/<runId>/result.json   written once, at the end
```
`mapHash` = sha256 over map.json and map.blood.

**The ok belongs to one piece of work.** `approve` keeps a copy of the map the user said ok to (`maps/<mapId>/approved/<hash>/`): the baseline. After it the agent may correct and extend the map and model the fix; `explore` goes on, says in one line that the map changed, and the report lists the differences. A new ok is needed for another map or goal, for a changed user wish (a new `propose` waits for its answer), and for a changed map after `report --final` closed the work. Without any ok, or with an altered baseline, `explore` refuses.
Loosening is computed against the FIRST ok of a piece of work and stays at the top of the report until `--final`; a later ok marks a rule "shown to the user" only if its message displayed that rule. An ok answers one message: with several messages out, `approve` wants `--message <name>`. A command never guesses a run: writing needs the run id as soon as there are two runs, reading as soon as the runs are of two maps. Explore, bind and check work on one frozen reading of the map; `agreed.json` is there before the run begins. A removed rule, or one whose code changed, is asked again in the form the user agreed to; the worse answer decides, and a form that cannot run is `untested`, which rules out `NO_BUG_PATH`.
`approval.json` also holds `relayedBy?`, `first` (the map of the first ok of this work), `seen` (rules a later message displayed, with the map they were shown in) and `closed?: {at, runId, mapHash}`. Beside `result.json`, which is never changed, a run folder can hold `context.json` (the reply, the changes), `agreed.json` (rules in their agreed form), `binding.json` (with `took`: milliseconds per part), `quick.json` (a quick look, state `QUICK_LOOK_ONLY`; no comparison, never merged into the report), `proofs/<findingId>.json` and `words.json` (the agent's words). `report --json`, the interface and the exported page show all of it merged; read results through them.

**Drafts.** `explore --draft` needs no ok. Refused (exit 3): `stakes` is `high`; a copy of this map that was explored, proposed or refused before was `high`; a message about the map waits for its answer. Refused (exit 2): no `stakes`. `context.json` then has `draft:true` and no `approval`. Read through `loadRun`, a draft has `result.draft`, "DRAFT:" before its title, and `UNDECIDED` in place of `NO_BUG_PATH`, so its exit code is never 0; bindings and proofs beside it are ignored. `bind`, `prove` and `report --final` refuse it and `bind` does not see it. `scenarios`, `questions`, `tests` and `testcheck` accept a draft of exactly this map and give `draft:true`; every scenario says it in `why`. Its bad paths are not stored in `rules.json`. The tool cannot know whether `low` is true: `check` lists the words of money, loss or access it found (`heavyWords`). A copy under another name is not noticed.

## map.json
```ts
type Ref = { file: string; line: number }
type MapDoc = {
  schema: 1; id: string; title: string; goal: string; language: string   // language of all labels
  stakes?: 'low'|'high'                                    // high: money, lost data, security, access, not to be undone; a draft needs low
  actors:     { id: string; label: string; kind: 'person'|'service'|'job'|'store'|'external' }[]
  steps:      { id: string; label: string; actor: string; kind: 'normal'|'fault'; refs: Ref[]; writes?: string[]; offReason?: string; only?: 'before'|'after'; repairs?: boolean; cuts?: string[]; cannotBeCut?: string }[]   // only: exists only without, or only with the fix
  rules:      { id: string; text: string; source: { kind: 'user'|'doc'|'test'|'code'; quote: string; ref?: Ref }[]
                allowed: string[]; forbidden: string[]     // step ids, one short example each
                when?: string                              // condition that must occur at least once
                harm?: string                              // damage to a person, required by `check`
                allowedAfter?: string[]                    // `allowed` in the order the fix gives it; same steps, except `only` ones
                cannotBreak?: string }[]                   // why nothing on this map can break it; then forbidden is []
  safeguards: { id: string; label: string; refs: Ref[]; planned?: boolean }[]   // planned: the fix, off 'before', on 'after'
  assumptions:{ id: string; text: string }[]
  bounds:     { id: string; label: string; value: number; why: string }[]
  willTry:    string[]                                     // plain words for the "tamam" message
  notCovered: string[]
  fields?: Record<string, { label: string; values?: Record<string,string> }>   // words for the names and values of `show`
}
```
`language` is the one the user chose at setup; `check` refuses another. Every text is in it, ids are English.

## events.ndjson, one object per line
`{t:'started',runId,mapHash,at,pid?}` · `{t:'progress',states,edges,depth,elapsedMs,layers?}` (`layers`: only complete ones, exact counts) · `{t:'found',ruleId,length,path?}` ·
`{t:'phase',name}` with name in `explore|safeguards|assumptions|bind|prove|fix|recheck|report` · `{t:'finished',mapHash,at}`.
No `finished` line means the run is partial.

## result.json
```ts
type Verdict = 'POSSIBLE_BUG'|'NO_BUG_PATH'|'PARTIAL'|'SAMPLED'|'UNDECIDED'|'BROKEN_MAP'
type Binding = { state: 'UNBOUND'|'BOUND_SEQUENTIAL'|'BOUND_RACE'; checked: number; total: number   // always shown together
                 calls?: Record<string,string>; when?: string[]; skip?: string[]; notObserved?: string[]   // choices of the agent; listed in the report
                 unmappedWrites?: string[] }                          // BOUND_RACE only when the race also fits the map
type Status  = 'possible'|'confirmed'|'masked'|'env-insufficient'|'map-wrong'|'rule-wrong'|'accepted'|'unknown'
type Colour = 'red'|'green'|'invalid'|'unstable'
type Exploration = {
  variant: 'before'|'after'
  verdict: Verdict; reason?: string
  states: number; edges: number; depth: number; elapsedMs: number
  layers: { depth: number; states: number; bad: number }[]           // exact, every state counted once
  sample: { nodes: { id: number; depth: number; parent: number|null; step: string|null; bad: string[] }[]
            total: number }                                           // real states and real parent links; capped
  rules:  { id: string; outcome: 'broken'|'held'|'untested'; whenSeen: boolean|null; path?: PathStep[]; start?: State; cannotBreak?: string }[]   // cannotBreak: outcome 'untested', listed apart, never counted as held. start: the state the path begins in
  steps:  { id: string; changedState: number }[]                     // 0 blocks NO_BUG_PATH
  boundsHit: { id: string; times: number }[]
  stuck: { count: number; path?: PathStep[]; start?: State; atBound?: number }       // atBound: only a full bound is in the way
  recovery?: { hopeless: number; atBound: number; path?: PathStep[]; start?: State } | null   // can move, can never finish
  gates?: { code: string; ids: string[]; text: string }[]            // why it is not NO_BUG_PATH; codes in src/contract.ts
  fixes?: string[]                                                   // planned safeguards that are on
  crash?: { path: string[]; step: string|null; message: string }     // the way to a crash inside the map
  controlRuleCaught: boolean                                          // false invalidates the run
}
type State = Record<string,string|number|boolean>
type PathStep = { step: string; actor: string; label: string; state: State; changed: string[] }
type Result = {
  schema: 1; runId: string; engine?: { name: 'blood'; version: string }; map: MapDoc; mapHash: string; startedAt: string; finishedAt: string
  explorations: Exploration[]                                         // 'before' and, after a fix, 'after'
  binding: Binding
  safeguardTable: { safeguard: string; rule: string; alarm: boolean; alreadyBroken?: boolean; noEffect?: boolean }[]   // rule 'stuck': work gets stuck without it
  assumptionTable: { assumption: string; withoutIt: Verdict; brokenRules: string[]; noEffect?: boolean }[]
  boundTable?: { bound: string; tried: number; verdict: Verdict; brokenRules: string[]; states: number; silent: boolean }[]   // every bound one larger
  fixDiff?: { newlyAllowed: string[]; newlyRefused: string[] } | null
  findings: { id: string; ruleId: string; status: Status; harm: string; expected: string; actual: string
              summary?: string                       // one plain sentence: what goes wrong for whom; `report --final` asks for it
              afterFix?: { path: PathStep[]                          // the same order on the map with the fix, as far as it goes, really walked
                           nodes?: number[]                          // ids in the `after` sample: start, then after each step; draw along these, not along `parent`
                           refused: Move|null; instead: Move[]       // Move = {step, actor, label}; null: the whole order still runs
                           replaced?: true                           // the refused step is `only: before`: this order does not exist any more
                           differs?: {index: number; fields: string[] }   // first step (from 0) after which the state is another
                           because?: string[]                        // labels of the planned safeguards that make the difference
                           breaks: string[] }                        // rules this same order breaks with the fix
              automatic?: ('actual'|'expected')[]    // filled in by the tool, not for people; gone once the agent wrote them
              origin: 'map'|'reading'|'test'|'reviewer'; path: PathStep[]; refs: Ref[]
              proof?: { overlappedOld: Colour; serialOld: Colour; overlappedFixed: Colour; verdict?: string; holds?: { before: string; colour: Colour }[]; output: string }
              fix?: { summary: string; diff: string; newlyAllowed: string[]; testedOnMapFirst: boolean } }[]
  loosened: string[]; pendingDecisions: string[]; notCovered: string[]
}
```
`NO_BUG_PATH` needs all of: exploration finished, control rule caught, every rule held and tested (a rule with a confirmed `cannotBreak` is listed apart; at least one other rule must be able to fail), every step changed state or has `offReason`, no bound hit silently, stuck check meaningful.

## transitions.ndjson (engine export, read by bind)
`{type:'head',schema:1,mapHash,start,steps,hidden}` · `{from,step,accepted,to}` per line, refused lines repeat `from`, `bound:id` marks the edge of the map and is not replayed, an accepted line may carry `breaks:[rule]` and `when:[rule]` for the state `to`, and `done:true` if no work is open there (the head has `done` for the start); read by `scenarios` · `{type:'end',transitions}`.

## Orders in short (`scenarios --json`, `--format brief`, the default)
`{map,mapHash,breaks:[{rule,order:[step],leaves:State}],without:[{missing:guard,rule,order,leaves}],undecided?:[{order}],more:{breaks,without,undecided},harmless:[guard],unexamined:[{id,reason}],neverPossible:[step],notCovered:[text]}`
For the agent. `leaves` is what `show` gives at the end and did not give at the start, for `without` on the map with that protection off. At most `--count` (10) in each part, every rule in turn, the shortest first; `more` says how many were left out. With `--rule` there is no `undecided`. The formats below are asked for with `--format`.

## Test scenarios (`scenarios --format json`, one JSON object per line)
`{id,title,layers:['order'],steps:[{step,actor,text,result:'accepted'|'refused'}],values:[],expected:[{text,from:'rule'|'decision-needed',rule?}],why,severity:'high'|'medium'|'low',covers:[target],guards?:[id]}`
What to expect comes from the rules. What the map does today is never given as a rule: where no rule speaks, `from` is `decision-needed`. `result` is what the map, with every protection in place, does with the step today.
A target is up to one, two or three steps in a row (`a>b`, by `--level`), a last step that has just stopped being possible (`a>!b`), or steps that end by breaking a rule (`a>b#rule`).
`guards` names the safeguards and assumptions a scenario tests. Switched off alone, each of them lets exactly these steps break the rules under `expected`; with all of them on, the steps marked `refused` do not happen, and `expected` says in words which steps must not happen or must have no effect. Such a scenario is always `high`; its targets are `~guard#rule`. `rule: "stuck"` is the rule no map writes down: work that was started can always be finished.
With `--json`, `coverage.guards` holds `{targets,covered,missing,harmless,unexamined:[{id,reason}]}`; `harmless`: without it no further rule breaks, so no scenario can show that it is missing.
`start?:{text,before:'a > b'}` tells the ordinary first steps in one sentence; `steps` still has them all, the table, CSV and Gherkin show the sentence instead. `tests?` names the protections of `guards` in words.

## Test recipes (`tests --json`) and the check of a test (`testcheck --json`)
`{map,mapHash,recipes:[recipe],others}`, recipe: `{schema:1,map,mapHash,id,title,lang,rules:[{id,text,harm}],expect:'red'|'green',checks:[text],start:[shown],steps:[{n,step,actor,text,kind:'normal'|'fault',planned:'accepted'|'refused',request?,refs:[Ref],changes:[shown]}],requestsFrom:'settings'|'actors',overlaps:[{request,after,meanwhile:[n],then,point?,refs}],alone:[[n]],end:{today:[shown],repaired:[shown]|null},hold:[text],markers:[{line,when}],counts:[text],mistakes:[text]}`, shown: `{name,label,value,text}`. `expect` is about the code the map describes. All recipes of the last call are kept in `runs/recipes.<map>.json`; `testcheck` reads them there and refuses them once the map has changed.
Lines a test gives, to the file in `PATHSTORM_EVIDENCE` or each on a line of its own: `PATHSTORM <id> started`, `PATHSTORM <id> overlap`, `PATHSTORM <id> waited`, `PATHSTORM <id> rule <rule> broken|holds`. `PATHSTORM_ORDER` is `overlap` or `alone`.
`testcheck`: `{map,mapHash,id,kind,why?,old:side,alone?:side,fixed?:side,good}`, side: `{kind,why?,runs,output}`, kind: `right-reason|other-reason|not-built|unstable|green|uncertain`. `alone` is only run after `old` was `right-reason` and if requests overlap.
`tests --run --json`: `{map,mapHash,results:[{id,title,outcome:'passed'|'failed'|'uncertain'|'not-built',rules?,at?,step?,reason?,overlaps:[{request,heldAt,meanwhile}],oneAtATime?,evidence,runs}]}`.

## Open questions (`questions --json`)
`{map,mapHash,questions:[{id,kind:'assumption'|'no-rule',about,question,rules:[id],harm:[text],order:[{step,actor,text}],options:[text]}],total,left,technical:[{step,order:[step]}],unexamined:[{id,reason}],notCovered:[text],note:[text]}`
Made from the scenarios: assumptions without which a rule breaks, ordered by how many rules break and then by the shorter order, then moments where `expected` is `decision-needed`. `options` holds only what the map itself was tried with. Without `--count` there are at most 7 questions; `left` says how many more. `technical`: open moments of the program itself or repeats inside an outside service. A `notCovered` line is free text, so no question is made from it.

## Summary of the work (`report <run> --work <file>`)
`{kind:'scenarios'|'debug'|'design'|'audit',title,rows:[{id,happens,finding?,path?:[step],story:[text],often?,known:'new'|'known'|'has-test'|'unknown',status:'possible'|'confirmed'|'found-in-design'|'idea',test?:{state:'red'|'green'|'none',where?},advice,section?,run?}],recommendation?,notChecked:[text],questions?:[text],sections?:[{id,title,run?}]}`
Written by the agent, checked by the tool, stored as `work.json` beside the result. In `debug` the title is the symptom. A row belongs to its `run`, else to the run of its section, else to the run of the command; all of them must be finished. `path`, or else the path of `finding`, is walked on the map of that run as it is, and with the fix only if it is refused there; a refused step refuses the summary. A row with neither is kept and shown as not tried on the map. `confirmed` needs a finding that `prove` confirmed or a red test with `where`, and is impossible in a draft. `red`, `green` and `known` are the agent's word; the page says so for tests.
Read through `report --json`, the page and the exported file it is `result.work`: `{id,work,checks:{row:{side,start,path,breaks,ends,nodes?,afterFix?}},dots:{run:{before?,after?}},runs:{run:{title,draft?,before,after,binding,notCovered,findings}|null},decisions}`. `dots` are situations to add to the `sample` of that run, so that every way can be drawn; they are left out above a million states. `null`: the run is gone.
`decisions.json` holds only `{"<row id>":"plan"|"known"|"no"}`, the user's own. A new summary keeps the decisions whose row still has the same `happens` and names the others.

## Local server, besides `/api/runs`
`POST /api/runs/<runId>/decisions` `{work,row,decision}` -> `{decisions}` is the only address that writes (ui/server-contract.md).
`GET /api/settings` -> `{language}`: the chosen language, also one the tool has no sentences in.
`GET /api/page`: `text/event-stream` that every open page holds from its start to its end. `event: show`, `data: {runId: string|null, language}` asks the page to go to that run (null: the list). Without this line `open` cannot know that a window is there and opens another.
`GET /api/show/<runId>` is for the `open` command: sends that event and answers `{windows}`.
`GET /api/pages` -> `{pages}`: how many pages have really called. `open` says "opened" only after this is above 0; a browser that starts and dies never calls. `GET /api/expect` and `/api/expect/none`: a window is on its way, or is not any more.

## CLI
`setup` `language` `example` `doctor` `selftest` `needed` `new` `check` `propose` `approve` `explore` `scenarios` `questions` `tests` `testcheck` `bind` `prove` `report` `open` `mcp`. All take `--json`. MCP tools mirror them.
