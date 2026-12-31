import { renameSync } from 'node:fs'

/**
 * Puts a finished file in the place of another in one move. On Windows this is refused for a moment while
 * somebody reads the old file or a virus scanner looks at the new one, so it is tried again for two seconds.
 */
export function moveOver(from: string, to: string): void {
  for (let wait = 5; ; wait *= 2) {
    try { return renameSync(from, to) } catch (e) {
      if (process.platform !== 'win32' || wait > 1500 || !['EPERM', 'EACCES', 'EBUSY'].includes((e as NodeJS.ErrnoException).code ?? '')) throw e
    }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, wait)
  }
}
