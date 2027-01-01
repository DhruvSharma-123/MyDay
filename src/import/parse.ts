import * as chrono from 'chrono-node'
import { localDay, newTask } from '../tasks'
import type { Priority, Repeat, Task } from '../types'

export type Candidate = { task: Task; issues: string[]; source: string; categoryName?: string }
export const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const dayPattern =
  /\b(sun(?:day)?|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:rs?(?:day)?)?|fri(?:day)?|sat(?:urday)?)\b/gi

export function weekday(value: string) {
  return weekdays.findIndex((name) => value.trim().slice(0, 3).toLowerCase() === name.toLowerCase())
}

export function nextWeekday(index: number, reference: Date) {
  const date = new Date(reference)
  date.setDate(date.getDate() + ((index - date.getDay() + 7) % 7))
  return date
}

export function localTime(value: Date) {
  return value.toTimeString().slice(0, 5)
}

export function cleanDate(value: unknown) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(value)) return ''
  const date = new Date(value + 'T12:00')
  return Number.isFinite(+date) && localDay(date) === value ? value : ''
}

export function cleanTime(value: unknown) {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : ''
}

export function priorityOf(text: string): Priority {
  return /\b(?:high|urgent|important|asap|critical)\b|!!/i.test(text)
    ? 'high'
    : /\b(?:low|optional)\b/i.test(text)
      ? 'low'
      : 'medium'
}

export function repeatOf(line: string): Repeat | undefined {
  const interval = /\b(?:each|every) other\b/i.test(line)
    ? 2
    : Math.max(1, Math.min(365, Number(line.match(/\bevery\s+(\d+)\b/i)?.[1]) || 1))
  if (/\bevery\s+weekdays?\b|\bweekdays\b/i.test(line))
    return { interval, unit: 'week', weekdays: [1, 2, 3, 4, 5] }
  if (/\bevery\s+weekends?\b|\bweekends\b/i.test(line)) return { interval, unit: 'week', weekdays: [0, 6] }
  const days = [...new Set(line.match(dayPattern)?.map(weekday))]
  if (days.length && /\b(?:every|each|weekly|repeat|recurring)\b/i.test(line))
    return { interval, unit: 'week', weekdays: days }
  const unit =
    line.match(/\b(?:each|every)\s+(?:(?:\d+|other)\s+)?(day|week|month|year)s?\b/i)?.[1] ??
    line.match(/\b(dai|week|month|year)ly\b/i)?.[1]?.replace(/dai/i, 'day')
  if (unit) return { interval, unit: unit.toLowerCase() as Repeat['unit'] }
}

