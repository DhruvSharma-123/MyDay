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
