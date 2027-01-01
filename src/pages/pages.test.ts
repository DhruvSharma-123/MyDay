import { describe, expect, it } from 'vitest'
import { parseISO } from 'date-fns'
import ICAL from 'ical.js'
import { localDay, newTask } from '../tasks'
import type { Task } from '../types'
import { activity, chronological, occurrences, streaks, visibleDays } from './data'
import { buildCSV, buildICS, pendingText } from './export'

const now = parseISO('2026-08-18T12:00:00')
const task = (props: Partial<Task> = {}): Task => ({
  ...newTask('2026-08-18', '10:30'),
  title: 'Visit museum',
  ...props,
})

describe('Calendar', () => {
  it('includes full weeks for months that span six calendar rows and navigates across years', () => {
    const month = visibleDays(now, 'Month').map((d) => localDay(d))
    expect(month).toHaveLength(42)
    expect(month[0]).toBe('2026-07-26')
    expect(month.at(-1)).toBe('2026-09-05')
    const week = visibleDays(parseISO('2026-12-31'), 'Week')
    expect(localDay(week.at(-1))).toBe('2027-01-02')
    expect(visibleDays(now, 'Day')).toEqual([now])
  })
  it('projects recurring dates only to the end of a series and does not multiply reopened tasks', () => {
    const early = task({ seriesId: 'a', repeat: { unit: 'week', interval: 1, weekdays: [2, 4] } })
    const later = task({
      seriesId: 'a',
      date: '2026-08-20',
      repeat: { ...early.repeat!, until: '2026-08-25' },
    })
    const actual = occurrences([early, later], visibleDays(now, 'Month'))
    expect(Array.from(actual.keys())).toEqual(['2026-08-18', '2026-08-20', '2026-08-25'])
    expect(actual.get('2026-08-20')).toHaveLength(1)
    expect(actual.get('2026-08-25')?.[0]).toMatchObject({ task: later, projected: true })
    expect(buildICS([early, later]).match(/RRULE:/g)).toHaveLength(1)
    expect(occurrences([{ ...early, completedAt: now.toISOString() }], visibleDays(now, 'Month')).size).toBe(
      1,
    )
  })
  it('seeks across years of repeated dates and excludes items with no date', () => {
    const everyDay = task({ date: '2001-01-01', repeat: { unit: 'day', interval: 1 } })
    const result = occurrences([everyDay, task({ date: '' })], visibleDays(now, 'Week'))
    expect(result.size).toBe(7)
    expect(result.get('2026-08-18')).toHaveLength(1)
  })
  it('sorts scheduled tasks before undated tasks, and all-day tasks last on each date', () => {
    const sorted = [task({ time: '' }), task({ date: '' }), task()].sort(chronological)
    expect(sorted.map((t) => t.date + t.time)).toEqual(['2026-08-1810:30', '2026-08-18', '10:30'])
  })
})

describe('Insights from real local completion dates', () => {
  it('counts unique days with yesterday still active', () => {
    const days = new Set(['2026-01-01', '2026-01-02', '2026-01-03', '2026-08-16', '2026-08-17'])
    expect(streaks(days, now)).toEqual({ best: 3, current: 2 })
    expect(streaks(days, parseISO('2026-08-19'))).toEqual({ best: 3, current: 0 })
    expect(streaks(new Set(), now)).toEqual({ best: 0, current: 0 })
  })
  it('excludes deleted, incomplete and future work from the period', () => {
    const finished = task({ completedAt: now.toISOString() })
    const data = activity(
      [
        finished,
        task({ completedAt: now.toISOString() }),
        task(),
        { ...finished, deletedAt: now.toISOString() },
        task({ completedAt: '2040-01-01T00:00:00Z' }),
      ],
      now,
      7,
    )
    expect(data.total).toBe(2)
    expect(data.activeDays).toBe(1)
    expect(data.categories).toEqual([['personal', 2]])
    expect(data.chart.at(-1)?.count).toBe(2)
  })
})

describe('Private, portable exports', () => {
  it('round-trips long Unicode calendar fields, alarms, recurrences and overnight end times', () => {
    const title = '📚Été, learn ; 中文 '.repeat(18)
    const notes = 'Note\nATTENDEE:mailto:stranger@example.org'
    const ics = buildICS(
      [
        task({
          title,
          notes,
          time: '23:00',
          endTime: '01:00',
          reminders: [10, 30],
          repeat: { unit: 'week', interval: 2, weekdays: [2, 4] },
        }),
      ],
      now,
    )
    for (const line of ics.split('\r\n'))
      expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75)
    const item = new ICAL.Component(ICAL.parse(ics)).getFirstSubcomponent('vevent')!
    expect(item.getFirstPropertyValue('summary')).toBe(title)
    expect(item.getFirstPropertyValue('description')).toBe(notes)
    expect(item.hasProperty('attendee')).toBe(false)
    expect(item.getAllSubcomponents('valarm')).toHaveLength(2)
    expect(String(item.getFirstPropertyValue('dtend'))).toBe('2026-08-19T01:00:00')
    expect(String(item.getFirstPropertyValue('rrule'))).toContain('BYDAY=TU,TH')
  })
  it('sets exclusive end dates for all-day events and omits undated and deleted items', () => {
    const ics = buildICS([
      task({ date: '2028-02-29', time: '' }),
      task({ date: '' }),
      task({ deletedAt: now.toISOString() }),
    ])
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(1)
    expect(ics).toContain('DTEND;VALUE=DATE:20280301')
  })
  it('escapes formula injection and quotes in CSV', () => {
    const csv = buildCSV([task({ title: '=1+1', notes: 'one "two"' })], [])
    expect(csv).toContain("'=1+1")
    expect(csv).toContain('"one ""two"""')
  })
  it('copies only pending titles, due dates and priority, earliest first', () => {
    const copy = pendingText([
      task({ title: 'Later', date: '' }),
      task({ title: 'First', notes: 'secret' }),
      task({ title: 'Never', completedAt: now.toISOString() }),
    ])
    expect(copy).toMatch(/^- First/)
    expect(copy).toContain('Later')
    expect(copy).not.toMatch(/Never|secret/)
  })
})
