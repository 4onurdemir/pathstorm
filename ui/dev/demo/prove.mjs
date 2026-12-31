/** node prove.mjs <old|fixed> <overlapped|serial>. Exit 1 when the rule is seen broken. */
const [version, mode] = process.argv.slice(2)
const { finishUpload, cancelUpload } = await import(`./upload.${version}.mjs`)

const table = new Map([[1, { id: 1, status: 'active' }]])
const disk = new Map()
let atSave = () => {}
const reachedSave = new Promise((r) => { atSave = r })
let release = () => {}
const mayFinish = new Promise((r) => { release = r })
const matches = (row, want) => Object.entries(want).every(([k, v]) => row[k] === v)
const deps = {
  rows: {
    get: async (id) => ({ ...table.get(id) }),
    update: async (id, patch) => void Object.assign(table.get(id), patch),
    updateWhere: async (id, want, patch) => matches(table.get(id), want) && !!Object.assign(table.get(id), patch),
    where: async (want) => [...table.values()].filter((r) => matches(r, want)),
  },
  files: {
    put: async (id, bytes) => { disk.set(id, bytes); atSave(); if (mode === 'overlapped') await mayFinish },
    remove: async (id) => void disk.delete(id),
  },
}
const log = (s) => console.log(s)
if (mode === 'overlapped') {
  const running = finishUpload(1, 'bytes', deps)
  await reachedSave
  log('server   checked the row, file saved, paused before the last write')
  await cancelUpload(1, deps)
  log(`user     cancelled, row is "${table.get(1).status}"`)
  release()
  log(`server   continued, finishUpload returned "${await running}"`)
} else {
  await cancelUpload(1, deps)
  log(`user     cancelled, row is "${table.get(1).status}"`)
  log(`server   then ran, finishUpload returned "${await finishUpload(1, 'bytes', deps)}"`)
}
const { status } = table.get(1)
log(`observed row "${status}", file ${disk.has(1) ? 'on disk' : 'not on disk'}`)
const broken = status !== 'cancelled' || disk.has(1)
log(broken ? 'FAIL     a cancelled upload came back as complete' : 'PASS     the upload stayed cancelled')
process.exit(broken ? 1 : 0)
