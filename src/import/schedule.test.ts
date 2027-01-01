import { describe, it, expect } from 'vitest'
import { parseText, duplicates } from './parse'
import { parseTable, pageRows } from './table'
import { parseCalendar } from './calendar'

const reference = new Date(2027, 0, 1, 8)
describe('Schedule extraction', () => {
  it('uses local dates, removes timing from titles and handles task instructions', () => {
    const items = parseText(
      'Submit maths assignment next Friday at 5 PM\n• urgent Yoga every Tuesday at 8 AM in Room 21 | bring mat',
      reference,
    )
    expect(items[0].task).toMatchObject({
      title: 'Submit maths assignment',
      date: '2027-01-08',
      time: '17:00',
    })
    expect(items[1].task).toMatchObject({
      title: 'Yoga',
      time: '08:00',
      priority: 'high',
      location: 'Room 21',
      notes: 'bring mat',
      repeat: { unit: 'week', weekdays: [2] },
    })
  })
  it('does not invent a missing date', () => {
    const [item] = parseText('Check the itinerary', reference)
    expect(item.issues).toContain('No date')
    expect(item.task.date).toBe('')
  })
  it('rejects same-batch and stored duplicates, allowing replacement and distinct dates', () => {
    const rows = parseText('Yoga tomorrow at 2 PM\nYOGA tomorrow at 2 PM\nYoga today at 2 PM', reference)
    expect(duplicates(rows, [], new Set())).toEqual(new Set([rows[1].task.id]))
    expect(duplicates(rows, [], new Set([rows[0].task.id])).size).toBe(0)
    expect(duplicates(rows, [rows[0].task], new Set()).size).toBe(2)
  })
  it('extracts task tables with custom recurrence, reminders and notes', () => {
    const items = parseTable(
      [
        ['Title', 'Date', 'Time', 'End Time', 'Priority', 'Location', 'Notes', 'Repeat', 'Reminders'],
        [
          'Work',
          '2027-02-22',
          '8:15 AM',
          '11:15',
          'High',
          'HQ',
          'Present',
          'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,FR',
          '10, 60',
        ],
      ],
      reference,
      'Class.csv',
    )
    expect(items[0].task).toMatchObject({
      title: 'Work',
      date: '2027-02-22',
      time: '08:15',
      endTime: '11:15',
      priority: 'high',
      location: 'HQ',
      notes: 'Present',
      repeat: { interval: 2, unit: 'week', weekdays: [1, 5] },
      reminders: [10, 60],
    })
  })
  it('detects timetable grids in either orientation', () => {
    const rows = [
      ['Time', 'Mon', 'Wed'],
      ['09:00 - 10:30', 'Maths', 'Chemistry'],
      ['11:00', '', 'French'],
    ]
    const cols = rows[0].map((_, i) => rows.map((row) => row[i]))
    for (const grid of [rows, cols]) {
      const items = parseTable(grid, reference, 'Timetable')
      expect(items.length).toBe(3)
      expect(items.find((i) => i.task.title === 'Maths')?.task).toMatchObject({
        time: '09:00',
        endTime: '10:30',
        date: '2027-01-04',
        repeat: { unit: 'week', weekdays: [1] },
      })
      expect(items.find((i) => i.task.title === 'French')?.task).toMatchObject({
        time: '11:00',
        date: '2027-01-06',
      })
    }
  })
  it('retains blank cells between detected words', () => {
    const row = (x: number, y: number, text: string) => ({ x, y, width: 40, height: 10, text })
    const rows = pageRows([
      row(0, 0, 'Time'),
      row(100, 0, 'Mon'),
      row(200, 0, 'Tue'),
      row(0, 30, '09:00'),
      row(200, 30, 'French'),
    ])
    expect(rows[1]).toEqual(['09:00', '', 'French'])
  })
  it('imports calendar recurrences, all-day dates and timed reminders', () => {
    const items = parseCalendar(
      [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'BEGIN:VEVENT',
        'SUMMARY:Planning',
        'DTSTART:20270104T090000',
        'DTEND:20270104T100000',
        'LOCATION:London',
        'RRULE:FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20270201T090000',
        'BEGIN:VALARM',
        'TRIGGER:-PT30M',
        'ACTION:DISPLAY',
        'END:VALARM',
        'END:VEVENT',
        'BEGIN:VEVENT',
        'SUMMARY:Birthday',
        'DTSTART;VALUE=DATE:20271231',
        'END:VEVENT',
        'END:VCALENDAR',
      ].join('\r\n'),
      'events.ics',
    )
    expect(items[0].task).toMatchObject({
      title: 'Planning',
      date: '2027-01-04',
      time: '09:00',
      endTime: '10:00',
      location: 'London',
      repeat: { unit: 'week', interval: 1, weekdays: [1, 3], until: '2027-02-01' },
      reminders: [30],
    })
    expect(items[1].task).toMatchObject({ date: '2027-12-31', time: '' })
  })
})
describe('Import edge cases', () => {
  it('keeps ordinary titles ending in day and handles fortnightly repeats', () => {
    const items = parseText('Birthday\nPhysics every other Monday at 10 AM\nNotes: Pack laptop', reference)
    expect(items[0].task.title).toBe('Birthday')
    expect(items[1].task).toMatchObject({
      title: 'Physics',
      date: '2027-01-04',
      notes: 'Pack laptop',
      repeat: { unit: 'week', weekdays: [1], interval: 2 },
    })
  })
  it('preserves a CSV checklist, category and empty reminder list', () => {
    const [item] = parseTable(
      [
        ['Title', 'Date', 'Time', 'End time', 'Category', 'Subtasks', 'Reminders'],
        ['Pack', '2027-01-03', '19:00', '20:00', 'Travel', '[x] Passport\n[ ] Towel', ''],
      ],
      reference,
      'myday.csv',
    )
    expect(item.categoryName).toBe('Travel')
    expect(item.task.subtasks).toMatchObject([
      { title: 'Passport', done: true },
      { title: 'Towel', done: false },
    ])
    expect(item.task.reminders).toEqual([])
  })
  it("keeps UTC calendar instants in the current device's local time", () => {
    const [item] = parseCalendar(
      [
        'BEGIN:VCALENDAR',
        'BEGIN:VEVENT',
        'SUMMARY:Webinar',
        'DTSTART:20270519T070000Z',
        'END:VEVENT',
        'END:VCALENDAR',
      ].join('\r\n'),
      'classes.ics',
    )
    expect(new Date(item.task.date + 'T' + item.task.time).toISOString()).toEqual('2027-05-19T07:00:00.000Z')
  })
})
