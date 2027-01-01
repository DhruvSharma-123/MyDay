import { describe, expect, it } from 'vitest'
import { dueAlerts } from '../../supabase/functions/_shared/alerts'
import {
  createOccurrence,
  expandRepeats,
  isSeriesTail,
  nextDate,
} from '../../supabase/functions/_shared/recurrence'

const task = {
  id: 'daily',
  title: 'Study French',
  date: '2027-01-05',
  time: '17:00',
  subtasks: [{ title: 'Listen', done: true }],
  repeat: { unit: 'day' as const, interval: 1 },
  reminders: [10],
  updatedAt: '2027-01-01T00:00:00Z',
}
const now = '2027-01-08T11:20:00Z'
const prefs = { enabled: true, timezone: 'Asia/Kolkata', morning: '', evening: '', overdue: true }

describe('recurring work', () => {
  it('limits ancient daily schedules to the existing original plus 30 calendar days', () => {
    const original = { ...task, date: '1900-01-01' }
    const list = expandRepeats([original], '2027-01-08', now)
    expect(list).toHaveLength(31)
    expect(list[0].date).toBe('1900-01-01')
    expect(list[1].date).toBe('2026-12-10')
    expect(list[30].date).toBe('2027-01-08')
    expect(expandRepeats(list, '2027-01-08', now)).toBe(list)
  })
  it('keeps overdue originals and creates independently completable missed dates only once', () => {
    const result = expandRepeats([task], '2027-01-08', now)
    expect(result).toHaveLength(4)
    expect(result[0]).toBe(task)
    expect(result[3].subtasks[0].done).toBe(false)
    expect(result[3].id).toBe('daily_2027-01-08')
    expect(expandRepeats(result, '2027-01-08', now)).toBe(result)
    expect(isSeriesTail(result, task)).toBe(false)
    expect(isSeriesTail(result, result[3])).toBe(true)
  })

  it('honors deleted, completed and discontinued tails even with unfinished prior work', () => {
    const last = createOccurrence(task, '2027-01-06', now)
    for (const end of [{ deletedAt: now }, { completedAt: now }, { repeat: undefined }]) {
      const list = [{ ...last, ...end }, task]
      expect(expandRepeats(list, '2027-01-08', now)).toBe(list)
      expect(dueAlerts(list, prefs, new Date(now))).toEqual([])
    }
  })

  it('sends closed-app reminders for missed series and uses the same ID after sync', () => {
    const when = new Date(now)
    const fired = dueAlerts([task], prefs, when)
    expect(fired.map((alert) => alert.taskId)).toEqual(['daily_2027-01-08'])
    expect(dueAlerts(expandRepeats([task], '2027-01-08', now), prefs, when)).toEqual(fired)
    const dayBefore = { ...task, reminders: [1440] }
    expect(dueAlerts([dayBefore], prefs, new Date('2027-01-08T11:30:00Z'))[0].taskId).toBe('daily_2027-01-09')
  })

  it('supports inclusive end dates, weekday intervals and shorter months', () => {
    const end = { ...task, repeat: { ...task.repeat, until: '2027-01-06' } }
    expect(expandRepeats([end], '2027-01-08', now)).toHaveLength(2)
    const weekly = { ...task, repeat: { unit: 'week' as const, interval: 2, weekdays: [2, 4] } }
    expect(nextDate(weekly)).toBe('2027-01-07')
    expect(nextDate({ ...weekly, date: '2027-01-07' })).toBe('2027-01-19')
    expect(nextDate({ ...task, date: '2027-01-31', repeat: { unit: 'month', interval: 1 } })).toBe(
      '2027-02-28',
    )
  })
})
