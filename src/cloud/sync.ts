import type { Data, Profile, Task } from '../types'
import { getFile, putFile } from '../storage'
import { assertUser } from './client'

type RecordRow = { record_id: string; payload: Task | Profile }
const bucket = 'myday-attachments'
const chunk = 200

function objectPath(owner: string, id: string) {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) throw new Error('Invalid file ID')
  return owner + '/' + id
}

export async function downloadFile(userId: string, id: string): Promise<Blob> {
  const db = await assertUser(userId)
  const { data, error } = await db.storage.from(bucket).download(objectPath(userId, id))
  if (error) throw error
  await putFile(userId, id, data)
  return data
}

async function readAll(userId: string) {
  const db = await assertUser(userId)
  const records = new Map<string, Task | Profile>()
  let cursor = ''
  for (;;) {
    const { data, error } = await db
      .from('myday_records')
      .select('record_id,payload')
      .eq('user_id', userId)
      .gt('record_id', cursor)
      .order('record_id')
      .limit(chunk)
    if (error) throw error
    if (!data.length) return records
    for (const row of data as RecordRow[]) records.set(row.record_id, row.payload)
    cursor = data[data.length - 1].record_id
    if (data.length < chunk) return records
  }
}

function fileSet(records: Map<string, Task | Profile>) {
  const ids = new Set<string>()
  for (const entry of records.values()) {
    if ('attachments' in entry && !entry.deletedAt) {
      for (const att of entry.attachments) ids.add(att.id)
    }
  }
  return ids
}

export async function sync(userId: string, data: Data): Promise<Data> {
  const db = await assertUser(userId)
  let remote = await readAll(userId)
  const uploaded = fileSet(remote)
  const changes: RecordRow[] = []
  const originals = [...uploaded]
  for (const item of [data.profile, ...data.tasks]) {
    const id = 'id' in item ? 'task:' + item.id : 'profile'
    const existing = remote.get(id)
    if (existing && Date.parse(item.updatedAt) <= Date.parse(existing.updatedAt)) continue
    if ('attachments' in item && !item.deletedAt) {
      for (const file of item.attachments) {
        if (uploaded.has(file.id)) continue
        const bytes = await getFile(userId, file.id)
        if (!bytes) throw new Error('An attached file is missing on this device.')
        const { error } = await db.storage.from(bucket).upload(objectPath(userId, file.id), bytes, {
          contentType: 'application/octet-stream',
          upsert: false,
        })
        // Immutable attachment IDs make uploads safe to retry after interrupted writes.
        if (
          error &&
          String('statusCode' in error ? error.statusCode : '') !== '409' &&
          !/already exists/i.test(error.message)
        )
          throw error
        uploaded.add(file.id)
      }
    }
    const payload =
      'deletedAt' in item && item.deletedAt
        ? { ...item, title: '', notes: '', location: '', attachments: [], subtasks: [] }
        : item
    changes.push({ record_id: id, payload })
  }
  for (let i = 0; i < changes.length; i += chunk) {
    // The server checks the version again under a row lock, so concurrent
    // devices cannot silently replace a newer record with a stale one.
    const { error } = await db.rpc('myday_merge', {
      owner: userId,
      patches: changes.slice(i, i + chunk),
    })
    if (error) throw error
  }
  if (changes.length) {
    remote = await readAll(userId)
    const active = fileSet(remote)
    const removed = originals.filter((id) => !active.has(id))
    if (removed.length) {
      const { error } = await db.storage.from(bucket).remove(removed.map((id) => objectPath(userId, id)))
      if (error) throw error
    }
  }
  const tasks: Task[] = []
  for (const [key, entry] of remote) {
    if (key.startsWith('task:') && 'id' in entry) tasks.push(entry)
  }
  return { tasks, profile: (remote.get('profile') as Profile) ?? data.profile }
}
