/** The shapes of docs/CONTRACT.md. Change the document first. Fields marked "extra" are optional additions of the engine. */
export type Ref = { file: string; line: number }

export type MapDoc = {
  schema: 1; id: string; title: string; goal: string; language: string
  /** What a mistake costs. `high`: money, lost data, security or access, anything that cannot be undone. Only a `low` map may be explored as a draft. */
  stakes?: 'low' | 'high'
  actors: { id: string; label: string; kind: 'person' | 'service' | 'job' | 'store' | 'external' }[]
  steps: { id: string; label: string; actor: string; kind: 'normal' | 'fault'; refs: Ref[]; writes?: string[]; offReason?: string; /** The step exists only in the code as it is, or only with the fix. */ only?: 'before' | 'after'
    /** The step belongs to a rescue, an undo or a cleanup. `false`: it only sounds like one. */ repairs?: boolean
    /** On a fault: the steps it cuts short or keeps from happening. */ cuts?: string[]
    /** Why nothing can interrupt this repair. */ cannotBeCut?: string }[]
  rules: {
    id: string; text: string; source: { kind: 'user' | 'doc' | 'test' | 'code'; quote: string; ref?: Ref }[]
    allowed: string[]; forbidden: string[]; when?: string
    /** The same normal use in the order the fix gives it, if the fix changes the order of steps. */
    allowedAfter?: string[]
    /** The damage to a person when the rule breaks: "the customer pays twice". Required by `check`. */
    harm?: string
    /** Why nothing on this map can break the rule. Then `forbidden` is empty, and the rule never counts as passed. */
    cannotBreak?: string
  }[]
  /** Extra: `planned` marks a protection that is not in the code yet, i.e. the fix being tried. */
  safeguards: { id: string; label: string; refs: Ref[]; planned?: boolean }[]
  assumptions: { id: string; text: string }[]
  bounds: { id: string; label: string; value: number; why: string }[]
  willTry: string[]
  notCovered: string[]
  /** Words for the names and values that `show` in map.blood gives; map.blood keeps the ids. */
  fields?: Record<string, { label: string; values?: Record<string, string> }>
}

export type Verdict = 'POSSIBLE_BUG' | 'NO_BUG_PATH' | 'PARTIAL' | 'SAMPLED' | 'UNDECIDED' | 'BROKEN_MAP'
export type Binding = {
  state: 'UNBOUND' | 'BOUND_SEQUENTIAL' | 'BOUND_RACE'; checked: number; total: number
  /** Choices of the agent, listed in the report. */
  calls?: Record<string, string>; when?: string[]; skip?: string[]; notObserved?: string[]
  unmappedWrites?: string[]
}
export type Colour = 'red' | 'green' | 'invalid' | 'unstable'
export type Status = 'possible' | 'confirmed' | 'masked' | 'env-insufficient' | 'map-wrong' | 'rule-wrong' | 'accepted' | 'unknown'
export type StateView = Record<string, string | number | boolean>
export type PathStep = { step: string; actor: string; label: string; state: StateView; changed: string[] }
export type SampleNode = { id: number; depth: number; parent: number | null; step: string | null; bad: string[] }

/** Extra: why a verdict is not NO_BUG_PATH, one entry per gate, with a fixed code a UI can translate. */
export type GateCode =
  | 'map-json' | 'compile' | 'engine-changed' | 'ids-differ' | 'no-start' | 'crash' | 'engine-mismatch' | 'control-not-caught' | 'allowed-example'
  | 'stopped' | 'killed' | 'memory' | 'state-limit'
  | 'step-never-changes' | 'when-never-true' | 'rule-cannot-fail' | 'silent-bound' | 'bound-check-cut' | 'stuck-check-empty' | 'stuck-at-bound'
  | 'fix-refuses-allowed' | 'step-wrong-variant' | 'claim-wrong' | 'claim-unproven'
export type Gate = { code: GateCode; ids: string[]; text: string }

export type Exploration = {
  variant: 'before' | 'after'
  verdict: Verdict; reason?: string
  states: number; edges: number; depth: number; elapsedMs: number
  layers: { depth: number; states: number; bad: number }[]
  sample: { nodes: SampleNode[]; total: number }
  rules: {
    id: string; outcome: 'broken' | 'held' | 'untested'; whenSeen: boolean | null; path?: PathStep[]
    /** Extra: the state the path starts from. */
    start?: StateView
    /** Extra: no variant of this map breaks the rule, so its result says nothing. The reason from map.json. */
    cannotBreak?: string
  }[]
  steps: { id: string; changedState: number }[]
  boundsHit: { id: string; times: number }[]
  stuck: { count: number; path?: PathStep[]; start?: StateView; /** Extra: stuck only because a bound was used up. */ atBound?: number }
  controlRuleCaught: boolean
  /** Extra. */
  gates?: Gate[]
  /** Extra: states that can still move but can never reach a finished state. Null when not computed. */
  recovery?: { hopeless: number; atBound: number; path?: PathStep[]; start?: StateView } | null
  /** Extra: planned safeguards switched on in this variant. */
  fixes?: string[]
  /** Extra: the way to a crash inside the map. */
  crash?: { path: string[]; step: string | null; message: string }
}

