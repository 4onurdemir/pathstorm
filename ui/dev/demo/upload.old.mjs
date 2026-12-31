/** Demo upload service. Used only to produce real proof runs for the fixtures. */
export async function finishUpload(id, bytes, { rows, files }) {
  const row = await rows.get(id)
  if (row.status !== 'active') {
    return 'stopped'
  }
  await files.put(id, bytes)
  await rows.update(id, { status: 'complete' })
  return 'complete'
}

export async function cancelUpload(id, { rows }) {
  await rows.updateWhere(id, { status: 'active' }, { status: 'cancelled' })
}

export async function cleanUp({ rows, files }) {
  for (const row of await rows.where({ status: 'cancelled' })) {
    await files.remove(row.id)
  }
}
