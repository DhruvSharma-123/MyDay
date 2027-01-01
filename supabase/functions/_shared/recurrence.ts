/** Shared by the app and the closed-app scheduler. Dates are calendar dates,
 * independent of the host's time zone. Never mutate or replace old instances. */
export interface Recurring {
  id: string
  date: string
  time: string
  seriesId?: string
  repeat?: {
    unit: 'day' | 'week' | 'month' | 'year'
    interval: number
    weekdays?: number[]
    until?: string
  }
  completedAt?: string
  deletedAt?: string
  updatedAt?: string
  reminders: number[]
  subtasks?: { done: boolean }[]
}

const day = /^\d{4}-\d{2}-\d{2}$/
const dayMs = 86_400_000
const series = (t: Recurring) => t.seriesId || t.id

export function nextDate(t: Recurring): string | undefined {
  if (!t.repeat || !day.test(t.date)) return
  const { unit, interval, weekdays, until } = t.repeat
  if (!Number.isInteger(interval) || interval < 1) return
  const base = new Date(t.date + 'T00:00:00Z')
  if (!Number.isFinite(base.valueOf())) return
  if (unit === 'day') {
    base.setUTCDate(base.getUTCDate() + interval)
  } else if (unit === 'week') {
    const days = Array.isArray(weekdays)
      ? weekdays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6).sort((a, b) => a - b)
      : []
    const d = base.getUTCDay()
    const delta = days.length ? (days.find((v) => v > d) ?? days[0] + 7 * interval) - d : 7 * interval
    base.setUTCDate(base.getUTCDate() + delta)
  } else if (unit === 'month' || unit === 'year') {
    const n = base.getUTCDate()
    base.setUTCDate(1)
    base.setUTCMonth(base.getUTCMonth() + interval * (unit === 'month' ? 1 : 12))
    const end = new Date(base)
    end.setUTCMonth(end.getUTCMonth() + 1, 0)
    base.setUTCDate(Math.min(n, end.getUTCDate()))
  } else return
  if (!Number.isFinite(base.valueOf()) || base.getUTCFullYear() > 9999) return
  const date = base.toISOString().slice(0, 10)
  return date > t.date && (!until || date <= until) ? date : undefined
}

export function createOccurrence<T extends Recurring>(task: T, date: string, at: string): T {
  const seriesId = series(task)
  return {
    ...task,
    seriesId,
    id: seriesId + '_' + date,
    date,
    subtasks: task.subtasks?.map((s) => ({ ...s, done: false })),
    snoozeUntil: undefined,
    completedAt: undefined,
    deletedAt: undefined,
    createdAt: at,
    updatedAt: at,
  }
}

function position(t: Recurring) {
  // The generated ID preserves ordinal position even if an earlier item is
  // moved to another day. Older versions used random IDs, so fall back to date.
  if (t.id === series(t)) return ''
  const original = t.id.slice(series(t).length + 1)
  return t.id.startsWith(series(t) + '_') && day.test(original) ? original : t.date
}

function tails<T extends Recurring>(tasks: T[]) {
  const last = new Map<string, T>()
  for (const t of tasks) {
    if (!t || !t.id || (!t.seriesId && !t.repeat)) continue
    const current = last.get(series(t))
    if (!current || position(current) < position(t)) last.set(series(t), t)
  }
  return last
}

export function isSeriesTail<T extends Recurring>(tasks: T[], task: T): boolean {
  const last = tails(tasks).get(series(task))
  return !!last && last.id === task.id && !!last.repeat && !last.deletedAt && !last.completedAt
}

// Jump over old imports arithmetically. Keep one complete period before the
// cutoff so multi-weekday rules can still include the first eligible day.
function fastForward<T extends Recurring>(tail: T, cutoff: number): T {
  const rule = tail.repeat
  if (!rule || !Number.isInteger(rule.interval) || rule.interval < 1 || !day.test(tail.date)) return tail
  const start = new Date(tail.date + 'T00:00:00Z')
  if (!Number.isFinite(start.valueOf()) || start.valueOf() >= cutoff) return tail
  if (rule.unit === 'day' || rule.unit === 'week') {
    const stride = (rule.unit === 'day' ? 1 : 7) * rule.interval * dayMs
    const jumps = Math.floor((cutoff - start.valueOf()) / stride) - 1
    if (jumps < 1) return tail
    start.setTime(start.valueOf() + stride * jumps)
  } else {
    const target = new Date(cutoff)
    const months =
      (target.getUTCFullYear() - start.getUTCFullYear()) * 12 + target.getUTCMonth() - start.getUTCMonth()
    const stride = rule.interval * (rule.unit === 'year' ? 12 : 1)
    const jumps = Math.floor(months / stride) - 1
    if (jumps < 1) return tail
    // Preserve month-end clamping while skipping repeated month lengths.
    let n = start.getUTCDate()
    start.setUTCDate(1)
    for (let i = 1; n > 28 && i <= Math.min(jumps, 48); i++) {
      const end = new Date(start)
      end.setUTCMonth(end.getUTCMonth() + stride * i + 1, 0)
      n = Math.min(n, end.getUTCDate())
    }
    start.setUTCMonth(start.getUTCMonth() + stride * jumps)
    start.setUTCDate(n)
  }
  return { ...tail, date: start.toISOString().slice(0, 10) }
}

/** Return the original array by identity if nothing is due. Include tombstones
 * in tasks, otherwise deleted series tails could be mistaken for missed work. */
export function expandRepeats<T extends Recurring>(
  tasks: T[],
  today: string,
  nowISO: string,
  wallMinutes?: number,
): T[] {
  const now = new Date(nowISO)
  const minutes = wallMinutes ?? now.getHours() * 60 + now.getMinutes()
  const midnight = Date.parse(today + 'T00:00:00Z')
  if (!Number.isFinite(midnight) || !Number.isFinite(minutes)) return tasks
  const cutoff = midnight - 29 * dayMs
  const first = new Date(cutoff).toISOString().slice(0, 10)
  const extra: T[] = []
  const known = new Set(tasks.map((t) => t?.id))
  for (const tail of tails(tasks).values()) {
    if (tail.deletedAt || tail.completedAt || !tail.repeat) continue
    const lead = (Array.isArray(tail.reminders) ? tail.reminders : []).reduce(
      (max, n) => (Number.isInteger(n) && n <= 525600 ? Math.max(max, n) : max),
      0,
    )
    const [h, m] = (
      typeof tail.time === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(tail.time) ? tail.time : '23:59'
    )
      .split(':')
      .map(Number)
    const daysAhead = Math.max(0, Math.floor((minutes + lead - h * 60 - m) / 1440))
    if (!Number.isFinite(daysAhead)) continue
    const through = new Date(midnight + daysAhead * dayMs).toISOString().slice(0, 10)
    let item = fastForward(tail, cutoff)
    // Only the latest instance generates work. Synthetic versions inherit
    // the original version so an offline catch-up cannot overwrite later edits.
    for (let date = nextDate(item); date && date <= through; date = nextDate(item)) {
      if (date < first) {
        item = { ...item, date }
        continue
      }
      const next = createOccurrence(item, date, tail.updatedAt || nowISO)
      if (known.has(next.id)) break
      extra.push(next)
      known.add(next.id)
      item = next
    }
  }
  return extra.length ? [...tasks, ...extra] : tasks
}
