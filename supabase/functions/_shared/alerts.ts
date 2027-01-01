import { expandRepeats, type Recurring } from './recurrence.ts'

/** A pure scheduler shared by the offline app and the hosted dispatcher.
 * Task times are wall times in the profile's IANA zone. Snoozes are instants. */
export interface Alert {
  key: string
  title: string
  body: string
  taskId?: string
  siren?: boolean
}
export interface Settings {
  enabled: boolean
  timezone: string
  morning: string
  evening: string
  overdue: boolean
}
export interface ScheduledTask extends Recurring {
  title: string
  alarm?: boolean
  snoozeUntil?: string
}

const minute = 60_000
const clock = /^(?:[01]\d|2[0-3]):[0-5]\d$/
const day = /^\d{4}-\d{2}-\d{2}$/

function wallClock(now: Date, timezone: string) {
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone || 'UTC',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
  const project = (instant: number) => {
    const fields = Object.fromEntries(format.formatToParts(instant).map((p) => [p.type, p.value]))
    const date = fields.year + '-' + fields.month + '-' + fields.day
    return { date, ticks: Date.parse(date + 'T' + fields.hour + ':' + fields.minute + ':00Z') }
  }
  const current = Math.floor(now.valueOf() / minute) * minute
  const { date, ticks } = project(current)
  const offsets = new Set([ticks - current])
  for (const hours of [-24, 24]) {
    const time = current + hours * 60 * minute
    offsets.add(project(time).ticks - time)
  }
  // Resolve nearby wall times exactly like a local Date. Use the first
  // duplicate hour in autumn and advance through a missing hour in spring.
  const instant = (wall: number) => {
    if (offsets.size === 1 || Math.abs(ticks - wall) > 26 * 60 * minute || !Number.isFinite(wall)) {
      return wall - (ticks - current)
    }
    const candidates = Array.from(offsets, (offset) => wall - offset).sort((a, b) => a - b)
    return candidates.find((t) => project(t).ticks === wall) ?? candidates[candidates.length - 1]
  }
  return { date, instant, minutes: (ticks - Date.parse(date + 'T00:00:00Z')) / minute }
}

export function dueAlerts(
  tasks: ScheduledTask[],
  prefs: Settings,
  now = new Date(),
  inAppSiren = false,
): Alert[] {
  if (!prefs?.enabled && !inAppSiren) return []
  const wall = wallClock(now, prefs.timezone)
  const result: Alert[] = []
  const pending = expandRepeats(tasks, wall.date, now.toISOString(), wall.minutes).filter(
    (t) => t && !t.completedAt && !t.deletedAt && typeof t.title === 'string' && typeof t.id === 'string',
  )
  // Recheck the previous five minutes to tolerate timer throttling, cron jitter
  // and short outages. Each delivery target deduplicates stable event keys.
  const current = Math.floor(now.valueOf() / minute) * minute
  const inWindow = (t: number, at = current) => at >= t && at - t < 5 * minute

  for (const t of pending) {
    const snooze = Date.parse(t.snoozeUntil ?? '')
    const title = t.title.slice(0, 120)
    const siren = inAppSiren && t.alarm !== false && clock.test(t.time)
    if (inWindow(snooze, now.valueOf())) {
      if (prefs.enabled || siren)
        result.push({ key: t.id + ':snooze:' + snooze, title, body: 'Snoozed reminder', taskId: t.id, siren })
    }
    if (snooze > now.valueOf() || !day.test(t.date)) continue
    const time = clock.test(t.time) ? t.time : '23:59'
    const wallDue = Date.parse(t.date + 'T' + time + ':00Z')
    const due = wall.instant(wallDue)
    const key = t.id + ':' + due
    // A timed deadline rings independently of advance offsets and browser permissions.
    // A snooze that covers this deadline owns the alert, even if it ends in the same minute.
    if (siren && current === due && !(snooze >= due)) {
      result.push({ key: key + ':0', title, body: 'Due now', taskId: t.id, siren: true })
      continue
    }
    if (!prefs.enabled || snooze > now.valueOf() - 5 * minute) continue
    const when = t.date === wall.date ? 'at ' + time : 'on ' + t.date + ' at ' + time
    if (prefs.overdue && inWindow(due + minute)) {
      result.push({ key: key + ':overdue', title, body: 'Overdue · Due ' + when, taskId: t.id })
    } else if (current <= due && Array.isArray(t.reminders)) {
      const offsets = t.reminders.filter((n) => {
        if (!Number.isInteger(n) || n < 0) return false
        // Whole days keep the same local time. Shorter offsets count elapsed minutes.
        const days = Math.floor(n / 1440)
        const end = days ? wall.instant(wallDue - days * 1440 * minute) : due
        return inWindow(end - (n % 1440) * minute)
      })
      if (offsets.length) {
        result.push({
          key: key + ':' + Math.min(...offsets),
          title,
          body: current === due ? 'Due now' : 'Due ' + when,
          taskId: t.id,
        })
      }
    }
  }

  if (!prefs.enabled) return result
  for (const period of ['morning', 'evening'] as const) {
    const time = prefs[period]
    if (!clock.test(time) || !inWindow(wall.instant(Date.parse(wall.date + 'T' + time + ':00Z')))) continue
    const selected = pending
      .filter((t) => t.date === wall.date || (period === 'evening' && (!t.date || t.date < wall.date)))
      .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))
    const count = selected.length
    const titles = selected
      .slice(0, 3)
      .map((t) => t.title)
      .join(' · ')
      .slice(0, 160)
    const summary = period === 'morning' ? ' today' : ' still pending'
    result.push({
      key: period + ':' + wall.date,
      title: period === 'morning' ? 'Today’s schedule' : 'Evening check-in',
      body: count
        ? count + (count === 1 ? ' task' : ' tasks') + summary + ' · ' + titles
        : 'All clear for today.',
    })
  }
  return result
}
