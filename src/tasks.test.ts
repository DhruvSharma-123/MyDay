import { it, expect } from 'vitest'
import { newTask, emptyData, mergeData, toggleTask, filterTasks, isOverdue } from './tasks'
import { expandRepeats } from '../supabase/functions/_shared/recurrence'
it('preserves the missed due date and defers undated tasks', () => {
  const now = new Date('2027-04-06T13:00')
  const task = newTask('2027-04-04', '16:00')
  const someday = newTask('')
  expect(filterTasks([task, someday], 'pending', now)).toHaveLength(2)
  expect(filterTasks([task, someday], 'overdue', now)).toEqual([task])
  expect(task.date).toBe('2027-04-04')
  expect(isOverdue(someday, now)).toBe(false)
})
it('keeps synced tombstones and newer task edits', () => {
  const t = newTask()
  const newer = { ...t, updatedAt: '2100-01-01T00:00:00.000Z', deletedAt: '2100-01-01T00:00:00.000Z' }
  expect(mergeData({ ...emptyData(), tasks: [newer] }, { ...emptyData(), tasks: [t] }).tasks).toEqual([newer])
})
it('never duplicates a new instance after opening the same series on two devices', () => {
  const t = { ...newTask('2027-05-01', '09:00'), repeat: { unit: 'day' as const, interval: 1 } }
  const a = toggleTask([t], t)
  const b = expandRepeats([t], '2027-05-02', '2027-05-02T09:00:00.000Z')
  expect(a[1].id).toBe(b[1].id)
  expect(mergeData({ ...emptyData(), tasks: a }, { ...emptyData(), tasks: b }).tasks).toHaveLength(2)
  const reopened = toggleTask(a, a[0])
  expect(toggleTask(reopened, reopened[0])).toHaveLength(2)
})