type Move = { step: string; actor: string; label: string }
export type AfterFix = {
  /** The steps of the finding's path that are still possible, in order, with their new states. */
  path: PathStep[]
  /** Ids in `sample` of the `after` exploration: the start state, then the state after each step of `path`. A state's
   *  `parent` is where it was reached first, which need not be the state before it here; draw along these ids. */
  nodes?: number[]
  /** The first step that is not possible any more; null when the whole order still runs. */
  refused: Move | null
  /** What the same actor can do at that point. */
  instead: Move[]
  /** The refused step exists only without the fix (`only: "before"`), so this order does not exist any more. */
  replaced?: true
  /** The first step, counted from 0, after which the state is another than it was without the fix, and the names that differ. */
  differs?: { index: number; fields: string[] }
  /** Labels of the planned safeguards without which the order would go on as before. */
  because?: string[]
  /** Rules that break on this same order with the fix. Not empty: the fix moved the bug or did not help. */
  breaks: string[]
}

export type Finding = {
  id: string; ruleId: string; status: Status; harm: string; expected: string; actual: string
  /** One plain sentence: what goes wrong for whom. Written by the agent. */
  summary?: string
  /** Fields the tool filled in itself because nobody has written them yet. Not meant for people; show them only as a stopgap. */
  automatic?: ('actual' | 'expected')[]
  /** The same order of steps on the map with the fix. Missing: there was no such run, or the map ran out of room on the way. */
  afterFix?: AfterFix
  origin: 'map' | 'reading' | 'test' | 'reviewer'; path: PathStep[]; refs: Ref[]
  proof?: { overlappedOld: Colour; serialOld: Colour; overlappedFixed: Colour; verdict?: string; holds?: { before: string; colour: Colour }[]; output: string }
  fix?: { summary: string; diff: string; newlyAllowed: string[]; testedOnMapFirst: boolean }
}

/** What the person decided about a row: do it, knew it already, not needed. */
export type Decision = 'plan' | 'known' | 'no'
export type WorkKind = 'scenarios' | 'debug' | 'design' | 'audit'
export type WorkRow = {
  id: string; /** What the user goes through, one sentence. */ happens: string
  finding?: string; /** Steps of the map; walked on it before they are shown. */ path?: string[]
  story: string[]; often?: string
  known: 'new' | 'known' | 'has-test' | 'unknown'
  status: 'possible' | 'confirmed' | 'found-in-design' | 'idea'
  test?: { state: 'red' | 'green' | 'none'; where?: string }
  advice: string
  /** For an audit: the section it belongs to, and the run it comes from if that is another one. */
  section?: string; run?: string
}
/** The agent's summary of the whole work. In `debug` the title is the symptom. */
export type Work = {
  kind: WorkKind; title: string; rows: WorkRow[]; recommendation?: string; notChecked: string[]
  questions?: string[]; sections?: { id: string; title: string; run?: string }[]
}
/** A row's way as it was really walked on the map. `ends`: nothing can happen after it. */
export type WorkCheck = { side: 'before' | 'after'; start: StateView; path: PathStep[]; breaks: string[]; ends: boolean; nodes?: number[]; afterFix?: AfterFix }
export type WorkRun = {
  /** Explored without the user's ok: nothing from it counts as proven. */ draft?: true
  title: string; before: Verdict | null; after: Verdict | null; binding: Binding; notCovered: string[]
  findings: Record<string, { status: Status; ruleId: string; proof: 'red' | 'fixed' | null }>
}
export type WorkView = {
  /** Names this version of the summary. A decision about an older one is refused. */
  id: string
  work: Work; checks: Record<string, WorkCheck>
  /** Per run: situations to add to its `sample`, so that every way above can be drawn on it. */
  dots: Record<string, { before?: SampleNode[]; after?: SampleNode[] }>
  /** Null: the run is gone. */
  runs: Record<string, WorkRun | null>
  decisions: Record<string, Decision>
}

export type Result = {
  /** Extra: explored without the user's ok. Never clean, never confirmed, never final. */
  draft?: true
  schema: 1; runId: string; /** The engine this run used. */ engine?: { name: 'blood'; version: string }
  map: MapDoc; mapHash: string; startedAt: string; finishedAt: string
  explorations: Exploration[]
  binding: Binding
  /** Extra: `alreadyBroken`, the alarm says nothing because the rule breaks anyway; `noEffect`, the switch changed nothing at all. */
  safeguardTable: { safeguard: string; rule: string; alarm: boolean; alreadyBroken?: boolean; noEffect?: boolean }[]
  assumptionTable: { assumption: string; withoutIt: Verdict; brokenRules: string[]; noEffect?: boolean }[]
  /** Extra: every bound raised by one. `silent`: the map grew although no step ever said it was full. */
  boundTable?: { bound: string; tried: number; verdict: Verdict; brokenRules: string[]; states: number; silent: boolean }[]
  /** Extra: what the fix changed, in both directions. */
  fixDiff?: { newlyAllowed: string[]; newlyRefused: string[] } | null
  findings: Finding[]
  loosened: string[]; pendingDecisions: string[]; notCovered: string[]
  /** Extra: the agent's summary, read from work.json and decisions.json beside the result. */
  work?: WorkView
}

export type PhaseName = 'explore' | 'safeguards' | 'assumptions' | 'bind' | 'prove' | 'fix' | 'recheck' | 'report'
export type RunEvent =
  | { t: 'started'; runId: string; mapHash: string; at: string; /** Extra. */ pid?: number }
  | { t: 'progress'; states: number; edges: number; depth: number; elapsedMs: number; /** Layers that are complete, with exact counts. */ layers?: { depth: number; states: number; bad: number }[] }
  | { t: 'found'; ruleId: string; length: number; /** The steps of the way, a shortest one. */ path?: string[] }
  | { t: 'phase'; name: PhaseName }
  | { t: 'finished'; mapHash: string; at: string }
