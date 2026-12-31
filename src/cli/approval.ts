/**
 * The user's one "ok". It starts one piece of work: the map as it was then is kept as the baseline,
 * and the work may go on to its report without asking again. The tool stores the words it is told; it
 * cannot know who typed them, and says so wherever an approval is shown.
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { MapDoc } from '../contract.ts'
import { hashOf } from '../engine/mapFile.ts'
import { withLock } from './lock.ts'
import { changesBetween, meaningOf, rulesToAskAgain, type MapChange, type Snapshot } from './loosen.ts'
import { EXIT, readJson, Stop, writeJson, writeText, type Project } from './project.ts'
import type { LoadedMap } from './tools.ts'
import type { Text } from './text.ts'

export type Approval = {
  /** The map the user said ok to last. Copies of all maps named here are in approved/<hash>/. */
  mapHash: string
  userReply: string; at: string
  /** Who handed the words on, when the user did not type them to this agent. */
  relayedBy?: string
  /** The map of the first ok of this piece of work. Everything looser is measured from it until the final report. */
  first: string
  /** Rules a later message really displayed: the map in which the user saw them last. The others count as in `first`. */
  seen: Record<string, string>
  /** Set by the final report. After that, a changed map is new work. */
  closed?: { at: string; runId: string; mapHash: string }
}
export type StoredRule = MapDoc['rules'][number]
/** rules.json: what the project knows about its rules, map by map. */
export type RuleStore = {
  schema: 1
  maps: Record<string, { mapHash: string; approvedAt: string; rules: StoredRule[]; assumptions: MapDoc['assumptions']; bounds: MapDoc['bounds']
    badPaths: { ruleId: string; steps: string[]; runId: string }[] }>
}
/** Messages about this map whose answer is still out, oldest first. */
type Question = { id: string; mapHash: string; at: string; message: string; rules: string[] }
type Questions = { open: Question[]; /** Names of the messages of this work that were answered or replaced by an answer. */ past?: string[] }

const approvalFile = (p: Project, id: string) => join(p.mapDir(id), 'approval.json')
const proposedFile = (p: Project, id: string) => join(p.mapDir(id), 'proposed.json')
const keptDir = (p: Project, id: string, hash: string) => join(p.mapDir(id), 'approved', hash)

export const readApproval = (p: Project, id: string) => readJson<Approval>(approvalFile(p, id))
export const readRules = (p: Project): RuleStore => readJson<RuleStore>(p.rulesFile) ?? { schema: 1, maps: {} }

/** A kept map. Null when it is missing or was changed afterwards. */
export function keptMap(p: Project, id: string, hash: string): Snapshot | null {
  const dir = keptDir(p, id, hash)
  if (!/^[0-9a-f]{64}$/.test(hash) || !existsSync(join(dir, 'map.json')) || !existsSync(join(dir, 'map.blood'))) return null
  const json = readFileSync(join(dir, 'map.json'), 'utf8'), source = readFileSync(join(dir, 'map.blood'), 'utf8')
  return hashOf(json, source) === hash ? { doc: JSON.parse(json) as MapDoc, source } : null
}
/** Runs keep their map too, so an old report can still show what was explored. */
export function keep(p: Project, id: string, map: LoadedMap): void {
  if (keptMap(p, id, map.hash)) return
  writeText(join(keptDir(p, id, map.hash), 'map.json'), map.json)
  writeText(join(keptDir(p, id, map.hash), 'map.blood'), map.source)
}

/** A rule to be asked in the form the user saw it. */
export type AgreedRule = { rule: StoredRule; mapHash: string }
export type Standing =
  /** The work is open, or nothing changed since. `changes` is measured from the first ok of this work. */
  | { state: 'go'; approval: Approval; changes: MapChange[]; askAgain: AgreedRule[]; sameMeaning: boolean }
  | { state: 'none' } | { state: 'lost' } | { state: 'waiting' }
  | { state: 'new-work'; why: 'goal' | 'closed' }

const readAsked = (p: Project, id: string): Required<Questions> => ({ open: [], past: [], ...readJson<Questions>(proposedFile(p, id)) })
const readQuestions = (p: Project, id: string) => readAsked(p, id).open
/** The user was asked about this map and has not answered. */
export const openMessages = (p: Project, id: string) => readQuestions(p, id).length > 0

