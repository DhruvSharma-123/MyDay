import { nativeSave } from './nativeFiles'
import { openDB } from 'idb'
import type { Data } from './types'
import { mergeData } from './tasks'
const db = openDB('myday-v1', 1, {
  upgrade(db) {
    db.createObjectStore('lists')
    db.createObjectStore('attachments')
  },
})
export async function readData(user: string): Promise<Data | undefined> {
  return (await db).get('lists', user)
}
export async function persist(user: string, data: Data) {
  const tx = (await db).transaction('lists', 'readwrite')
  const current: Data | undefined = await tx.store.get(user)
  const value = current ? mergeData(current, data) : data
  await tx.store.put(value, user)
  await tx.done
  return value
}
export async function putFile(user: string, id: string, file: Blob) {
  await (await db).put('attachments', file, [user, id])
}
export async function getFile(user: string, id: string): Promise<Blob | undefined> {
  return (await db).get('attachments', [user, id])
}
export function saveAs(file: Blob, name: string) {
  if (nativeSave(file, name)) return
  const a = document.createElement('a')
  a.href = URL.createObjectURL(file)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}
