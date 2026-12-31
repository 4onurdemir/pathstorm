/** Self test: maps whose answers are known by hand, each with a planted fault and a sound twin. */
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { exploreMap } from '../engine/index.ts'
import { kitRoot } from '../engine/compile.ts'
import { selftest as knownNumbers } from '../engine/selftest.ts'
import type { SelfCheck } from './tools.ts'

type Twin = { name: string; find?: string; put?: string; want: string }
/** The template's coupon map, sound as it ships, then with one protection taken out at a time. */
const TWINS: Twin[] = [
  { name: 'sound twin: coupon with lock and transaction', want: 'NO_BUG_PATH' },
  { name: 'planted fault: the row lock is missing', find: 'if w.lock && s.a == Req.SawFree { return .No }', put: '', want: 'POSSIBLE_BUG one_discount' },
  { name: 'planted fault: a crash leaves half of the work', find: 'if !w.tx { s.used = true }', put: 's.used = true', want: 'POSSIBLE_BUG refused_only_if_used' },
]

export async function selftest(): Promise<{ ok: boolean; checks: SelfCheck[] }> {
  const { checks } = await knownNumbers()
  for (const twin of TWINS) {
    const dir = await mkdtemp(join(tmpdir(), 'map-twin-'))
    try {
      await cp(join(kitRoot, 'template'), dir, { recursive: true })
      if (twin.find) {
        const source = await readFile(join(dir, 'map.blood'), 'utf8')
        if (!source.includes(twin.find)) { checks.push({ name: twin.name, got: 'the fault could not be planted', ok: false }); continue }
        await writeFile(join(dir, 'map.blood'), source.replace(twin.find, () => twin.put!))
      }
      const [e] = (await exploreMap(dir, { withoutApproval: true, runDir: null, tables: false })).explorations
      const broken = e!.rules.filter((r) => r.outcome === 'broken').map((r) => r.id)
      const got = [e!.verdict, ...broken].join(' ')
      checks.push({ name: twin.name, got, ok: got === twin.want })
    } finally { await rm(dir, { recursive: true, force: true }) }
  }
  return { ok: checks.every((c) => c.ok), checks }
}