export function standing(p: Project, id: string, map: Snapshot): Standing {
  const approval = readApproval(p, id)
  if (!approval || typeof approval.userReply !== 'string' || !approval.userReply.trim()) return { state: 'none' }
  // A newer message went to the user, and its answer is still out.
  if (readQuestions(p, id).some((q) => q.mapHash !== approval.mapHash)) return { state: 'waiting' }
  const last = keptMap(p, id, approval.mapHash), first = keptMap(p, id, approval.first ?? '')
  const views = new Map(Object.entries(approval.seen ?? {}).map(([rule, hash]) => [rule, { hash, map: keptMap(p, id, hash) }]))
  if (!last || !first || [...views.values()].some((v) => !v.map)) return { state: 'lost' }
  if (map.doc.goal !== last.doc.goal || map.doc.id !== last.doc.id) return { state: 'new-work', why: 'goal' }
  const meaning = meaningOf(map), sameMeaning = meaning === meaningOf(last)
  if (approval.closed && !sameMeaning) {
    const end = keptMap(p, id, approval.closed.mapHash)
    if (!end || meaningOf(end) !== meaning) return { state: 'new-work', why: 'closed' }
  }
  const real = (r: { file: string; line: number }) => p.refProblem(r.file, r.line) === null
  // Each rule is measured from the last version the user was shown, everything else from the first ok.
  const changes: MapChange[] = [], askAgain: AgreedRule[] = []
  const ofRule = (c: MapChange, rule: string) => c.code.startsWith('rule-') && c.id === rule
  for (const c of changesBetween(first, map, real)) {
    const view = c.code.startsWith('rule-') ? views.get(c.id) : undefined
    changes.push(view && !changesBetween(view.map!, map, real).some((x) => ofRule(x, c.id) && x.weight !== 'other') ? { ...c, shown: true } : c)
  }
  const rules = new Set([...first.doc.rules.map((r) => r.id), ...views.keys()])
  for (const rule of rules) {
    const view = views.get(rule), from = view?.map ?? first, since = changesBetween(from, map, real).filter((c) => ofRule(c, rule))
    if (view) for (const c of since) if (c.weight !== 'other' && !changes.some((x) => x.code === c.code && x.id === c.id)) changes.push(c)
    // A rule that was unbreakable when the user saw it never counted as passed; there is nothing to ask again.
    const seenAs = from.doc.rules.find((r) => r.id === rule)
    if (seenAs && seenAs.cannotBreak === undefined && rulesToAskAgain(since).includes(rule)) askAgain.push({ rule: seenAs, mapHash: view?.hash ?? approval.first })
  }
  // The final report ends the list, but a rule the user never saw in its new form is still asked in the old one.
  const list = approval.closed ? changes.filter((c) => c.weight !== 'other' && askAgain.some((a) => ofRule(c, a.rule.id))) : changes
  return { state: 'go', approval, changes: list, askAgain, sameMeaning }
}

export function requireApproval(p: Project, id: string, map: Snapshot, t: Text): Extract<Standing, { state: 'go' }> {
  const now = standing(p, id, map)
  if (now.state === 'go') return now
  throw new Stop(now.state === 'none' ? t.notApproved(id) : now.state === 'waiting' ? t.waiting(id) : now.state === 'lost' ? t.baselineLost(id) : now.why === 'goal' ? t.newGoal(id) : t.workClosed(id), EXIT.notApproved)
}

/** `rules`: the ids of the rules the message displays. Returns the short name of the message. */
export function markProposed(p: Project, id: string, map: LoadedMap, message: string, rules: string[]): string {
  const name = createHash('sha256').update(`${map.hash}\n${message}`).digest('hex').slice(0, 8)
  keep(p, id, map)
  withLock(p.lockFile, () => {
    const { open: all, past } = readAsked(p, id), open = all.filter((q) => q.id !== name)
    writeJson(proposedFile(p, id), { past, open: [...open, { id: name, mapHash: map.hash, at: new Date().toISOString(), message, rules }] } satisfies Questions)
  })
  return name
}

