import { z } from 'zod'
import { getFile, putFile, saveAs } from './storage'
import { downloadFile } from './cloud'
import { stamp, uid, localDay } from './tasks'
import type { Data } from './types'
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/)
const date = z.union([z.literal(''), z.iso.date()])
const time = z.string().regex(/^(?:([01]\d|2[0-3]):[0-5]\d)?$/)
const text = z.string()
const timestamp = z.iso.datetime()
const backupSchema = z.object({
  version: z.literal(1),
  files: z.record(id, text),
  profile: z.object({
    name: text,
    theme: z.enum(['light', 'dark', 'auto']),
    updatedAt: timestamp,
    categories: z.array(z.object({ id, name: text, icon: text, color: z.string().regex(/^#[0-9a-f]{6}$/i) })),
    notifications: z.object({
      enabled: z.boolean(),
      overdue: z.boolean(),
      morning: time,
      evening: time,
      sound: z.enum(['bell', 'none', 'chime']),
      siren: z.boolean().optional(),
      tone: z.enum(['pulse', 'siren', 'bell', 'system']).optional(),
      timezone: text,
    }),
  }),
  tasks: z.array(
    z.object({
      id,
      title: text.min(1),
      date,
      time,
      endTime: time.optional(),
      priority: z.enum(['low', 'medium', 'high']),
      categoryId: id,
      location: text,
      notes: text,
      subtasks: z.array(z.object({ id, title: text, done: z.boolean() })),
      attachments: z.array(
        z.object({
          id,
          name: text,
          size: z
            .number()
            .int()
            .min(0)
            .max(25 * 1024 ** 2),
          type: text,
        }),
      ),
      reminders: z.array(z.number().int().min(0).max(525600)),
      alarm: z.boolean().optional(),
      repeat: z
        .object({
          unit: z.enum(['day', 'week', 'month', 'year']),
          interval: z.number().int().min(1).max(365),
          weekdays: z.array(z.number().int().min(0).max(6)).optional(),
          until: date.optional(),
        })
        .optional(),
      seriesId: id.optional(),
      completedAt: timestamp.optional(),
      snoozeUntil: timestamp.optional(),
      createdAt: timestamp,
      updatedAt: timestamp,
    }),
  ),
})
export async function backup(user: string, data: Data) {
  const files: Record<string, string> = Object.create(null)
  for (const task of data.tasks)
    for (const ref of task.attachments) {
      if (files[ref.id] !== undefined) continue
      const file = (await getFile(user, ref.id)) || (user !== 'guest' && (await downloadFile(user, ref.id)))
      if (!file) throw new Error('Missing attachment. Reconnect before backing up.')
      files[ref.id] = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve((reader.result as string).split(',')[1])
        reader.onerror = reject
        reader.readAsDataURL(file)
      })
    }
  saveAs(
    new Blob([JSON.stringify({ version: 1, ...data, files })], { type: 'application/json' }),
    'myday-' + localDay() + '.backup.json',
  )
}
export async function restore(file: File, user: string, current: Data) {
  const parsed = backupSchema.safeParse(JSON.parse(await file.text()))
  if (!parsed.success) throw Error('Choose a valid MyDay backup.')
  const { tasks, profile, files } = parsed.data
  if (
    !confirm(
      'Restore ' +
        tasks.length +
        ' tasks and your profile? This replaces current tasks on this device and in the signed-in account.',
    )
  )
    return
  const ids = new Map<string, string>()
  for (const t of tasks)
    for (const f of t.attachments) {
      if (!ids.has(f.id)) {
        if (!Object.hasOwn(files, f.id)) throw Error('Missing backup attachment.')
        const bytes = Uint8Array.from(atob(files[f.id]), (c) => c.charCodeAt(0))
        if (bytes.length !== f.size) throw Error('Damaged attachment.')
        const key = uid()
        await putFile(user, key, new Blob([bytes], { type: 'application/octet-stream' }))
        ids.set(f.id, key)
      }
      f.id = ids.get(f.id)!
    }
  const updatedAt = stamp()
  const restored: Data = {
    tasks: tasks.map((t) => ({ ...t, updatedAt })),
    profile: {
      ...profile,
      updatedAt,
      notifications: {
        ...profile.notifications,
        enabled: current.profile.notifications.enabled,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      },
    },
  }
  const included = new Set(tasks.map((t) => t.id))
  for (const t of current.tasks)
    if (!included.has(t.id))
      restored.tasks.push({
        ...t,
        updatedAt,
        deletedAt: updatedAt,
        title: '',
        notes: '',
        subtasks: [],
        location: '',
        attachments: [],
      })
  return restored
}
