import { nativeSave, nativePrint } from '../nativeFiles'
import type { Category, Task } from '../types'
import { localDay } from '../tasks'
import { activeSeries, chronological } from './data'

function download(text: string, mime: string, extension: string) {
  const file = new Blob([text], { type: mime })
  if (nativeSave(file, 'MyDay-' + localDay() + '.' + extension)) return
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = `MyDay-${localDay()}.${extension}`
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

function csvCell(raw: string) {
  // Prevent user-written titles and notes being interpreted as spreadsheet formulas.
  const escaped = /^[\t\r\n]|^\s*[=+@\-＝＋－＠]/u.test(raw) ? "'" + raw : raw
  return '"' + escaped.replaceAll('"', '""') + '"'
}

const weekdays = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']

function rrule(task: Task) {
  const r = task.repeat
  if (!r) return ''
  const frequency = { day: 'DAILY', week: 'WEEKLY', month: 'MONTHLY', year: 'YEARLY' }[r.unit]
  const fields = [`FREQ=${frequency}`, `INTERVAL=${Math.max(1, Math.floor(r.interval))}`]
  if (r.unit === 'week' && r.weekdays?.length) {
    fields.push('BYDAY=' + r.weekdays.map((i) => weekdays[i]).join(','), 'WKST=SU')
  }
  if (r.until && /^\d{4}-\d{2}-\d{2}$/.test(r.until))
    fields.push('UNTIL=' + r.until.replaceAll('-', '') + (task.time ? 'T235959' : ''))
  return fields.join(';')
}

export function buildCSV(tasks: Task[], categories: Category[]) {
  const names = new Map(categories.map((c) => [c.id, c.name]))
  const rows = [
    [
      'Title',
      'Date',
      'Time',
      'End time',
      'Priority',
      'Category',
      'Location',
      'Notes',
      'Subtasks',
      'Status',
      'Completed at',
      'Repeat',
      'Reminders',
    ],
    ...tasks
      .filter((t) => !t.deletedAt)
      .map((t) => [
        t.title,
        t.date,
        t.time,
        t.endTime || '',
        t.priority,
        names.get(t.categoryId) || '',
        t.location,
        t.notes,
        t.subtasks.map((s) => `[${s.done ? 'x' : ' '}] ${s.title}`).join('\n'),
        t.completedAt ? 'Completed' : 'Pending',
        t.completedAt || '',
        rrule(t),
        t.reminders.join(', '),
      ]),
  ]
  return '\uFEFF' + rows.map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n'
}

export function exportCSV(tasks: Task[], categories: Category[]) {
  download(buildCSV(tasks, categories), 'text/csv;charset=utf-8', 'csv')
}

function icsText(value: string) {
  return value
    .replaceAll('\\', '\\\\')
    .replace(/\r\n?|\n/g, '\\n')
    .replace(/[,;]/g, '\\$&')
}

// RFC 5545 folds by octets rather than UTF-16 code units. Keep whole Unicode characters.
function fold(line: string) {
  if (line.length <= 18) return line
  let bytes = 0
  let result = ''
  for (const char of line) {
    const n = char.codePointAt(0)!
    const width = n < 128 ? 1 : n < 2048 ? 2 : n < 65536 ? 3 : 4
    if (bytes + width > 75) {
      result += '\r\n '
      bytes = 1
    }
    result += char
    bytes += width
  }
  return result
}

function nextDay(date: string) {
  const d = new Date(date + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10).replaceAll('-', '')
}

export function buildICS(tasks: Task[], now = new Date()) {
  const repeating = activeSeries(tasks)
  const stamp = now
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '')
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//MyDay//MyDay Calendar//EN',
    'CALSCALE:GREGORIAN',
  ]
  for (const t of tasks) {
    if (t.deletedAt || !/^\d{4}-\d{2}-\d{2}$/.test(t.date)) continue
    const date = t.date.replaceAll('-', '')
    const timed = /^\d\d:\d\d$/.test(t.time)
    lines.push(
      'BEGIN:VEVENT',
      'UID:' + icsText(t.id) + '@myday',
      'DTSTAMP:' + stamp,
      'SUMMARY:' + icsText(t.title),
    )
    if (!timed) {
      lines.push('DTSTART;VALUE=DATE:' + date, 'DTEND;VALUE=DATE:' + nextDay(t.date))
    } else {
      // Keep floating local time so a weekly class stays at the same hour across DST.
      lines.push('DTSTART:' + date + 'T' + t.time.replace(':', '') + '00')
      if (t.endTime && /^\d\d:\d\d$/.test(t.endTime) && t.endTime !== t.time) {
        const endDate = t.endTime < t.time ? nextDay(t.date) : date
        lines.push('DTEND:' + endDate + 'T' + t.endTime.replace(':', '') + '00')
      }
    }
    lines.push('PRIORITY:' + { high: 1, medium: 5, low: 9 }[t.priority])
    if (t.location) lines.push('LOCATION:' + icsText(t.location))
    const description = [
      t.completedAt && 'Completed',
      t.notes,
      ...t.subtasks.map((s) => `[${s.done ? 'x' : ' '}] ${s.title}`),
    ]
      .filter(Boolean)
      .join('\n')
    if (description) lines.push('DESCRIPTION:' + icsText(description))
    if (repeating.has(t)) lines.push('RRULE:' + rrule(t))
    if (!t.completedAt && timed) {
      for (const minutes of t.reminders.filter((m) => Number.isSafeInteger(m) && m >= 0)) {
        lines.push(
          'BEGIN:VALARM',
          'ACTION:DISPLAY',
          'TRIGGER:-PT' + minutes + 'M',
          'DESCRIPTION:' + icsText(t.title),
          'END:VALARM',
        )
      }
    }
    lines.push('END:VEVENT')
  }
  lines.push('END:VCALENDAR')
  return lines.map(fold).join('\r\n') + '\r\n'
}

