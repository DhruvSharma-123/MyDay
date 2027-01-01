import { localDay, newTask, uid } from '../tasks'
import type { Repeat } from '../types'
import {
  cleanDate,
  cleanTime,
  localTime,
  nextWeekday,
  parseLine,
  priorityOf,
  repeatOf,
  weekday,
  type Candidate,
} from './parse'
import { parseDate } from 'chrono-node'

const dayCodes = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']

export function rule(text: string, issues: string[]): Repeat | undefined {
  if (!text || /^none$/i.test(text)) return
  if (!text.includes('=')) {
    const parsed = repeatOf(text)
    if (!parsed) issues.push('Check repeat')
    return parsed
  }
  const parts = Object.fromEntries(
    text
      .toUpperCase()
      .replace(/^RRULE:/, '')
      .split(';')
      .map((pair) => pair.split('=')),
  )
  const units: Record<string, Repeat['unit']> = {
    DAILY: 'day',
    WEEKLY: 'week',
    MONTHLY: 'month',
    YEARLY: 'year',
  }
  const unit = units[parts.FREQ]
  if (!unit) {
    issues.push('Unsupported repeat')
    return
  }
  if (Object.keys(parts).some((k) => !['FREQ', 'INTERVAL', 'BYDAY', 'UNTIL', 'WKST'].includes(k))) {
    issues.push('Repeat exceptions or limits need review')
    // A counted series must not become an infinite one.
    if (parts.COUNT) return
  }
  const interval = Math.max(1, Math.min(365, Number.parseInt(parts.INTERVAL) || 1))
  const repeat: Repeat = { unit, interval }
  if (parts.UNTIL)
    repeat.until = cleanDate(parts.UNTIL.slice(0, 8).replace(/^(\d{4})(\d\d)(\d\d)$/, '$1-$2-$3'))
  if (parts.UNTIL && !repeat.until) {
    issues.push('Check repeat end')
    return
  }
  if (parts.BYDAY) {
    const days = parts.BYDAY.split(',').map((v: string) => dayCodes.indexOf(v))
    if (unit === 'week' && !days.includes(-1)) repeat.weekdays = days
    else issues.push('Check repeat days')
  }
  return repeat
}

const dayLabel = (s: string) =>
  /^(sun(day)?|mon(day)?|tue(s(day)?)?|wed(nesday)?|thu(rs?(day)?)?|fri(day)?|sat(urday)?)\.?$/i.test(
    s.trim(),
  )
const clockLabel = (s: string) => /^\s*\d{1,2}(?:[:.]\d\d|\s*(?:a|p)m|\s*[-–—])/.test(s.toLowerCase())

function times(s: string) {
  const parts = s
    .toLowerCase()
    .replace(/\./g, ':')
    .split(/\s*(?:-|—|–|to)\s*/)
  const values = parts.map((raw, i) => {
    const match = raw.trim().match(/^(\d{1,2})(?::(\d\d))?\s*([ap]m)?$/)
    if (!match) return ''
    let h = Number(match[1])
    const ampm = match[3] || (i === 0 && parts[1]?.includes('pm') && h < parseInt(parts[1]) ? 'pm' : '')
    if (ampm) h = (h % 12) + (ampm === 'pm' ? 12 : 0)
    return cleanTime(String(h).padStart(2, '0') + ':' + (match[2] || '00'))
  })
  return { start: values[0], end: values[1] }
}

