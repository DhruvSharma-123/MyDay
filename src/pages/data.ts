import {
  addDays,
  differenceInCalendarDays,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  parseISO,
  startOfMonth,
  startOfWeek,
} from 'date-fns'
import { localDay, nextDate } from '../tasks'
import type { Task } from '../types'

export type View = 'Month' | 'Week' | 'Day'
export type Occurrence = { task: Task; date: string; projected: boolean }

export function visibleDays(selected: Date, view: View) {
  if (view === 'Day') return [selected]
  return eachDayOfInterval({
    start: startOfWeek(view === 'Month' ? startOfMonth(selected) : selected),
    end: endOfWeek(view === 'Month' ? endOfMonth(selected) : selected),
  })
}

export function chronological(a: Task, b: Task) {
  const left = (a.date || '9999-12-31') + 'T' + (a.time || '23:59')
  const right = (b.date || '9999-12-31') + 'T' + (b.time || '23:59')
  return left < right ? -1 : left > right ? 1 : 0
}

export function activeSeries(tasks: Task[]) {
  // Reopening an older occurrence doesn't remove later tasks the user may have
  // edited. Only the latest materialized occurrence in a series forecasts dates.
  const tails = new Map<string, Task>()
  for (const task of tasks) {
    if (task.deletedAt || !task.date) continue
    const series = task.seriesId || task.id
    if (task.date > (tails.get(series)?.date || '')) tails.set(series, task)
  }
  return new Set(Array.from(tails.values()).filter((t) => !!t.repeat && !t.completedAt))
}

export function occurrences(tasks: Task[], days: Date[]) {
  const result = new Map<string, Occurrence[]>()
  if (!days.length) return result
  const first = localDay(days[0])
  const last = localDay(days[days.length - 1])
  const repeating = activeSeries(tasks)
  for (const task of tasks) {
    if (!task.date || task.deletedAt || task.date > last) continue
    const projects = repeating.has(task)
    if (task.date < first && (!projects || (task.repeat?.until && task.repeat.until < first))) continue
    let date: string | undefined = task.date
    if (date < first && projects && task.repeat && ['day', 'week'].includes(task.repeat.unit)) {
      const step = task.repeat.interval * (task.repeat.unit === 'week' ? 7 : 1)
      const base = parseISO(date)
      // Leave the previous cycle intact for weekday rules.
      const jump = Math.floor(differenceInCalendarDays(days[0], base) / step) - 1
      if (step > 0 && jump > 0) date = localDay(addDays(base, step * jump))
    }
    while (date && date <= last) {
      if (date >= first) {
        const events = result.get(date) ?? []
        events.push({ task, date, projected: date !== task.date })
        result.set(date, events)
      }
      if (!projects) break
      const following: string | undefined = nextDate({ ...task, date })
      if (!following || following <= date) break
      date = following
    }
  }
  for (const entries of result.values()) {
    entries.sort((a, b) => a.task.time.localeCompare(b.task.time))
  }
  return result
}

export function streaks(completedDays: Set<string>, now: Date) {
  const today = localDay(now)
  const yesterday = localDay(addDays(now, -1))
  const days = Array.from(completedDays)
    .filter((d) => d <= today)
    .sort()
  let previous = ''
  let current = 0
  let best = 0
  for (const day of days) {
    const preceding = localDay(addDays(new Date(day + 'T12:00:00'), -1))
    current = preceding === previous ? current + 1 : 1
    best = Math.max(best, current)
    previous = day
  }
  return { current: previous === today || previous === yesterday ? current : 0, best }
}

export function activity(tasks: Task[], now: Date, period: number) {
  const completed = tasks.filter((t) => !t.deletedAt && t.completedAt && +new Date(t.completedAt) <= +now)
  const days = new Map<string, number>()
  const categories = new Map<string, number>()
  const start = localDay(addDays(now, 1 - period))
  let total = 0
  for (const task of completed) {
    const day = localDay(new Date(task.completedAt!))
    days.set(day, (days.get(day) ?? 0) + 1)
    if (day >= start) {
      total += 1
      categories.set(task.categoryId, (categories.get(task.categoryId) ?? 0) + 1)
    }
  }
  const chart = Array.from({ length: period }, (_, index) => {
    const date = addDays(now, 1 - period + index)
    return { date, count: days.get(localDay(date)) || 0 }
  })
  return {
    total,
    chart,
    categories: Array.from(categories.entries()).sort((a, b) => b[1] - a[1]),
    activeDays: chart.filter((day) => day.count).length,
    ...streaks(new Set(days.keys()), now),
  }
}
