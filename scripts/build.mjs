/** Compiles src/ to dist/ and copies what the compiler does not: the driver files that users copy. dist/ui has its own build. */
import { spawnSync } from 'node:child_process'
import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dirname, '..'), dist = join(root, 'dist')
// Files of sources that are gone would otherwise stay in the package.
for (const entry of existsSync(dist) ? readdirSync(dist) : []) if (entry !== 'ui') rmSync(join(dist, entry), { recursive: true, force: true })
const done = spawnSync(process.execPath, [join(root, 'node_modules/typescript/bin/tsc'), '-p', join(root, 'tsconfig.json')], { stdio: 'inherit' })
if (done.status !== 0) process.exit(done.status ?? 1)
const from = join(root, 'src/bind/drivers'), to = join(dist, 'bind/drivers')
rmSync(to, { recursive: true, force: true })
mkdirSync(to, { recursive: true })
for (const file of readdirSync(from)) if (/\.(php|py|ts)$/.test(file)) cpSync(join(from, file), join(to, file))
chmodSync(join(dist, 'cli/main.js'), 0o755)
