/** Loaded into a program under test: makes chosen file moves slow, or ends the program there without any warning, as kill -9 does. */
import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'

const { SLOW_MS, KILL_BEFORE, KILL_AFTER, KILL_AT_COPY } = process.env
const rename = fs.renameSync, copy = fs.copyFileSync, cp = fs.cpSync
const die = () => { process.kill(process.pid, 'SIGKILL'); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5000) }
let copies = 0
fs.renameSync = (from, to) => {
  if (KILL_BEFORE && new RegExp(KILL_BEFORE).test(to)) die()
  if (SLOW_MS) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Number(SLOW_MS))
  rename(from, to)
  if (KILL_AFTER && new RegExp(KILL_AFTER).test(to)) die()
}
const counted = (real) => (...a) => { if (KILL_AT_COPY && /documents/.test(String(a[1])) && ++copies === Number(KILL_AT_COPY)) die(); return real(...a) }
fs.copyFileSync = counted(copy)
fs.cpSync = counted(cp)
syncBuiltinESMExports()