export function parseTable(rows: string[][], reference: Date, source: string): Candidate[] {
  const lines = rows.map((r) => r.map((v) => v?.trim() || '')).filter((r) => r.some(Boolean))
  const titleLabel = /^(?:name|title|class|course|task(?: name)?|subject|event|summary)$/i
  const tableHeader = lines.findIndex(
    (row) =>
      row.some((s) => titleLabel.test(s)) &&
      row.some((s) =>
        /^(?:day|date|time|start|start time|deadline|due date|priority|location|subject)$/i.test(s),
      ),
  )
  let header =
    tableHeader < 0
      ? lines.findIndex((r) => r.filter(dayLabel).length >= 2 || r.filter(clockLabel).length >= 2)
      : -1
  const result: Candidate[] = []
  if (header !== -1) {
    const columns = lines[header]
    const dayColumns = columns.filter(dayLabel).length >= 2
    for (const row of lines.slice(header + 1)) {
      const label = row.find(dayColumns ? clockLabel : dayLabel)
      if (!label) continue
      columns.forEach((column, index) => {
        const title = row[index]?.trim()
        if (
          !(dayColumns ? dayLabel : clockLabel)(column) ||
          !title ||
          /^(?:[-–—]+|lunch|break|free)$/i.test(title)
        )
          return
        const day = weekday(dayColumns ? column : label)
        const { start, end } = times(dayColumns ? label : column)
        if (!start || day < 0) return
        const item = parseLine(title, reference, source)
        const task = item?.task || { ...newTask(), title }
        task.date = localDay(nextWeekday(day, reference))
        task.time = start
        task.endTime = end && end > start ? end : ''
        task.repeat = { unit: 'week', interval: 1, weekdays: [day] }
        result.push({ task, source, issues: ['Assumed weekly timetable'] })
      })
    }
    if (result.length) return result
  }

  header = tableHeader >= 0 ? tableHeader : lines.findIndex((row) => row.some((s) => titleLabel.test(s)))
  if (header < 0) {
    return lines.flatMap((row) => {
      const item = parseLine(row.join(' '), reference, source)
      return item ? [item] : []
    })
  }
  const columns = lines[header]
  for (const row of lines.slice(header + 1)) {
    const get = (pattern: RegExp) => row[columns.findIndex((s) => pattern.test(s))] || ''
    const title = get(titleLabel)
    if (!title) continue
    const issues: string[] = []
    const dateCell = get(/^(?:date|day|deadline|due(?: date)?|start date)$/i)
    const timeCell = get(/^(?:start|time|start time|due time|timing)$/i)
    const day = dayLabel(dateCell) ? weekday(dateCell) : -1
    const parsed =
      dateCell && !cleanDate(dateCell) ? parseDate(dateCell, reference, { forwardDate: true }) : null
    const date =
      day >= 0
        ? localDay(nextWeekday(day, reference))
        : cleanDate(dateCell) || (parsed ? localDay(parsed) : '')
    const { start, end } = times(timeCell)
    const time =
      start || (parsed && clockLabel(dateCell.split(' ').slice(1).join(' ')) ? localTime(parsed) : '')
    const task = newTask(date, time)
    task.title = title
    task.notes = get(/^(?:notes?|details|instructions?|description)$/i)
    const checklist = get(/^subtasks?$/i)
    if (checklist)
      task.subtasks = checklist
        .split(/\r?\n/)
        .filter(Boolean)
        .map((line) => ({
          id: uid(),
          done: /^\[x\]/i.test(line),
          title: line.replace(/^\[[x ]\]\s*/i, ''),
        }))
    task.location = get(/^(?:location|room|venue|place)$/i)
    task.priority = priorityOf(get(/^priority$/i))
    task.repeat = rule(get(/^(?:repeat|rrule|recurrence|frequency)$/i), issues)
    if (!task.repeat && day >= 0) {
      task.repeat = { unit: 'week', weekdays: [day], interval: 1 }
      issues.push('Assumed weekly')
    }
    task.endTime = times(get(/^(?:end|end time|finish)$/i)).start || end || ''
    if (task.endTime && task.endTime <= time) {
      issues.push('Check end time')
      task.endTime = ''
    }
    if (!date) issues.push('No date')
    else if (parsed && day < 0 && /\d[\/-]\d/.test(dateCell)) issues.push('Check date order')
    if (!time && timeCell) issues.push('Check time')
    const alerts = get(/^reminders?$/i)
    if (columns.some((s) => /^reminders?$/i.test(s)))
      task.reminders = alerts
        .split(/,\s*/)
        .filter(Boolean)
        .map(Number)
        .filter((n) => Number.isInteger(n) && n >= 0 && n <= 525600)
    if (/^(?:done|complete[d]?)$/i.test(get(/^status$/i))) {
      const stamp = new Date(get(/^completed at$/i))
      if (Number.isFinite(+stamp)) task.completedAt = stamp.toISOString()
      else issues.push('Check completion')
    }
    result.push({ task, issues, source, categoryName: get(/^category$/i) })
  }
  return result
}

export type Word = { x: number; y: number; width: number; height: number; text: string }

// OCR and PDF readers return positions in page coordinates. Preserve empty cells
// by aligning each row against the header instead of splitting on spaces.
export function pageRows(words: Word[]): string[][] {
  const rows: Word[][] = []
  const sorted = words.filter((w) => w.text.trim()).sort((a, b) => a.y - b.y)
  for (const word of sorted) {
    const row = rows.at(-1)
    if (!row || Math.abs(word.y - row[0].y) > Math.max(3, row[0].height * 0.62)) rows.push([word])
    else row.push(word)
  }
  const merged = rows.map((row) => {
    const cells: Word[] = []
    for (const word of row.sort((a, b) => a.x - b.x)) {
      const prev = cells.at(-1)
      if (prev && word.x - (prev.x + prev.width) < word.height * 0.9) {
        prev.text += ' ' + word.text
        prev.width = word.x + word.width - prev.x
      } else cells.push({ ...word })
    }
    return cells
  })
  const head = merged.findIndex(
    (r) => r.filter((w) => dayLabel(w.text)).length >= 2 || r.filter((w) => clockLabel(w.text)).length >= 2,
  )
  if (head < 0) return merged.map((row) => row.map((cell) => cell.text))
  const columns = merged[head]
  const needBlank = dayLabel(columns[0].text) || clockLabel(columns[0].text)
  const centers = columns.map((w) => w.x + w.width / 2)
  if (needBlank) centers.unshift(centers[0] - (centers[1] - centers[0]))
  return merged.slice(head).map((row) => {
    const cells: string[] = Array(centers.length).fill('')
    for (const word of row) {
      const x = word.x + word.width / 2
      const index = centers.reduce(
        (best, c, i) => (Math.abs(c - x) < Math.abs(centers[best] - x) ? i : best),
        0,
      )
      cells[index] = (cells[index] + ' ' + word.text).trim()
    }
    return cells
  })
}
