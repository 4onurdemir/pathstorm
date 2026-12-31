/** The short answer for the agent: every order in it is walked again, with the protection off where one is named. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { parseTransitions } from '../../src/bind/transitions.ts'
import type { MapDoc } from '../../src/contract.ts'
import { exportTransitions } from '../../src/engine/index.ts'
import { makeBrief, type Order } from '../../src/scenarios/brief.ts'
import { scenarioWords, type Variant } from '../../src/scenarios/index.ts'
import { project } from '../cli/helpers.ts'

test('a customer who tries twice: orders that break a rule, those that need an assumption to fail, and what they leave behind', async () => {
  const dir = join(import.meta.dirname, 'retry'), doc = JSON.parse(readFileSync(join(dir, 'map.json'), 'utf8')) as MapDoc, full = parseTransitions(await exportTransitions(dir))
  const off = parseTransitions(await exportTransitions(dir, { off: ['no_repeats'] })), without: Variant[] = [{ id: 'no_repeats', map: off }], b = makeBrief(full, doc, scenarioWords.en, without)
  const walk = (map: typeof full, o: Order) => {
    let at = map.start
    for (const step of o.order) { const r = map.next.get(at)!.get(step)![0]!; assert.ok(r.accepted, `${step} in ${o.order.join(' > ')}`); at = r.to }
    assert.ok(map.marks!.get(at)!.breaks.includes(o.rule))
    for (const [k, v] of Object.entries(o.leaves)) assert.equal(map.states.get(at)![k], v)
    assert.ok(!('faults' in o.leaves))
  }
  for (const o of b.breaks) walk(full, o)
  for (const o of b.without) walk(off, o)
  // The two orders differ in what the records would show: which payment holds the booking.
  assert.deepEqual(b.breaks.map((o) => [o.rule, o.leaves['booked by payment']]).sort(), [['money_used', 1], ['money_used', 2]])
  assert.deepEqual(b.without.map((o) => [o.missing, o.rule]).sort(), [['no_repeats', 'booking_is_paid'], ['no_repeats', 'refund_once']])
  assert.ok(b.undecided!.some((u) => u.order.join() === 'holds,holds'))

  const one = makeBrief(full, doc, scenarioWords.en, without, { rule: 'refund_once' })
  assert.deepEqual([one.breaks, one.without.map((o) => o.rule), one.undecided], [[], ['refund_once'], undefined])
  const few = makeBrief(full, doc, scenarioWords.en, without, { count: 1 })
  assert.deepEqual([few.breaks.length, few.more.breaks, few.without.length, few.more.without], [1, 1, 1, 1])
})

test('the command answers in short, and for one rule', async () => {
  const b = project({}, true)
  await b.cli('example', 'double-charge')
  const all = await b.cli('scenarios', 'double-charge'), one = await b.cli('scenarios', 'double-charge', '--rule', 'cancelled_is_free', '--json')
  assert.equal(all.code, 0)
  assert.match(all.out, /^Orders that break a rule on the map as it is:\n- charged_once: a_asks > [\s\S]*credits charged=2[\s\S]*cancel_checks -> cancelled_is_free: /)
  assert.deepEqual([one.json.breaks, one.json.without.map((o: Order) => o.rule), 'scenarios' in one.json], [[], ['cancelled_is_free'], false])
  for (const bad of [['--rule', 'nope'], ['--rule', 'stuck', '--format', 'table'], ['--format', 'brief', '--top', '3']]) assert.equal((await b.cli('scenarios', 'double-charge', ...bad)).code, 2)
})
