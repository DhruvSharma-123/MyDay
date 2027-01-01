import { useEffect, useState } from 'react'
import { addDays, addYears } from 'date-fns'
import { expandRepeats, nextDate, isSeriesTail } from '../supabase/functions/_shared/recurrence'
import { localDay } from './tasks'
import { sirenEnabled } from './siren'
import type { Data, AlarmTone } from './types'

interface AlarmBridge {
  status(): string
  updateStatus?(): string
  updateApp?(): void
  requestNotifications(): void
  requestExact(): void
  openSoundSettings(): void
  scheduleTest?(tone: string): void
  openBatterySettings?(): void
  openVolume?(): void
  openAlarmSettings?(): void
  schedule(json: string): void
  test(tone: string): void
  stop(): void
}
declare global {
  interface Window {
    MyDayAndroid?: AlarmBridge
  }
}
export const android = typeof window === 'undefined' ? undefined : window.MyDayAndroid
export const apkUrl = 'https://github.com/DhruvSharma-123/MyDay/releases/latest/download/MyDay.apk'
export const refreshNative = 'myday-resume'
type Status = {
  notifications: boolean
  exact: boolean
  nextAt: number
  error: string
  nextAlarm?: number
  volume?: number
  restricted?: boolean
  dnd?: boolean
  last?: string
  lastAt?: number
  testAt?: number
}
interface PhoneEvent {
  id: string
  taskId: string
  title: string
  body: string
  at: number
  alarm: boolean
}
export interface FocusSession {
  end: number
  mode: number
}

export function readStatus(): Status {
  const blank = { notifications: false, exact: false, nextAt: 0, error: '' }
  if (!android) return blank
  try {
    return JSON.parse(android.status())
  } catch {
    return { ...blank, error: 'Android alarm status unavailable. Reopen MyDay.' }
  }
}
export function useStatus() {
  const [status, set] = useState(readStatus)
  useEffect(() => {
    if (!android) return
    const refresh = () => set(readStatus())
    const events = [refreshNative, 'myday-scheduled', 'focus']
    events.forEach((name) => window.addEventListener(name, refresh))
    return () => events.forEach((name) => window.removeEventListener(name, refresh))
  }, [])
  return status
}

// Use device-local wall times like the task editor, including across DST changes.
// Send only the fields needed by Android. Local notes and files remain in IndexedDB.
export function phoneSchedule(data: Data, focus?: FocusSession, now = new Date()) {
  const prefs = data.profile.notifications
  const siren = sirenEnabled(prefs)
  const tone: AlarmTone = prefs.tone || 'pulse'
  const enabled = siren || prefs.enabled
  const events: PhoneEvent[] = []
  const activeTaskIds: string[] = []
  // A minute picker must accept the entire current minute, including :45–:59.
  const min = now.getTime() - 60000
  const through = localDay(addYears(now, 1))
  const tasks = expandRepeats(data.tasks, localDay(now), now.toISOString())
  const daily = new Map<string, { count: number; titles: string[] }>()
  const add = (taskId: string, title: string, at: number, alarm: boolean, body: string, key: string) => {
    if (!Number.isFinite(at) || at < min) return
    events.push({
      id: [taskId, key, at].join(':'),
      taskId,
      title: title.slice(0, 160),
      body: body.slice(0, 240),
      at,
      alarm,
    })
  }
  if (enabled)
    for (const task of tasks) {
      if (task.deletedAt || task.completedAt) continue
      activeTaskIds.push(task.id)
      const series = task.repeat && isSeriesTail(tasks, task)
      let date: string | undefined = task.date
      while (date) {
        const instance = date === task.date
        const id = instance ? task.id : (task.seriesId || task.id) + '_' + date
        const wall = new Date(date + 'T' + (task.time || '23:59'))
        const due = wall.getTime()
        const alarm = siren && !!task.time && task.alarm !== false
        const snooze = instance && task.snoozeUntil ? Date.parse(task.snoozeUntil) : 0
        if (snooze && (alarm || prefs.enabled))
          add(id, task.title, snooze, alarm, 'Snoozed reminder', 'snooze')
        if (due > snooze && (alarm || (prefs.enabled && task.reminders.includes(0)))) {
          add(id, task.title, due, alarm, 'Due now', 'due')
        }
        if (prefs.enabled) {
          for (const m of new Set(task.reminders)) {
            if (!m) continue
            const at = addDays(wall, -Math.floor(m / 1440)).getTime() - (m % 1440) * 60000
            if (at > snooze)
              add(id, task.title, at, false, 'Due ' + date + ' at ' + (task.time || '23:59'), 'advance')
          }
          if (prefs.overdue && due > snooze)
            add(
              id,
              task.title,
              due + 60000,
              false,
              'Overdue · Due ' + date + ' at ' + (task.time || '23:59'),
              'overdue',
            )
          const bucket = daily.get(date) || { count: 0, titles: [] }
          bucket.count++
          if (bucket.titles.length < 3) bucket.titles.push(task.title)
          daily.set(date, bucket)
        }
        if (!series) break
        date = nextDate({ ...task, date })
        if (date && date > through) break
      }
    }
  if (prefs.enabled) {
    // Scheduled summaries are refreshed from the current task set on every edit.
    const today = localDay(now)
    let carried = tasks.filter((t) => !t.deletedAt && !t.completedAt && (!t.date || t.date < today)).length
    for (let day = now; localDay(day) <= through; day = addDays(day, 1)) {
      const date = localDay(day)
      const bucket = daily.get(date)
      const count = bucket?.count || 0
      if (prefs.morning && count)
        add(
          '',
          'Today’s schedule',
          new Date(date + 'T' + prefs.morning).getTime(),
          false,
          count + ' scheduled · ' + bucket!.titles.join(' · '),
          'morning',
        )
      carried += count
      if (prefs.evening && carried)
        add(
          '',
          'Evening check-in',
          new Date(date + 'T' + prefs.evening).getTime(),
          false,
          carried + ' pending · Open MyDay to review',
          'evening',
        )
    }
  }
  if (enabled && focus?.end)
    add(
      'focus',
      ['Focus', 'Short break', 'Long break'][focus.mode] + ' finished',
      focus.end,
      siren,
      'Open MyDay to continue',
      'focus',
    )
  events.sort((a, b) => a.at - b.at || Number(b.alarm) - Number(a.alarm))
  return { enabled, siren, tone, events: events.slice(0, 20000), activeTaskIds }
}

export function usePhoneSchedule(user: string, data: Data, date: string) {
  const [failure, setFailure] = useState('')
  useEffect(() => {
    if (!android) return
    const bridge = android
    const update = () => {
      try {
        const focus = JSON.parse(localStorage.getItem('myday-clock-' + user) || 'null')
        const schedule = phoneSchedule(data, focus)
        bridge.schedule(JSON.stringify(schedule))
        setFailure(
          schedule.events.length === 20000
            ? 'Only the first 20,000 alerts were scheduled. Reopen regularly to refresh.'
            : '',
        )
        window.dispatchEvent(new Event('myday-scheduled'))
      } catch {
        setFailure('Could not schedule Android alarms. Open the bell to check permissions.')
      }
    }
    update()
    const events = [refreshNative, 'myday-focus']
    events.forEach((n) => window.addEventListener(n, update))
    return () => events.forEach((n) => window.removeEventListener(n, update))
  }, [user, data, date])
  return failure
}
