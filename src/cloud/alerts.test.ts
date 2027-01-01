import { describe, expect, it } from 'vitest'
import { dueAlerts } from '../../supabase/functions/_shared/alerts'

const prefs = { enabled: true, timezone: 'Asia/Kolkata', morning: '08:00', evening: '19:00', overdue: true }
const task = {
  id: 'assignment',
  title: 'Submit maths assignment',
  date: '2027-01-08',
  time: '17:00',
  reminders: [1440, 60, 30, 10, 0],
}
const at = (date: string) => new Date('2027-01-' + date + ':00+05:30')

describe('MyDay scheduler', () => {
  it('rings at a timed deadline without notification permission or a zero offset', () => {
    const local = { ...prefs, enabled: false }
    const now = at('08T17:00')
    const timed = { ...task, reminders: [10] }
    const alerts = dueAlerts([timed], local, now, true)
    expect(alerts).toHaveLength(1)
    expect(alerts[0]).toMatchObject({ taskId: timed.id, siren: true, body: 'Due now' })
    expect(dueAlerts([timed], local, at('08T16:50'), true)).toEqual([])
    expect(dueAlerts([timed], local, at('08T17:01'), true)).toEqual([])
    expect(dueAlerts([{ ...timed, alarm: false }], local, now, true)).toEqual([])
    expect(dueAlerts([{ ...timed, time: '' }], local, at('08T23:59'), true)).toEqual([])
  })
  it('uses a single siren for the due offset, honors snooze, and leaves other alerts unchanged', () => {
    const now = at('08T17:00')
    const snoozed = { ...task, snoozeUntil: at('08T17:05').toISOString() }
    expect(dueAlerts([task], prefs, now, true)).toEqual([expect.objectContaining({ siren: true })])
    expect(dueAlerts([snoozed], prefs, now, true)).toEqual([])
    expect(dueAlerts([snoozed], prefs, at('08T17:05'), true)).toEqual([
      expect.objectContaining({ siren: true, body: 'Snoozed reminder' }),
    ])
    expect(dueAlerts([task], prefs, at('08T16:50'), true)[0].siren).toBeFalsy()
    expect(dueAlerts([{ ...task, alarm: false }], prefs, now, true)[0].siren).toBeFalsy()
  })
  it('delivers all distinct offsets, tolerates cron drift and gives retries the same key', () => {
    const times = ['07T17:00', '08T16:00', '08T16:30', '08T16:50', '08T17:00']
    const keys = times.map((when) => dueAlerts([task], prefs, at(when))[0]?.key)
    expect(keys.every(Boolean)).toBe(true)
    expect(new Set(keys).size).toBe(5)
    expect(dueAlerts([task], prefs, at('08T16:53'))[0].key).toEqual(keys[3])
    expect(dueAlerts([task], prefs, at('08T16:55'))).toEqual([])
  })

  it('suppresses deleted and completed items, disabled notifications and future snoozes', () => {
    const now = at('08T16:50')
    expect(
      dueAlerts(
        [
          { ...task, deletedAt: 'x' },
          { ...task, completedAt: 'x' },
          { ...task, snoozeUntil: at('08T16:59').toISOString() },
        ],
        prefs,
        now,
      ),
    ).toEqual([])
    expect(dueAlerts([task], { ...prefs, enabled: false }, now)).toEqual([])
    expect(dueAlerts([{ ...task, snoozeUntil: now.toISOString() }], prefs, now)[0].body).toContain('Snoozed')
  })

  it('keeps the original time in overdue alerts and respects the all-day cutoff', () => {
    expect(dueAlerts([task], prefs, at('08T17:01'))[0].body).toContain('17:00')
    expect(dueAlerts([{ ...task, time: '' }], prefs, at('09T00:00'))[0].body).toContain('23:59')
    expect(dueAlerts([task], { ...prefs, overdue: false }, at('08T17:01'))).toEqual([])
  })

  it('includes pending carry-overs only in the evening and handles local dates', () => {
    const items = [task, { ...task, date: '2027-01-06' }, { ...task, date: '' }]
    expect(dueAlerts(items, prefs, at('08T08:00'))[0].body).toContain('1 task today')
    expect(dueAlerts(items, prefs, at('08T19:00'))[0].body).toContain('3 tasks still pending')
    expect(dueAlerts(items, prefs, at('08T08:06'))).toEqual([])
  })

  it('handles daylight-saving gaps and repeated hours without repeating alerts', () => {
    const eastern = { ...prefs, timezone: 'America/New_York' }
    const spring = { ...task, date: '2027-03-14', time: '03:05', reminders: [10, 1440] }
    expect(dueAlerts([spring], eastern, new Date('2027-03-14T06:55:00Z'))).toHaveLength(1)
    expect(dueAlerts([spring], eastern, new Date('2027-03-13T08:05:00Z'))).toHaveLength(1)
    const autumn = { ...task, date: '2027-11-07', time: '01:30', reminders: [0] }
    expect(dueAlerts([autumn], eastern, new Date('2027-11-07T05:30:00Z'))).toHaveLength(1)
    expect(dueAlerts([autumn], eastern, new Date('2027-11-07T06:30:00Z'))).toHaveLength(0)
  })
})
