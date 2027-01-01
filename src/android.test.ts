import { describe, it, expect } from 'vitest'
import { phoneSchedule } from './android'
import { emptyData, newTask } from './tasks'

const now = new Date('2030-04-15T22:00:00')
describe('Phone alarm scheduling', () => {
  it('keeps task L throughout its selected 03:54 minute, even at 03:54:59', () => {
    const data = emptyData()
    const task = { ...newTask('2027-01-02', '03:54'), title: 'L' }
    data.tasks = [task]
    const due = new Date('2027-01-02T03:54:00').getTime()
    for (const offset of [-90000, 0, 45001, 59999]) {
      expect(phoneSchedule(data, undefined, new Date(due + offset)).events).toMatchObject([
        { at: due, taskId: task.id, alarm: true },
      ])
    }
    expect(phoneSchedule(data, undefined, new Date(due + 61000)).events).toEqual([])
    data.tasks = [{ ...task, alarm: false }]
    expect(phoneSchedule(data, undefined, new Date(due)).events).toEqual([])
  })
  it('schedules a timed alert for 22:10 while normal browser notifications are off', () => {
    const data = emptyData()
    const task = {
      ...newTask('2030-04-15', '22:10'),
      title: 'Submit maths',
      notes: 'private',
      location: 'private',
    }
    data.tasks = [task]
    const schedule = phoneSchedule(data, undefined, now)
    expect(schedule.enabled).toBe(true)
    expect(schedule.events).toHaveLength(1)
    expect(schedule.events[0]).toMatchObject({
      taskId: task.id,
      title: task.title,
      alarm: true,
      at: new Date('2030-04-15T22:10:00').getTime(),
    })
    expect(JSON.stringify(schedule)).not.toContain('private')
    data.tasks = [{ ...task, completedAt: now.toISOString() }]
    expect(phoneSchedule(data, undefined, now).events).toEqual([])
  })
  it('includes earlier reminders, snooze, a full year of repeats, and active timer', () => {
    const data = emptyData()
    data.profile.notifications = { ...data.profile.notifications, tone: 'bell', enabled: true }
    const task = {
      ...newTask('2030-04-15', '22:10'),
      title: 'Lecture',
      repeat: { unit: 'week' as const, interval: 1 },
    }
    data.tasks = [task]
    const payload = phoneSchedule(data, { mode: 0, end: now.getTime() + 60000 }, now)
    expect(payload.tone).toBe('bell')
    expect(payload.events.filter((e) => e.alarm && e.taskId !== 'focus').length).toBe(53)
    expect(payload.events[0]).toMatchObject({ alarm: false, at: now.getTime() })
    expect(payload.events[1]).toMatchObject({ alarm: true, taskId: 'focus' })
    expect(new Set(payload.events.map((e) => e.id)).size).toBe(payload.events.length)
    const until = now.getTime() + 1200000
    data.tasks = [{ ...task, snoozeUntil: new Date(until).toISOString() }]
    const snooze = phoneSchedule(data, undefined, now)
    expect(snooze.events.filter((e) => e.taskId === task.id)).toEqual([
      expect.objectContaining({ alarm: true, at: until }),
    ])
  })
  it('keeps overdue pending IDs for notification snoozes and drops cancelled work', () => {
    const data = emptyData()
    const task = newTask('2030-04-10', '16:00')
    data.tasks = [
      task,
      { ...newTask(), deletedAt: now.toISOString() },
      { ...newTask(), completedAt: now.toISOString() },
    ]
    expect(phoneSchedule(data, undefined, now)).toMatchObject({ activeTaskIds: [task.id], events: [] })
  })
  it('does not revive deleted repeat tails or emit duplicate due alerts', () => {
    const task = {
      ...newTask('2030-04-15', '22:10'),
      repeat: { unit: 'day' as const, interval: 1 },
      reminders: [0, 10],
    }
    const data = emptyData()
    data.profile.notifications = {
      ...data.profile.notifications,
      enabled: true,
      overdue: false,
      morning: '',
      evening: '',
    }
    data.tasks = [
      task,
      {
        ...task,
        date: '2030-04-16',
        seriesId: task.id,
        id: task.id + '_2030-04-16',
        deletedAt: now.toISOString(),
      },
    ]
    const payload = phoneSchedule(data, undefined, now)
    expect(payload.events.filter((e) => e.alarm)).toHaveLength(1)
  })
})
