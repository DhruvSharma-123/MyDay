import { format, parseISO } from 'date-fns'
import { createOccurrence, isSeriesTail, nextDate } from '../supabase/functions/_shared/recurrence'
export { nextDate }
import type { Data, Task, Filter, Profile } from './types'

export const localDay = (date = new Date()) => format(date, 'yyyy-MM-dd')
export const uid = () => crypto.randomUUID()
export const stamp = () => new Date().toISOString()
export const clockLabel = (time: string) =>
  time ? format(parseISO('2024-01-01T' + time), 'h:mm a') : 'All day'
export function newTask(date = localDay(), time = ''): Task {
  const createdAt = stamp()
  return {
    id: uid(),
    title: '',
    date,
    time,
    categoryId: 'personal',
    priority: 'medium',
    notes: '',
    location: '',
    subtasks: [],
    attachments: [],
    reminders: [10],
    createdAt,
    updatedAt: createdAt,
  }
}
export function emptyData(): Data {
  return {
    tasks: [],
    profile: {
      name: '',
      theme: 'auto',
      updatedAt: new Date(0).toISOString(),
      categories: [
        { id: 'personal', icon: 'User', name: 'Personal', color: '#337df9' },
        { id: 'work', icon: 'Briefcase', name: 'Work', color: '#9255e9' },
        { id: 'study', icon: 'GraduationCap', name: 'Study', color: '#f08a17' },
        { id: 'health', icon: 'Heart', name: 'Health', color: '#ed4473' },
      ],
      notifications: {
        enabled: false,
        morning: '08:00',
        evening: '19:00',
        overdue: true,
        sound: 'chime',
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      },
    },
  }
}
export const due = (t: Task) => (t.date ? new Date(t.date + 'T' + (t.time || '23:59')).getTime() : Infinity)
export const isOverdue = (t: Task, now: Date) => !t.completedAt && due(t) < now.getTime()
export function filterTasks(tasks: Task[], filter: Filter, now: Date) {
  const day = localDay(now)
  return tasks.filter(
    (t) =>
      !t.deletedAt &&
      (filter === 'all' ||
        (filter === 'today'
          ? t.date === day
          : filter === 'pending'
            ? !t.completedAt
            : filter === 'completed'
              ? !!t.completedAt
              : filter === 'overdue'
                ? isOverdue(t, now)
                : !t.completedAt && t.date > day)),
  )
}
export function toggleTask(tasks: Task[], task: Task, now = stamp()): Task[] {
  const seriesId = task.seriesId || task.id
  const date = !task.completedAt && nextDate(task)
  const result = tasks.map((t) =>
    t.id === task.id
      ? {
          ...t,
          seriesId: t.repeat ? seriesId : t.seriesId,
          updatedAt: now,
          snoozeUntil: undefined,
          completedAt: t.completedAt ? undefined : now,
        }
      : t,
  )
  if (date && isSeriesTail(tasks, task)) {
    const next = createOccurrence(task, date, now)
    if (!tasks.some((t) => t.id === next.id)) result.push(next)
  }
  return result
}
export function mergeData(local: Data, remote: Data): Data {
  const tasks = new Map(local.tasks.map((t) => [t.id, t]))
  for (const t of remote.tasks) {
    const previous = tasks.get(t.id)
    if (!previous || previous.updatedAt < t.updatedAt) tasks.set(t.id, t)
  }
  const profile: Profile = local.profile.updatedAt < remote.profile.updatedAt ? remote.profile : local.profile
  return { tasks: [...tasks.values()], profile }
}