const NO = /^\s*(hay[ıi]r|yok|dur|bekle|olmaz|no|nope|stop|wait|don'?t|not yet)(?![\p{L}])/iu
const YES = /^\s*(tamam\p{L}*|ok|okay|okey|oldu|olur|evet|uygun|onay\p{L}*|başla\p{L}*|devam|yes|yep|sure|fine|go|approved?|lgtm|👍)[\s.!,]*(başla\p{L}*|devam( et)?|go ahead|ahead|start|abi|hocam)?[\s.!]*$/iu

/**
 * Records the words. The ok belongs to one message. If this work ever had only one, it can only be that one.
 * Otherwise the caller has to say which: a late answer to an older message must not cover the newer map,
 * also when that older message is no longer out because another agent recorded an ok first.
 */
export function approve(p: Project, id: string, map: LoadedMap, reply: string, t: Text, o: { message?: string; relayedBy?: string } = {}): { approval: Approval; plain: boolean } {
  if (!reply.trim()) throw new Stop(t.emptyReply)
  if (NO.test(reply)) throw new Stop(t.replyIsNo, EXIT.notApproved)
  return withLock(p.lockFile, () => {
    const { open, past } = readAsked(p, id), before = readApproval(p, id)
    if (open.length === 0) throw new Stop(before?.mapHash === map.hash ? t.alreadyApproved : t.notProposed(id), EXIT.notApproved)
    if (!o.message && new Set([...open.map((q) => q.id), ...past]).size > 1) throw new Stop(t.whichMessage(open.map((q) => `${q.id}${q.mapHash === map.hash ? ` ${t.fitsNow}` : ''}`).join(', ')), EXIT.notApproved)
    const answered = o.message ? open.find((q) => q.id === o.message) : open[0]
    if (!answered) throw new Stop(t.noSuchMessage(o.message!, open.map((q) => q.id).join(', ')), EXIT.notApproved)
    if (answered.mapHash !== map.hash) throw new Stop(t.changedSinceProposed(id), EXIT.notApproved)
    const old = before ? keptMap(p, id, before.mapHash) : null
    const goesOn = before && old && !before.closed && old.doc.goal === map.doc.goal && old.doc.id === map.doc.id
    keep(p, id, map)
    const approval: Approval = {
      mapHash: map.hash, userReply: reply, at: new Date().toISOString(), ...(o.relayedBy?.trim() ? { relayedBy: o.relayedBy.trim() } : {}),
      first: goesOn ? before.first : map.hash, seen: goesOn ? { ...before.seen, ...Object.fromEntries(answered.rules.map((r) => [r, map.hash])) } : {},
    }
    writeJson(approvalFile(p, id), approval)
    writeJson(proposedFile(p, id), { open: [], past: [...new Set([...past, ...open.map((q) => q.id)])] } satisfies Questions)
    const store = readRules(p), { doc } = map
    store.maps[id] = { mapHash: map.hash, approvedAt: approval.at, rules: doc.rules, assumptions: doc.assumptions, bounds: doc.bounds, badPaths: store.maps[id]?.badPaths ?? [] }
    writeJson(p.rulesFile, store)
    return { approval, plain: YES.test(reply) }
  })
}

/** Whether the final report was given for the piece of work this run belongs to. The same question `closeWork` answers, for reading. */
export function isClosed(p: Project, id: string, run: { approvedAt: string | undefined }): boolean {
  const approval = readApproval(p, id)
  return approval?.closed !== undefined && approval.at === run.approvedAt
}

/** The final report ends the piece of work its run belongs to. False when the user has said ok to something newer since. */
export function closeWork(p: Project, id: string, runId: string, run: { mapHash: string; approvedAt: string }): boolean {
  return withLock(p.lockFile, () => {
    const approval = readApproval(p, id)
    if (!approval || approval.at !== run.approvedAt) return false
    if (approval.closed) return true
    // The next work starts with a clean list of messages.
    writeJson(proposedFile(p, id), { open: readQuestions(p, id), past: [] } satisfies Questions)
    writeJson(approvalFile(p, id), { ...approval, closed: { at: new Date().toISOString(), runId, mapHash: run.mapHash } } satisfies Approval)
    return true
  })
}

/** Ways that broke a rule are kept, so that a later map can be asked about them again. */
export function rememberBadPaths(p: Project, id: string, runId: string, found: { ruleId: string; steps: string[] }[]): void {
  if (found.length === 0) return
  withLock(p.lockFile, () => {
    const store = readRules(p), entry = store.maps[id]
    if (!entry) return
    const key = (b: { ruleId: string; steps: string[] }) => `${b.ruleId} ${b.steps.join(' ')}`
    const known = new Set(entry.badPaths.map(key))
    entry.badPaths.push(...found.filter((f) => !known.has(key(f))).map((f) => ({ ...f, runId })))
    writeJson(p.rulesFile, store)
  })
}
