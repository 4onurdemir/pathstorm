#!/usr/bin/env node
/**
 * Does the current engine still give the recorded answers? Compares verdict, states, transitions, depth,
 * and the length of the shortest way to every broken rule and to stuck work.
 *
 *   node scripts/engine-compat.mjs            compare with tests/engine/recorded.json
 *   node scripts/engine-compat.mjs --record   write it; only after the numbers were checked by hand
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { exploreMap } from '../src/engine/explore.ts'
import { COUNTERS, COUNTERS_DOC, writeMap } from '../src/engine/selftest.ts'
import { currentEngine } from '../src/engine/version.ts'

const root = join(import.meta.dirname, '..'), file = join(root, 'tests/engine/recorded.json')
const work = mkdtempSync(join(tmpdir(), 'engine-compat-'))
const made = (name, blood) => { mkdirSync(join(work, name)); return writeMap(join(work, name), COUNTERS_DOC, blood) }
try {
  const counters = await made('counters', COUNTERS)
  const deep = await made('two-starts', COUNTERS.replace('[State { a: 0, b: 0, c: 0 }]', '[State { a: 0, b: 0, c: 0 }, State { a: 5, b: 0, c: 9 }, State { a: 0, b: 0, c: 0 }]'))
  // file-upload was recorded again when its map was corrected (the cleanup job reads a whole list and removes it one by one);
  // the engine had not changed.
  const cases = [
    ['counters', counters, {}], ['counters, 999 states', counters, { maxStates: 999 }], ['counters, two starts', deep, {}],
    ['template', join(root, 'engine/template'), {}], ['file-upload', join(root, 'examples/file-upload'), {}],
    ['double-charge', join(root, 'examples/double-charge'), {}], ['double-charge, first fix', join(root, 'examples/double-charge'), { after: ['reuse'] }],
  ]
  const now = {}
  for (const [name, dir, opts] of cases) {
    const r = await exploreMap(dir, { withoutApproval: true, runDir: null, ...opts })
    now[name] = r.explorations.map((e) => ({
      variant: e.variant, verdict: e.verdict, states: e.states, edges: e.edges, depth: e.depth,
      ways: Object.fromEntries([...e.rules.filter((x) => x.path).map((x) => [x.id, x.path.length]), ...(e.stuck.count ? [['stuck', e.stuck.path.length]] : [])]),
      ...(e.verdict === 'BROKEN_MAP' ? { reason: e.reason } : {}),
    }))
  }
  if (process.argv.includes('--record')) { writeFileSync(file, `${JSON.stringify(now, null, 1)}\n`); console.log(`recorded with engine ${currentEngine}`) }
  else {
    const want = JSON.parse(readFileSync(file, 'utf8'))
    let bad = 0
    for (const name of new Set([...Object.keys(want), ...Object.keys(now)])) {
      const same = JSON.stringify(want[name]) === JSON.stringify(now[name])
      if (!same) bad++
      console.log(same ? `ok   ${name}` : `FAIL ${name}\n  recorded ${JSON.stringify(want[name])}\n  now      ${JSON.stringify(now[name])}`)
    }
    console.log(bad ? `engine ${currentEngine}: ${bad} of ${Object.keys(want).length} differ` : `engine ${currentEngine} gives the recorded answers`)
    process.exitCode = bad ? 1 : 0
  }
} finally { rmSync(work, { recursive: true, force: true }) }
