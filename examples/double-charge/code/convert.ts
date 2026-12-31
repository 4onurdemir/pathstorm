// The code the map describes. A page can be asked for from the editor and from the batch screen.
// `tx` runs several statements as one transaction, `queue` is a job queue in another process.
import { db, tx, queue } from './platform'

export async function ask(user: string, page: string, door: string): Promise<string> {
  const job = await tx(async (t) => {
    await t.run('SELECT id FROM users WHERE id = ? FOR UPDATE', user)
    const ready = await t.one("SELECT id FROM jobs WHERE page = ? AND status = 'done'", page)
    if (ready) return { id: ready.id, fresh: false }   // converted before: free
    const id = await t.insert("INSERT INTO jobs (page, door, status) VALUES (?, ?, 'opened')", page, door)
    return { id, fresh: true }
  })
  if (job.fresh) await launch(job.id)
  return job.id
}

async function launch(id: string) {
  await queue.push('convert', { id })
  await db.run("UPDATE jobs SET status = 'running' WHERE id = ? AND status = 'opened'", id)
}

export async function finished(id: string, result: string) {   // called by the worker
  await tx(async (t) => {
    const done = await t.run("UPDATE jobs SET status = 'done', result = ? WHERE id = ? AND status = 'running'", result, id)
    if (done.changed === 1) await t.run('INSERT INTO charges (job, credits) VALUES (?, 1)', id)
  })
}

export async function poll(id: string, door: string) {   // every two seconds from the browser
  const job = await db.one('SELECT status, door, opened FROM jobs WHERE id = ?', id)
  if (job.status === 'opened' && job.door === door && olderThan(job.opened, '5 minutes')) {
    await db.run("UPDATE jobs SET status = 'closed' WHERE id = ? AND status = 'opened'", id)   // never reached the queue
    return 'ask again'
  }
  return job.status
}

export async function cancel(id: string): Promise<string> {
  const done = await db.run("UPDATE jobs SET status = 'closed' WHERE id = ? AND status IN ('opened', 'running')", id)
  return done.changed === 1 ? 'cancelled' : 'too late, here is the page'
}

declare function olderThan(at: string, span: string): boolean
