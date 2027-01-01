import ICAL from 'ical.js'
import { localDay, newTask } from '../tasks'
import { localTime, type Candidate } from './parse'
import { rule } from './table'

function asDate(value: ICAL.Time, tzid: string, issues: string[]) {
  const date = value.toJSDate()
  if (value.isDate || !tzid || value.zone.tzid === tzid) return date
  // Some calendars only specify an IANA identifier and omit VTIMEZONE.
  try {
    const format = new Intl.DateTimeFormat('sv-SE', {
      timeZone: tzid,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    })
    const target = Date.UTC(value.year, value.month - 1, value.day, value.hour, value.minute, value.second)
    let instant = target
    for (let i = 0; i < 3; i++) {
      const rendered = Date.parse(format.format(instant).replace(' ', 'T') + 'Z')
      if (!Number.isFinite(rendered)) break
      if (rendered === target) return new Date(instant)
      instant += target - rendered
    }
  } catch {
    /* A custom TZID without a definition needs review. */
  }
  issues.push('Unknown time zone')
  return date
}

export function parseCalendar(text: string, source: string): Candidate[] {
  const calendar = new ICAL.Component(ICAL.parse(text))
  const results: Candidate[] = []
  const events = [...calendar.getAllSubcomponents('vevent'), ...calendar.getAllSubcomponents('vtodo')]
  for (const event of events) {
    const field = (name: string) => String(event.getFirstPropertyValue(name) ?? '')
    if (field('status').toUpperCase() === 'CANCELLED') continue
    const issues: string[] = []
    const first = event.getFirstProperty('due') || event.getFirstProperty('dtstart')
    const start = first?.getFirstValue()
    const tzid = String(first?.getParameter('tzid') || '')
    const date = start instanceof ICAL.Time ? asDate(start, tzid, issues) : undefined
    const task = newTask(
      date ? localDay(date) : '',
      date && start instanceof ICAL.Time && !start.isDate ? localTime(date) : '',
    )
    task.title = field('summary').trim()
    if (!task.title) issues.push('No title')
    if (!task.date) issues.push('No date')
    task.location = field('location')
    task.notes = field('description')
    const completed = event.getFirstPropertyValue('completed')
    if (completed instanceof ICAL.Time) task.completedAt = completed.toJSDate().toISOString()
    const end = event.getFirstPropertyValue('dtend')
    if (end instanceof ICAL.Time && !end.isDate && date) {
      const finish = asDate(
        end,
        String(event.getFirstProperty('dtend')?.getParameter('tzid') || tzid),
        issues,
      )
      if (localDay(finish) === task.date) task.endTime = localTime(finish)
      else issues.push('Multiple days')
    }
    const priority = Number(field('priority'))
    task.priority = priority > 0 && priority < 5 ? 'high' : priority > 5 ? 'low' : 'medium'
    task.repeat = rule(field('rrule'), issues)
    if (event.hasProperty('exdate') || event.hasProperty('rdate') || event.hasProperty('recurrence-id'))
      issues.push('Check repeat exceptions')
    const alerts = event.getAllSubcomponents('valarm').flatMap((alarm) => {
      const trigger = alarm.getFirstPropertyValue('trigger')
      return trigger instanceof ICAL.Duration && trigger.toSeconds() <= 0
        ? [Math.round(-trigger.toSeconds() / 60)]
        : []
    })
    if (alerts.length) {
      task.reminders = Array.from(new Set(alerts)).filter((n) => n <= 525600)
      if (alerts.some((n) => n > 525600)) issues.push('Reminder over one year')
    }
    results.push({ task, issues, source })
  }
  return results
}