export function exportICS(tasks: Task[]) {
  if (!tasks.some((t) => !t.deletedAt && t.date))
    throw new Error('Schedule a task before exporting your calendar.')
  download(buildICS(tasks), 'text/calendar;charset=utf-8', 'ics')
}

export function pendingText(tasks: Task[]) {
  const ordered = tasks.filter((t) => !t.deletedAt && !t.completedAt).sort(chronological)
  return ordered
    .map((t) => {
      const when = [t.date || 'No deadline', t.time].filter(Boolean).join(' ')
      return `- ${t.title} (${when}, ${t.priority} priority)`
    })
    .join('\n')
}

export async function copyPending(tasks: Task[]) {
  const text = pendingText(tasks)
  if (!text) throw new Error('You have no pending tasks to copy.')
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text)
    return
  }
  const field = document.createElement('textarea')
  field.value = text
  field.readOnly = true
  field.style.cssText = 'position:fixed;left:-1000px;top:0;opacity:0'
  document.body.append(field)
  try {
    field.select()
    if (!document.execCommand('copy')) throw new Error('Allow clipboard access to copy pending tasks.')
  } finally {
    field.remove()
  }
}

// Browser print preserves scripts, emoji, and wrapping using local fonts. No task text
// passes through an HTML parser or a third-party PDF service.
export function exportPDF(tasks: Task[], categories: Category[]) {
  const frame = document.createElement('iframe')
  frame.title = 'Print MyDay tasks'
  frame.style.cssText = 'position:fixed;inset:0;width:0;height:0;border:0'
  document.body.append(frame)
  const doc = frame.contentDocument
  const win = frame.contentWindow
  if (!doc || !win) {
    frame.remove()
    throw new Error('Print preview is unavailable in this browser.')
  }
  doc.title = 'MyDay-' + localDay()
  const add = (parent: HTMLElement, tag: string, content: string) => {
    const el = doc.createElement(tag)
    el.textContent = content
    parent.append(el)
    return el
  }
  add(
    doc.head,
    'style',
    `
    @page { margin: 16mm }
    body { font: 11pt/1.5 system-ui,sans-serif; color:#1f2937; overflow-wrap:anywhere }
    header { border-bottom: 2px solid #2879ff; padding-bottom: 1em }
    h1 { font-size: 24pt; margin:0; letter-spacing:-.03em }
    section { break-inside:avoid; padding:1em 0; border-bottom:1px solid #cbd5e1 }
    h2 { font-size: 13pt; margin: 0 0 .25em }
    small { color:#475569; font-size:10pt }
    p { margin:.5em 0; white-space:pre-wrap }
  `,
  )
  const list = tasks.filter((t) => !t.deletedAt)
  const header = add(doc.body, 'header', '')
  add(header, 'h1', 'MyDay')
  add(header, 'small', `${localDay()} · ${list.length} task${list.length === 1 ? '' : 's'}`)
  const names = new Map(categories.map((c) => [c.id, c.name]))
  for (const task of list) {
    const section = add(doc.body, 'section', '')
    add(section, 'h2', task.title)
    add(
      section,
      'small',
      [
        task.completedAt ? 'Completed' : 'Pending',
        [task.date || 'No date', [task.time, task.endTime].filter(Boolean).join('–')]
          .filter(Boolean)
          .join(' '),
        task.priority + ' priority',
        names.get(task.categoryId),
        task.location,
      ]
        .filter(Boolean)
        .join(' · '),
    )
    if (task.notes) add(section, 'p', task.notes)
    for (const s of task.subtasks) add(section, 'div', `${s.done ? '☑' : '☐'} ${s.title}`)
  }
  if (nativePrint(doc)) {
    frame.remove()
    return
  }
  win.onafterprint = () => window.setTimeout(() => frame.remove(), 500)
  window.setTimeout(() => frame.remove(), 120_000)
  win.focus()
  win.print()
}