export function parseLine(raw: string, reference: Date, source = 'Text'): Candidate | undefined {
  let line = raw.trim().replace(/^(?:[-*•–▪✓☐]+\s*|\d{1,3}[.)]\s+|\[[ xX]?\]\s*)/u, '')
  if (!line) return
  if (line.length > 4000)
    throw Error('A line exceeds 4,000 characters. Split the schedule into individual tasks.')
  const issues: string[] = []
  const instructions = line.match(/(?:\s+(?:—|\|)\s+|(?:^|\s)(?:notes?|instructions?):\s*)(.+)$/i)
  if (instructions) line = line.slice(0, instructions.index).trim()
  const priority = priorityOf(line)
  const repeat = repeatOf(line)
  line = line
    .replace(
      /\b(?:(?:high|low|medium)\s+priority|priority\s*[:=]?\s*(?:high|medium|low)|urgent|asap)\b|\[(?:high|low|medium)\]|!!+/gi,
      '',
    )
    .replace(
      /\b(?:(?:each|every)\s+(?:(?:\d+|other)\s+)?(?:day|week|month|year)s?|(?:dai|week|month|year)ly|every other|each other|every|each|weekdays?|weekends?)\b/gi,
      ' ',
    )
    .replace(/\b(?:due|deadline)\s*:?\s*(?=(?:\d|today|tomorrow|next|on|by|at)\b)/gi, ' ')
    .replace(/[ \t]+/g, ' ')
    .trim()
  let date = ''
  let time = ''
  let endTime = ''
  const results = chrono.parse(line, reference, { forwardDate: true })
  for (const { start, end, text } of results) {
    let consumed = false
    if (start.isCertain('day') || start.isCertain('weekday') || start.isCertain('month')) {
      if (date && localDay(start.date()) !== date && !repeat?.weekdays) {
        issues.push('Several dates')
        continue
      }
      if (!date) date = localDay(start.date())
      if (/^\d{1,2}[/-]\d{1,2}(?:[/-]|\b)/.test(text)) issues.push('Check date order')
      if (!start.isCertain('day') && !start.isCertain('weekday')) issues.push('Check day')
      consumed = true
    }
    if (start.isCertain('hour')) {
      if (time && localTime(start.date()) !== time) {
        issues.push('Several times')
        continue
      }
      time = localTime(start.date())
      if (
        !start.isCertain('meridiem') &&
        !/\b(?:[01]\d|2[0-3])[:.][0-5]\d\b/.test(text) &&
        start.date().getHours() <= 12
      ) {
        issues.push('Check AM or PM')
      }
      if (end?.isCertain('hour')) endTime = localTime(end.date())
      consumed = true
    }
    if (end && localDay(end.date()) !== localDay(start.date())) issues.push('Check date range')
    if (consumed) line = line.replace(text, ' ')
  }
  if (repeat?.weekdays?.length && (!date || !repeat.weekdays.includes(new Date(date + 'T12:00').getDay()))) {
    date = localDay(new Date(Math.min(...repeat.weekdays.map((day) => +nextWeekday(day, reference)))))
  }
  if (!date && repeat) date = localDay(reference)
  if (time && !date) {
    date = localDay(reference)
    issues.push('Assumed today')
  }
  // Leave unknown deadlines unset to avoid inventing reminders.
  if (!date) issues.push('No date')
  else if (!time) issues.push('No time')
  if (endTime && endTime <= time) {
    issues.push('Check end time')
    endTime = ''
  }
  line = line.replace(/\s+,/g, ',').replace(/,\s*,/g, ',')
  const location = line.match(
    /(?:^|[\s,])(?:@|(?:location|venue)\s*:|in\s+(?=(?:room|lab|hall|block|building)\b)|at\s+(?=[a-z]))\s*([^,;|]+?)\s*[,;.]?$/i,
  )
  if (location) line = line.slice(0, location.index)
  const title = line
    .replace(/^(?:remind me to|please|task:|subject:)\s*/i, '')
    .replace(/^[\s,;:.–-]+|[\s,;:.–-]+$/g, '')
    .replace(/(?:\s+(?:due|at|by|on|before|until|from|and|in|for|deadline))+\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!title) return
  const task = {
    ...newTask(date, time),
    title,
    priority,
    repeat,
    location: location?.[1].trim() ?? '',
    notes: instructions?.[1] ?? '',
    endTime,
  }
  return { task, source, issues: [...new Set(issues)] }
}

export function parseText(text: string, reference = new Date()): Candidate[] {
  const lines = text
    .split(/[\r\n•]+|;\s+/)
    .map((s) => s.trim())
    .filter(Boolean)
  let heading = ''
  const result: Candidate[] = []
  for (const line of lines) {
    if (
      /^(?:today|tomorrow|(?:next )?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)|\d{4}-\d\d-\d\d):?$/i.test(
        line,
      )
    ) {
      heading = line.replace(/:$/, '') + ' '
      continue
    }
    if (/^(?:notes?|instructions?):/i.test(line) && result.length) {
      const task = result[result.length - 1].task
      task.notes = [task.notes, line.slice(line.indexOf(':') + 1).trim()].filter(Boolean).join('\n')
      continue
    }
    const item = parseLine(heading + line, reference)
    if (item) result.push(item)
  }
  return result
}

export function taskKey(task: Task) {
  return [task.title.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim(), task.date, task.time].join(
    '\n',
  )
}

export function duplicates(items: Candidate[], existing: Task[], skipped: Set<string>) {
  const seen = new Set(existing.filter((task) => !task.deletedAt).map(taskKey))
  const duplicate = new Set<string>()
  for (const { task } of items) {
    const key = taskKey(task)
    if (seen.has(key)) duplicate.add(task.id)
    else if (!skipped.has(task.id)) seen.add(key)
  }
  return duplicate
}
