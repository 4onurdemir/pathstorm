const n = (v: number) => v.toLocaleString('en-US')
const s = (v: number, one: string, many = one + 's') => `${n(v)} ${v === 1 ? one : many}`

const en = {
  code: 'en', n, written: (language: string) => `This run was written in ${language}.`, yes: 'yes', no: 'no',
  nav: { overview: 'Overview', bugs: 'Bugs', rules: 'Rules', changes: 'Code changes', unchecked: 'Not checked', map: 'Map', runs: 'All runs', search: 'Search', main: 'Run sections' },
  opening: {
    replay: (t: string) => `Replay of a finished search. The real one took ${t}.`,
    reached: 'different situations reached', skip: 'Skip', skipHint: 'Any key or click skips',
    shortest: (k: number) => `The shortest order of events that leads there: ${s(k, 'step')}`,
    again: 'The fixed map, searched again', againPlanned: 'The map with the planned fix',
    tried: (v: string) => `${v} steps tried`,
  },
  hands: {
    group: 'Move around the storm', nearer: 'Nearer', farther: 'Farther', reset: 'Back to the first view', bigger: 'Fill the window', smaller: 'Back beside the text',
    mouse: 'Drag to turn it. Scroll to come nearer. Drag with the right button to move.', touch: 'Swipe sideways to turn it. Use two fingers to come nearer or to move.',
    keys: 'W, A, S and D turn it, plus and minus zoom, Shift with W, A, S or D moves it, R goes back to the first view',
  },
  situation: { title: 'One situation', close: 'Close', fine: 'No rule is broken here.', how: 'How one gets here', more: 'Click for the whole story' },
  plate: {
    shape: 'Farther out: more steps taken. Higher and brighter: more different situations.', shapeFlat: 'Farther out: more steps taken. Brighter: more different situations.',
    before: 'Before the fix', after: 'After the fix', planned: 'With the planned fix', both: 'Side by side', only: 'The search', show: 'Which search to show',
    situations: (v: number) => s(v, 'situation'), broke: (v: number) => v ? `${n(v)} break a rule` : 'none breaks a rule', stopped: 'nothing known past the dashed line',
    brokenNote: 'not usable',
    replay: 'Play again', few: 'Few situations', many: 'many', exact: 'Exact numbers', exactHelp: 'Each ring is cut into 360 equal slices. The numbers say how many situations fall in one slice.', hot: 'Breaks a rule', rings: 'There is one thin ring every five steps.',
    honest: (shown: string, total: string) => `The colours come from the exact count on each ring. The dots and lines are ${shown} real situations out of ${total}.`,
    tip: (d: number) => (d === 0 ? 'The start. Nothing has happened yet.' : `${s(d, 'step')} from the start`),
    tipLast: 'Last step', tipBreaks: 'Breaks', canvas: (what: string) => `Storm picture of the search: ${what}`,
    notInSample: 'This path is not among the drawn dots. The steps are complete.',
  },
  headline: {
    fixed: (k: number) => k === 1 ? 'One bug confirmed in the real code, and fixed.' : `${n(k)} bugs confirmed in the real code, and fixed.`,
    someFixed: (k: number, f: number) => `${s(k, 'bug')} confirmed in the real code. ${n(f)} fixed so far.`,
    confirmed: (k: number) => k === 1 ? 'One bug confirmed in the real code. It is not fixed yet.' : `${n(k)} bugs confirmed in the real code. They are not fixed yet.`,
    possible: (k: number) => k === 1 ? 'One possible bug. The real code has not been shown to do this.' : `${n(k)} possible bugs. The real code has not been shown to do this.`,
    possibleNoFinding: 'Some order of events breaks a rule on the map.',
    cleanUnbound: 'No path on the map breaks a rule. The map was not compared with the real code.',
    clean: (c: number, t: number) => `No path on the map breaks a rule. ${n(c)} of ${n(t)} points were compared with the real code.`,
    partial: 'The search stopped early. What lies beyond is unknown.',
    sampled: 'Only some paths were tried. That cannot rule a bug out.',
    undecided: 'No decision. At least one rule could not be tested.',
    broken: 'The map is broken. This run says nothing about the code.',
  },
  three: { map: 'Result on the map', code: 'Link to the real code', findings: 'Findings' },
  verdict: {
    POSSIBLE_BUG: 'A path breaks a rule', NO_BUG_PATH: 'No path breaks a rule', PARTIAL: 'Stopped early', SAMPLED: 'Only some paths tried', UNDECIDED: 'No decision', BROKEN_MAP: 'The map is broken',
  },
  beforeAfter: (b: string, a: string) => `Before the fix: ${b}. After it: ${a}.`,
  todayPlanned: (b: string, a: string) => `Today: ${b}. With the planned fix: ${a}. The code has not been changed.`,
  doubt: {
    control: 'The control rule was not caught, so the run cannot be trusted.', untested: 'A rule was never tested, so this cannot count as clean.',
    'idle-step': 'A step never changed anything, so this cannot count as clean.', stuck: 'Some orders end with work that can never finish.', 'broken-rule': 'A rule is broken in this run.',
  },
  gate: {
    'map-json': 'The map file has an error.', compile: 'The map could not be built.', 'ids-differ': 'The two parts of the map do not match.', 'no-start': 'The map has no starting situation.', crash: 'The map itself crashed.',
    'engine-mismatch': 'The search engine is not the expected version.', 'control-not-caught': 'The control rule was not caught, so the run cannot be trusted.', 'allowed-example': 'An example that should be allowed is not possible on the map.',
    stopped: 'The search was stopped.', killed: 'The search was ended from outside.', memory: 'The search ran out of memory.', 'state-limit': 'The limit of situations was reached.', 'step-never-changes': 'A step never changed anything',
    'when-never-true': 'The case a rule is about never came up', 'rule-cannot-fail': 'A rule could never fail, so it tests nothing', 'silent-bound': 'A size cut the search without saying so', 'bound-check-cut': 'Trying larger sizes did not finish',
    'stuck-check-empty': 'The check for stuck work had nothing to check.', 'stuck-at-bound': 'Work got stuck only because a size was used up.',     'engine-changed': 'The search engine changed since the map was agreed.', 'claim-wrong': 'A rule said to be unbreakable on this map can be broken', 'claim-unproven': 'It could not be shown that this map cannot break a rule',
    'fix-refuses-allowed': 'The fix blocks something that should be allowed',
  } as Record<string, string>,
  binding: {
    UNBOUND: 'Not compared with the real code', BOUND_SEQUENTIAL: (c: number, t: number) => `${n(c)} of ${n(t)} steps compared, one at a time`,
    BOUND_RACE: (c: number, t: number) => `${n(c)} of ${n(t)} overlaps run in the real code`,
  },
  findings: (c: number, p: number, o: number) => c + p + o === 0 ? 'None' : [c ? `${n(c)} confirmed` : '', p ? `${n(p)} possible` : '', o ? `${n(o)} other` : ''].filter(Boolean).join(', '),
  status: {
    possible: 'Possible bug', confirmed: 'Confirmed bug', masked: 'Hidden by another safeguard', 'env-insufficient': 'Could not be tried here', 'map-wrong': 'The map was wrong',
    'rule-wrong': 'The rule was wrong', accepted: 'Accepted on purpose', unknown: 'Unknown',
  },
  statusLong: {
    possible: 'Found on the map. Nobody has seen the real code do it yet.', confirmed: 'The real code was run in this order and broke the rule.',
    masked: 'Another safeguard stops the harm for now.', 'env-insufficient': 'The test setup could not recreate this order.', 'map-wrong': 'The code cannot do this. The map was corrected.',
    'rule-wrong': 'This behaviour is fine. The rule was corrected.', accepted: 'You decided to live with this.', unknown: 'It is not known whether the real code does this.',
  },
  fixState: { fixed: 'Fixed', 'not-shown': 'Changed, fix not shown to work', none: 'Not fixed' },
  origin: { map: 'Found by the search', reading: 'Found while reading the code', test: 'Found by a test', reviewer: 'Found by a reviewer' },
  overview: {
    unchecked: 'What was not checked', allUnchecked: 'Everything not checked', effort: 'How much was tried',
    effortLine: (states: string, edges: string) => `${states} different situations, reached by trying ${edges} steps.`,
    byHand: (d: string) => `Trying one step a second by hand would take ${d}.`,
    more: 'A large search is not a safer one. It only covers what is on the map.',
    decisions: 'Waiting for your decision', loosened: 'Rules that were loosened after you agreed', assumptions: 'This holds only if', bounds: 'Sizes used', took: (t: string) => `The search took ${t}.`,
  },
  bug: {
    name: (k: number) => `Bug ${n(k)}`, which: (k: number, of: number) => `Bug ${n(k)} of ${n(of)}`, previousBug: 'Previous bug', nextBug: 'Next bug', titleBug: 'How this bug happens', titleAfter: 'The same order after the fix', titlePlanned: 'The same order with the planned fix', tellings: 'Which run of these events to show', viewBug: 'How it goes wrong', viewAfter: 'After the fix', viewPlanned: 'With the planned fix', saysAfter: 'The same order of events, on the fixed map', refused: 'not possible any more', instead: 'possible instead', differs: 'here it goes differently', differsAt: (k: number) => `After step ${n(k)} it stands differently`, without: 'Without the fix', withIt: 'With the fix', because: 'What makes the difference', gone: 'With the fix this order does not exist any more.', moved: 'The fix only moved the bug. The same order now breaks:', stopsHere: 'The order stops here.', endsWell: 'The whole order still runs, but it ends differently and breaks no rule.', heldEverywhere: (v: string) => `With the fix the rule held in all ${v} situations, so this order cannot end in the bug.`, notHeld: 'With the fix this rule was not shown to hold.', notReplayed: 'This run did not record at which step the order stops.', lastly: (k: number, label: string) => `After step ${n(k)} (“${label}”) this has changed:`, withFix: 'It only appears with the planned fix.', list: 'Bugs in this run', none: 'No bugs in this run', noneBody: 'See what was not checked before relying on this.', happens: 'What happens', should: 'What should happen',
    prev: 'Previous', next: 'Next', play: 'Play', pause: 'Pause', of: (a: number, b: number) => `Step ${a} of ${b}`, start: 'Start', scrub: 'Move through the steps',
    state: 'What this step changed', was: 'Before this step', now: 'After this step', unknownBefore: 'not recorded', nothing: 'Nothing changed in this step.', rest: (k: number) => `Show the ${n(k)} that stayed the same`, restHide: 'Hide what stayed the same',
    ruleBreaks: 'This is where it goes wrong', rule: 'Rule', where: 'Where in the code', proof: 'Proof in the real code', noProof: 'The real code has not been run in this order.',
    runs: { overlappedOld: 'Old code, events overlapping', serialOld: 'Old code, one event at a time', overlappedFixed: 'Fixed code, events overlapping' },
    colour: { red: 'Rule broken', green: 'Rule held', invalid: 'Could not be compared', unstable: 'Different result each time' },
    meaning: {
      good: 'Only the overlap breaks the old code, and the same overlap no longer breaks the fixed code.', unfixed: 'The overlap breaks the old code. The fix has not been shown to stop it.',
      plain: 'The old code breaks even without overlap. This is an ordinary bug.', weak: 'These runs do not prove the bug.',
    },
    output: 'Output of the three runs', change: 'The fix', allows: 'What the fix newly allows', refuses: 'What the fix no longer allows', triedFirst: 'Tried on the map before the code was changed.', notTried: 'Not tried on the map before the code was changed.', noFix: 'No fix yet.', noPath: 'No steps were recorded for this one.', keys: 'Arrow keys move through the steps, space plays, N and P change the bug',
    fromStuck: 'Work that can never finish',
  },
  rules: {
    harm: 'If it breaks', apart: 'Rules this map cannot test', apartBody: 'Nothing on this map can break these rules, so holding says nothing about them.', cannot: 'Cannot be broken on this map, so it says nothing', title: 'Rules', broken: 'Broken', held: 'Held', untested: 'Not tested', before: 'Before the fix', after: 'After the fix', only: 'On the map', seen: (w: string) => `Tested whenever ${w}.`, notSeen: (w: string) => `Never tested, because this never happened: ${w}.`,
    source: { user: 'You said', doc: 'From the documents', test: 'From a test', code: 'From the code' }, allowed: 'Allowed', forbidden: 'Not allowed', open: 'Show the path', showOn: 'Show on the storm',
    safeguards: 'Which safeguard holds which rule', safeguardsBody: 'Each safeguard was switched off on the map to see which rule breaks without it.', alarm: 'breaks without it', quiet: 'still holds', already: 'breaks either way', noEffect: 'switching it off changed nothing', noTable: 'Safeguards were not switched off one by one in this run.',
  },
  changes: { title: 'Code changes', none: 'No code was changed in this run', noneBody: 'The bugs, if any, are listed under Bugs.', before: 'Before', after: 'After', forBug: 'Fixes' },
  unchecked: {
    title: 'What was not checked', body: 'The search covers the map, with these sizes and assumptions. Nothing else.', outside: 'Left out of the map', nothingListed: 'The run did not list anything. That does not mean everything was checked.',
    code: 'Compared with the real code', bounds: 'Sizes used', hit: (k: number) => `This size was reached ${n(k)} times. Larger values were not tried.`, notHit: 'The run did not report reaching this size. Larger values were not tried.', raised: (k: number, v: string) => `With ${n(k)}: ${v.toLowerCase()}.`, noEffect: 'Dropping it changed nothing.', hopeless: 'Work that can never finish', hopelessLine: (k: number) => `${s(k, 'situation')} can go on but never reach an end.`, assumptions: 'Taken as true',
    without: (v: string) => `Without it: ${v.toLowerCase()}`, notTried: 'Not tried without it.', untested: 'Rules that were not tested', otherHit: (id: string, k: number) => `Limit “${id}” was reached ${n(k)} times.`, decisions: 'Waiting for your decision', reason: 'Why it ended',
  },
  map: {
    title: 'Map', goal: 'Goal', kinds: { person: 'person', service: 'service', job: 'background job', store: 'storage', external: 'outside service' }, fault: 'something going wrong',
    changed: (k: number) => `changed something ${n(k)} times`, idle: 'never changed anything', body: 'Choose a step to light it up on the storm.', willTry: 'What was tried on purpose', agreed: 'The map as it was agreed before the search.',
  },
  runs: {
    fixed: (k: number) => `${s(k, 'bug')} confirmed and fixed`, someFixed: (k: number, f: number) => `${s(k, 'bug')} confirmed, ${n(f)} fixed`,
    confirmed: (k: number, changed: boolean) => `${s(k, 'bug')} confirmed, ${changed ? 'fix not shown to work' : 'code not changed'}`,
    possible: (k: number, changed: boolean) => `${s(k, 'possible bug')}, ${changed ? 'not shown in the real code' : 'code not changed'}`,
    clean: 'No bug path', cleanUnbound: 'No bug path, not compared with the real code', also: (k: number) => s(k, 'possible bug'),
    planned: (v: string) => `With the planned fix: ${v}`, afterFix: (v: string) => `After the fix: ${v}`, title: 'Runs', empty: 'No runs yet', emptyBody: (bin: string) => `Ask your agent to check a piece of code, or try it on a small example with “${bin} selftest”.`, running: 'Running now', interrupted: 'Interrupted', finished: 'Finished', open: 'Open',
    situations: (v: number) => s(v, 'situation'),
  },
  live: {
    title: 'Searching now', states: 'situations reached so far', edges: 'Steps tried', depth: 'Steps deep', bad: 'Break a rule so far', exactNote: 'Finished rings show exact counts, the outer ring is still growing. Dots arrive with the report.', found: (r: string, k: number) => `Possible bug after ${s(k, 'step')}: ${r}`, note: 'Rings are estimated from progress messages. Exact counts and dots arrive with the report.',
    lost: 'Connection lost. Trying again.', interrupted: 'This run was interrupted', interruptedBody: 'It never finished, so it says nothing about the paths it did not reach. Possible bugs it had already found still count.', waiting: 'Waiting for the first message', partial: 'Nothing is decided until the search ends.', open: 'Open the report',
    phases: { explore: 'Trying every path', safeguards: 'Switching safeguards off', assumptions: 'Testing assumptions', bind: 'Comparing with the real code', prove: 'Proving in the real code', fix: 'Fixing', recheck: 'Searching the fixed map', report: 'Writing the report' },
  },
  search: { title: 'Jump to', placeholder: 'Bug, rule, step, file', none: (q: string) => `Nothing matches “${q}”.`, kinds: { page: 'Page', bug: 'Bug', rule: 'Rule', step: 'Step', file: 'File', gap: 'Not checked' }, keys: 'Keys 1 to 6 open the pages.' },
  errors: {
    offline: 'The local server does not answer', offlineBody: (bin: string) => `Start it again with “${bin} open”, then try again.`, denied: 'This link is no longer valid', deniedBody: (bin: string) => `Run “${bin} open” to get a new one.`,
    missing: 'This run does not exist', missingBody: 'It may have been deleted.', 'bad-data': 'This report cannot be read', 'bad-dataBody': (bin: string) => `The result file is damaged or from another version. Run “${bin} report” again.`, retry: 'Try again',
  },
}
export default en
export type Messages = Omit<typeof en, 'code'> & { code: string }
