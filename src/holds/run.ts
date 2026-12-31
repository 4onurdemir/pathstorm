/**
 * "Did the fix hold?" Plays the orders of a test on the old and on the new code and says what that is worth.
 * Knows no language, no test framework and no database: it starts the project's own command and reads evidence.ts.
 */
import { cpSync, existsSync, constants, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { copySource } from '../bind/prove.ts'
import { messageOf } from '../bind/types.ts'
import { cause, runCommand } from '../tests-out/check.ts'
import { judge, type Run, type RunKind } from './evidence.ts'
import { HeldDatabase } from './mysql.ts'
import { badPlaces, BadSettings, covers, wanted, type HoldsSettings, type Order } from './settings.ts'
import { holdsWords, whyText, type HoldsWords, type Why } from './words.ts'
import { doubts, maybeWriters } from './writers.ts'

export type SideKind = RunKind | 'unstable' | 'always-broken' | 'no-control' | 'stuck-before' | 'not-run'
export type Side = { kind: SideKind; runs: number; why?: Why; counts?: Partial<Record<RunKind, number>>; seen?: string; work?: string; brokenSeen: boolean; lines: string[]; output: string; /** The same work without the disturbance; only played when something looked broken. */ calm?: { kind: SideKind; why?: Why; seen?: string } }
export type Tried = { order: Order; new: Side; /** Played only when the new code broke. */ old?: Side }
export type Verdict = 'held' | 'not-held' | 'unknown'
export type Reason = { key: keyof HoldsWords['reasons']; parts: (string | number)[]; why?: Side }
export type Gap = { what: string; reason?: string; failed?: { id: string; side: Side }; points?: string[] }
export type HoldsResult = { verdict: Verdict; breaking: { old: Side; new: Side; order: Order }; neighbours: Tried[]; reasons: Reason[]; gaps: Gap[]; maybeWriters: string[]; /** Kinds that were ruled out although the code has a word for them. */ doubts: Record<string, string>; shortest?: Tried }
export type HoldsOptions = { settings: HoldsSettings; root: string; only?: string[]; env?: NodeJS.ProcessEnv; signal?: AbortSignal; onSide?: (id: string, code: 'old' | 'new', side: Side) => void }

const ANSWER: RunKind[] = ['holds', 'broken', 'stuck']
const IMPORTANT = /^(dies:|second-writer:|twice$)/

/** Installed packages hold links that must stay links, or their programs no longer find their files. */
function carryInto(root: string, carry: string[], target: string) {
  for (const f of carry) {
    const from = resolve(root, f), to = resolve(target, f)
    if (relative(root, from).startsWith('..') || relative(target, to).startsWith('..') || to === target) throw new BadSettings(`carry: ${f} has to lie inside the project`)
    if (!existsSync(from)) throw new BadSettings(`carry: ${f} does not exist`)
    mkdirSync(dirname(to), { recursive: true })
    if (!(realpathSync(dirname(to)) + sep).startsWith(realpathSync(target) + sep)) throw new BadSettings(`carry: ${f} goes through a link out of the copy`)
    rmSync(to, { recursive: true, force: true })
    cpSync(from, to, { recursive: true, verbatimSymlinks: true, mode: constants.COPYFILE_FICLONE })
  }
}

/** The project folder is used as it is; every other code gets a copy, so that the same test runs in both. */
function place(root: string, source: string, carry: string[], work: string, name: string): string {
  const folder = resolve(root, source)
  if (folder === root) return root
  const to = join(work, name)
  try { copySource(existsSync(folder) && statSync(folder).isDirectory() ? { folder } : { repo: root, ref: source }, to) } catch (e) {
    throw new BadSettings(`${name}: "${source}" is neither a folder nor a commit that can be read here: ${messageOf(e).split('\n').at(-1) || messageOf(e)}`)
  }
  carryInto(root, carry, to)
  return to
}

const same = (all: Run[]): Side => {
  const counts: Partial<Record<RunKind, number>> = {}
  for (const r of all) counts[r.kind] = (counts[r.kind] ?? 0) + 1
  const alike = Object.keys(counts).length === 1, r = all.find((x) => x.kind === 'broken') ?? all.find((x) => x.kind !== 'holds') ?? all[0]!
  return {
    kind: alike ? r.kind : 'unstable', runs: all.length, ...(alike ? {} : { counts }), ...(r.why ? { why: r.why } : {}), ...(r.seen ? { seen: r.seen } : {}), ...(r.work ? { work: r.work } : {}),
    brokenSeen: all.some((x) => x.brokenSeen), lines: r.lines, output: ['holds', 'broken', 'stuck'].includes(r.kind) ? '' : cause(r.output),
  }
}

export async function holds(o: HoldsOptions): Promise<HoldsResult> {
  const s = o.settings, root = realpathSync(o.root), work = mkdtempSync(join(realpathSync(tmpdir()), 'holds-'))
  let db: HeldDatabase | null = null
  try {
    const code = { new: place(root, s.new, s.carry, work, 'new'), old: place(root, s.old, s.carry, work, 'old') }
    if (code.new === code.old) throw new BadSettings('"old" and "new" are the same code')
    const wrong = badPlaces(s, code.new)
    if (wrong.length) throw new BadSettings(wrong.map((w) => `- ${w}`).join('\n'))
    const all = [s.breaking, ...s.neighbours], strange = o.only?.filter((id) => !all.some((x) => x.id === id)) ?? []
    if (strange.length) throw new BadSettings(`there is no order "${strange.join(', ')}"; there are: ${all.map((x) => x.id).join(', ')}`)
    if (s.mysql) db = await HeldDatabase.start(s.mysql.schema === undefined ? undefined : resolve(root, s.mysql.schema))
    let count = 0
    const once = async (order: Order, which: 'old' | 'new', calm: boolean): Promise<Run> => {
      if (o.signal?.aborted) throw new Error('stopped')
      const dir = join(work, `run-${++count}`), file = join(dir, 'evidence')
      mkdirSync(join(dir, 'tmp'), { recursive: true }); writeFileSync(file, '')
      const held = await db?.begin(order, file, calm)
      try {
        const ran = await runCommand(s.command, code[which], {
          ...(o.env ?? process.env), ...held?.env, PATHSTORM_CASE: order.id, PATHSTORM_EVIDENCE: file, PATHSTORM_TMP: join(dir, 'tmp'), PATHSTORM_CALM: calm ? '1' : '',
          // Only here the old code may be used on the new side: to leave a record as the old version leaves it.
          PATHSTORM_OLD: order.kind === 'leftover' ? code.old : '',
        }, s.timeoutSeconds * 1000, o.signal)
        if (o.signal?.aborted) throw new Error('stopped')
        await held?.end()
        return judge(order, ran, readFileSync(file, 'utf8').split(/\r?\n/).map((l) => l.trim()).filter(Boolean), calm)
      } finally { await held?.end(); rmSync(dir, { recursive: true, force: true }) }
    }
    const repeat = async (order: Order, which: 'old' | 'new', calm = false) => {
      const runs: Run[] = []
      for (let i = 0; i < s.repeats; i++) {
        runs.push(await once(order, which, calm))
        // A run that cannot count stays without worth however often it is repeated. Only an answer has to be the same each time.
        if (i === 0 && !ANSWER.includes(runs[0]!.kind)) break
      }
      return same(runs)
    }
    /** What looks broken counts only if the same work, undisturbed, is fine: else the test or the code is wrong every time. */
    const side = async (order: Order, which: 'old' | 'new'): Promise<Side> => {
      let r = await repeat(order, which)
      if (r.kind === 'broken' || r.kind === 'stuck') {
        const c = await repeat(order, which, true), fine = c.kind === 'holds' || (r.kind === 'broken' && c.kind === 'stuck')
        r = { ...r, calm: { kind: c.kind, ...(c.why ? { why: c.why } : {}), ...(c.seen ? { seen: c.seen } : {}) }, ...(fine ? {} : { kind: c.kind === r.kind ? 'always-broken' : 'no-control', ...(c.why ? { why: c.why } : {}) }) }
      }
      o.onSide?.(order.id, which, r)
      return r
    }
    const play = (id: string) => !o.only || o.only.includes(id), tried: Tried[] = []
    const none: Side = { kind: 'not-run', runs: 0, brokenSeen: false, lines: [], output: '' }
    const breaking = { order: s.breaking, old: play(s.breaking.id) ? await side(s.breaking, 'old') : none, new: play(s.breaking.id) ? await side(s.breaking, 'new') : none }
    const list = s.neighbours.filter((x) => play(x.id)), early = new Map<string, Side>()
    if (s.parallel > 1) {
      // Side by side only what goes well counts. Everything else is played again, alone, before anything is said about it.
      const queue = [...list]
      await Promise.all(Array.from({ length: Math.min(s.parallel, queue.length) }, async () => { for (let x = queue.shift(); x; x = queue.shift()) { const r = await repeat(x, 'new'); if (r.kind === 'holds') { early.set(x.id, r); o.onSide?.(x.id, 'new', r) } } }))
    }
    for (const order of list) {
      const now = early.get(order.id) ?? await side(order, 'new'), t: Tried = { order, new: now }
      if (now.kind === 'broken' || now.kind === 'stuck') { t.old = await side(order, 'old'); if (now.kind === 'stuck' && t.old.kind === 'stuck') t.new = { ...now, kind: 'stuck-before' } }
      tried.push(t)
    }
    return { ...weigh(s, breaking, tried, maybeWriters(s, code.new), o.only !== undefined), doubts: doubts(s, code.new) }
  } finally { await db?.stop(); rmSync(work, { recursive: true, force: true, maxRetries: 3 }) }
}

export function weigh(s: HoldsSettings, breaking: HoldsResult['breaking'], tried: Tried[], maybe: string[], partial: boolean): Omit<HoldsResult, 'doubts'> {
  const reasons: Reason[] = [], gaps: Gap[] = [], counted = (x: Side) => ['holds', 'broken', 'stuck', 'stuck-before'].includes(x.kind)
  const played: Tried[] = [{ order: breaking.order, new: breaking.new, old: breaking.old }, ...tried], good = played.filter((t) => counted(t.new)), done = new Set(good.map((t) => covers(t.order)))
  const bad = played.filter((t) => t.new.kind === 'broken' || t.new.kind === 'stuck')
  const shortest = [...bad].sort((a, b) => Number(a.new.kind === 'stuck') - Number(b.new.kind === 'stuck') || a.order.steps.length - b.order.steps.length || a.new.lines.length - b.new.lines.length)[0]

  if (breaking.old.kind !== 'broken') reasons.push({ key: 'oldNotRed', parts: [], why: breaking.old })
  if (!counted(breaking.new)) reasons.push({ key: 'newNotGreen', parts: [], why: breaking.new })
  if (s.sample) reasons.push({ key: 'sample', parts: [] })
  if (partial) reasons.push({ key: 'only', parts: [] })
  const open = wanted(s).filter((k) => !done.has(k) && !(k in s.notPossible))
  for (const what of open) {
    const failed = played.find((t) => covers(t.order) === what)
    gaps.push({ what, ...(s.notTried[what] ? { reason: s.notTried[what] } : {}), ...(failed ? { failed: { id: failed.order.id, side: failed.new } } : {}) })
    if (IMPORTANT.test(what)) reasons.push({ key: 'important', parts: [what] })
  }
  const further = wanted(s).filter((k) => !IMPORTANT.test(k) && !(k in s.notPossible)), did = further.filter((k) => done.has(k)).length
  if (did * 2 < further.length) reasons.push({ key: 'few', parts: [did, further.length] })
  if (!good.some((t) => t.order !== breaking.order)) reasons.push({ key: 'noNeighbour', parts: [] })
  // Signs that must not get lost, also where another order of the same kind went well.
  for (const t of tried) if (['unstable', 'hung', 'always-broken', 'no-control'].includes(t.new.kind) || (!counted(t.new) && t.new.brokenSeen)) reasons.push({ key: 'unclear', parts: [t.order.id], why: t.new })
  if (maybe.length) reasons.push({ key: 'writers', parts: [maybe.slice(0, 10).join(', ') + (maybe.length > 10 ? `, +${maybe.length - 10}` : '')] })
  for (const w of s.writers) {
    const at = good.filter((t) => t.order.kind === 'second-writer' && t.order.writer === w.id).map((t) => t.order.at), rest = s.writes.filter((x) => !at.includes(x.id)).map((x) => x.id)
    if (at.length && rest.length) gaps.push({ what: `second-writer:${w.id}`, points: rest })
  }
  return { verdict: bad.length ? 'not-held' : reasons.length ? 'unknown' : 'held', breaking, neighbours: tried, reasons, gaps, maybeWriters: maybe, ...(shortest ? { shortest } : {}) }
}

export function sideText(w: HoldsWords, s: Side): string {
  if (s.kind === 'not-run') return w.state['not-run']
  const many = s.counts ? w.mixed(Object.entries(s.counts).map(([k, n]) => `${w.state[k as RunKind]}: ${n}`).join(', ')) : (ANSWER.includes(s.kind as RunKind) || s.runs > 1 ? w.runs(s.runs) : w.onceOnly)
  return [w.state[s.kind], ...(s.why ? [whyText(w, s.why)] : []), ...(s.seen ? [s.seen] : []), ...(s.work ? [`work ${s.work}`] : []), many, ...(s.calm ? [`${w.calmToo}: ${w.state[s.calm.kind]}${s.calm.seen ? ` (${s.calm.seen})` : ''}`] : []), ...(s.brokenSeen && !['broken', 'always-broken', 'no-control'].includes(s.kind) ? [w.brokenSeen] : [])].join('; ')
}

export function holdsText(r: HoldsResult, s: HoldsSettings, lang: 'en' | 'tr', again: string): string {
  const w = holdsWords[lang], kind = (k: string) => { const [a, b] = k.split(':'); return `${k} (${w.kinds[a as keyof typeof w.kinds]}${b ? ` @ ${[...s.writes, ...s.writers].find((p) => p.id === b)?.at ?? b}` : ''})` }
  const say = (x: Reason) => (w.reasons[x.key] as (...a: (string | number)[]) => string)(...x.parts, ...(x.why ? [sideText(w, x.why)] : []))
  const bad = r.neighbours.filter((t) => t.new.kind === 'broken' || t.new.kind === 'stuck'), was = bad.filter((t) => t.old?.kind === 'broken' || t.old?.kind === t.new.kind), fresh = bad.filter((t) => t.old?.kind === 'holds'), ids = (l: Tried[]) => l.map((t) => t.order.id).join(', ')
  const before = r.neighbours.filter((t) => t.new.kind === 'stuck-before')
  const troubled = [r.breaking.old, r.breaking.new, ...r.neighbours.map((t) => t.new)].find((x) => x.output)
  return [
    w.verdict[r.verdict], `${w.rule}: ${s.mustNotHappen}`, ...(before.length ? [w.still(ids(before))] : []), ...(was.length ? [w.notCovered(ids(was))] : []), ...(fresh.length ? [w.fresh(ids(fresh))] : []), '',
    ...(r.shortest ? [`${w.shortest}: ${r.shortest.order.id}`, ...r.shortest.order.steps.map((x, i) => `  ${i + 1}. ${x}`), `  ${sideText(w, r.shortest.new)}`, ...(r.shortest.old && r.shortest.order !== r.breaking.order ? [`  ${w.onOld(sideText(w, r.shortest.old))}`] : []), `  ${w.seen}:`, ...r.shortest.new.lines.map((l) => `    ${l}`), `  ${w.again}: ${again} --only ${r.shortest.order.id}`, ''] : []),
    ...(r.reasons.length ? [`${r.verdict === 'unknown' ? w.because : w.alsoOpen}:`, ...r.reasons.map((x) => `- ${say(x)}`), ''] : []),
    `${w.breaking}: ${s.breaking.id}`, `- ${w.old} (${s.old}): ${sideText(w, r.breaking.old)}`, `- ${w.new} (${s.new}): ${sideText(w, r.breaking.new)}`, '',
    `${w.neighbours}:`, ...(r.neighbours.length ? r.neighbours.map((t) => `- ${t.order.id}, ${kind(covers(t.order))}: ${sideText(w, t.new)}${t.new.kind === 'stuck-before' ? `. ${w.beforeToo}` : ''}`) : [`- ${w.none}`]), '',
    ...(r.gaps.length ? [`${w.gaps}:`, ...r.gaps.map((g) => `- ${g.points ? w.gap.otherPoints(g.what, g.points.join(', ')) : `${kind(g.what)}: ${[...(g.failed ? [w.gap.failed(g.failed.id, sideText(w, g.failed.side))] : []), g.reason ?? (g.failed ? '' : w.gap.noReason)].filter(Boolean).join('; ')}`}`), ''] : []),
    ...(Object.keys(s.notPossible).length ? [`${w.ruledOut}:`, ...Object.entries(s.notPossible).map(([k, why]) => `- ${kind(k)}: ${why}${r.doubts[k] ? ` (${w.doubt(r.doubts[k])})` : ''}`), ...Object.entries(s.notWriters).map(([k, why]) => `- ${k}: ${why}`), ''] : []),
    ...(troubled ? [`${w.output}:`, troubled.output, ''] : []),
    ...(s.parallel > 1 ? [w.sideBySide(s.parallel, s.sharesNothing!)] : []), w.claim, ...(r.verdict === 'held' ? [] : [r.verdict === 'unknown' ? w.hint : w.hintBroken]),
  ].join('\n')
}
