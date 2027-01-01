import { android, useStatus } from './android'
import { useState, useEffect } from 'react'
import {
  Backpack,
  User,
  Briefcase,
  GraduationCap,
  Heart,
  Dumbbell,
  Home,
  Coffee,
  Plane,
  Book,
  ShoppingBag,
  Palette,
  Paperclip,
  Plus,
  Sparkles,
  Trash2,
  X,
  Download,
  Bell,
  Repeat2,
} from 'lucide-react'
import { Modal } from './Modal'
import { localDay, uid, clockLabel } from './tasks'
import type { Task, Category, Repeat, Priority } from './types'
import { getFile, putFile, saveAs } from './storage'
import { downloadFile } from './cloud'

const icons = {
  User,
  Briefcase,
  GraduationCap,
  Heart,
  Dumbbell,
  Home,
  Coffee,
  Plane,
  Book,
  ShoppingBag,
  Palette,
  Backpack,
}
export function CategoryIcon({ cat }: { cat: Category }) {
  const Icon = icons[cat.icon as keyof typeof icons] || User
  return <Icon size={19} color={cat.color} />
}
export function CategoryForm({
  categories,
  onClose,
  onSave,
}: {
  categories: Category[]
  onClose: () => void
  onSave: (c: Category) => void
}) {
  const [name, setName] = useState('')
  const [icon, setIcon] = useState('Book')
  const [color, setColor] = useState('#8055f4')
  const invalid = !name.trim() || categories.some((c) => c.name.toLowerCase() === name.trim().toLowerCase())
  return (
    <Modal title="New category" onClose={onClose}>
      <form
        className="form-stack"
        onSubmit={(e) => {
          e.preventDefault()
          if (!invalid) onSave({ id: uid(), name: name.trim(), color, icon })
        }}
      >
        <label>
          Name
          <input
            autoFocus
            value={name}
            maxLength={30}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Travel"
            required
          />
        </label>
        {invalid && name.trim() && <p className="error">That category already exists.</p>}
        <label className="flex items-center justify-between">
          Color
          <input type="color" value={color} onChange={(e) => setColor(e.target.value)} />
        </label>
        <div className="grid grid-cols-6 gap-2">
          {Object.entries(icons).map(([key, I]) => (
            <button
              type="button"
              className="icon-btn"
              aria-pressed={key === icon}
              aria-label={key}
              key={key}
              onClick={() => setIcon(key)}
            >
              <I color={color} size={21} />
            </button>
          ))}
        </div>
        <button className="btn primary" disabled={invalid}>
          Create category
        </button>
      </form>
    </Modal>
  )
}
type Props = {
  task: Task
  isNew: boolean
  user: string
  categories: Category[]
  tasks: Task[]
  onSave: (t: Task) => void
  onCategory: (c: Category) => void
  onClose: () => void
  onDelete: (t: Task) => void
  enabled: boolean
  siren: boolean
}
export function Editor({
  task,
  isNew,
  user,
  categories,
  tasks,
  onSave,
  onCategory,
  onClose,
  onDelete,
  enabled,
  siren,
}: Props) {
  const [t, set] = useState(task)
  const [category, setCategory] = useState(false)
  const [error, setError] = useState('')
  const [suggest, setSuggest] = useState<Task>()
  const [files, setFiles] = useState(new Map<string, File>())
  const [busy, setBusy] = useState(false)
  const [custom, setCustom] = useState('')
  const device = useStatus()
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!android || !t.time) return
    setNow(Date.now())
    const tick = setInterval(() => setNow(Date.now()), 10000)
    return () => clearInterval(tick)
  }, [t.time, t.date])
  function alarmWarning() {
    if (!android || !t.time || !t.date || t.completedAt) return
    const at = new Date(t.date + 'T' + t.time).getTime()
    if (at + 60000 <= now) return 'This time has passed. Choose a future time for a new alarm.'
    if (!siren) return 'Task alarms are off. Open the bell and turn on the 30-second alarm.'
    if (t.alarm === false) return 'The 30-second alarm is off for this task.'
    if (!device.notifications || !device.exact)
      return 'Open the bell and allow notifications and exact alarms for screen-off alerts.'
    if (device.error) return device.error
    if (device.volume === 0) return 'Alarm volume is muted. Open the bell to raise it.'
    if (device.restricted) return 'Android may delay this alarm. Open the bell to check battery settings.'
    if (device.dnd) return 'Do Not Disturb is on. Check whether your phone allows alarms.'
  }
  const warning = alarmWarning()
  const change = (patch: Partial<Task>) => {
    set((prev) => ({ ...prev, ...patch }))
    setError('')
  }
  const repeat = (patch: Partial<Repeat>) => change({ repeat: { ...t.repeat!, ...patch } })
  useEffect(() => {
    if (!isNew || t.title.trim().length < 4) return
    let valid = true
    const id = setTimeout(async () => {
      try {
        const { parseText } = await import('./import/parse')
        const parsed = parseText(t.title)[0]?.task
        if (valid && parsed?.date && parsed.title !== t.title) setSuggest(parsed)
      } catch {
        if (valid) setError('Date detection unavailable. You can still set the date below.')
      }
    }, 320)
    return () => {
      valid = false
      clearTimeout(id)
    }
  }, [t.title, isNew])
  function reminder(m: number) {
    change({
      reminders: t.reminders.includes(m)
        ? t.reminders.filter((x) => x !== m)
        : [...t.reminders, m].sort((a, b) => a - b),
    })
  }
  async function save() {
    if (!t.title.trim()) return setError('Add a task name.')
    if (t.time && t.endTime && t.time >= t.endTime)
      return setError('Choose an end time after the start time.')
    if (
      tasks.some(
        (task) =>
          task.id !== t.id &&
          task.title.trim().toLowerCase() === t.title.trim().toLowerCase() &&
          task.date === t.date &&
          task.time === t.time,
      )
    )
      return setError('There is already a task with this title and time.')
    try {
      setBusy(true)
      for (const { id } of t.attachments) if (files.has(id)) await putFile(user, id, files.get(id)!)
      onSave({
        ...t,
        title: t.title.trim(),
        subtasks: t.subtasks.filter((s) => s.title.trim()),
        snoozeUntil: task.date === t.date && task.time === t.time ? t.snoozeUntil : undefined,
      })
    } catch {
      setError('Could not save attachment. Check device storage.')
    } finally {
      setBusy(false)
    }
  }
  async function download(id: string, name: string) {
    try {
      const blob =
        files.get(id) || (await getFile(user, id)) || (user !== 'guest' && (await downloadFile(user, id)))
      if (!blob) throw Error()
      saveAs(blob, name)
    } catch {
      setError('Could not load this attachment. Connect to the internet and try again.')
    }
  }
  return (
    <Modal title={isNew ? 'Add task' : 'Edit task'} onClose={onClose}>
      <form
        className="form-stack"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <label>
          Task name
          <input
            autoFocus
            placeholder="Submit maths assignment next Friday at 5 PM"
            value={t.title}
            maxLength={350}
            required
            onChange={(e) => {
              setSuggest(undefined)
              change({ title: e.target.value })
            }}
          />
        </label>
        {suggest && (
          <button
            type="button"
            className="auto-date"
            onClick={() => {
              change({
                title: suggest.title,
                date: suggest.date,
                time: suggest.time,
                endTime: suggest.endTime,
                repeat: suggest.repeat || t.repeat,
                priority: suggest.priority === 'medium' ? t.priority : suggest.priority,
                location: suggest.location || t.location,
                notes: suggest.notes || t.notes,
              })
              setSuggest(undefined)
            }}
          >
            <Sparkles size={17} />
            Apply {suggest.date} · {clockLabel(suggest.time)}
            {suggest.repeat ? ' · Repeat' : ''}
          </button>
        )}
        <div className="editor-dates">
          <label>
            Due date
            <input
              type="date"
              min="1900-01-01"
              max="9999-12-31"
              value={t.date}
              onChange={(e) =>
                change(
                  e.target.value
                    ? { date: e.target.value }
                    : { date: '', time: '', endTime: '', repeat: undefined },
                )
              }
            />
          </label>
          <label>
            Time
            <input
              type="time"
              value={t.time}
              onChange={(e) =>
                change({
                  time: e.target.value,
                  date: t.date || localDay(),
                  endTime: e.target.value ? t.endTime : '',
                })
              }
            />
          </label>
          {t.time && (
            <label>
              End
              <input
                type="time"
                value={t.endTime || ''}
                onChange={(e) => change({ endTime: e.target.value })}
              />
            </label>
          )}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label>
            Priority
            <select value={t.priority} onChange={(e) => change({ priority: e.target.value as Priority })}>
              {['High', 'Medium', 'Low'].map((k) => (
                <option key={k} value={k.toLowerCase()}>
                  {k}
                </option>
              ))}
            </select>
          </label>
          <label>
            Category
            <select
              value={t.categoryId}
              onChange={(e) =>
                e.target.value === 'new' ? setCategory(true) : change({ categoryId: e.target.value })
              }
            >
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
              <option value="new">＋ New category…</option>
            </select>
          </label>
        </div>
        {t.date && (
          <>
            <label>
              <span className="label-title">
                <Repeat2 />
                Repeat
              </span>
              <select
                value={t.repeat?.unit || ''}
                onChange={(e) =>
                  change({
                    repeat: e.target.value
                      ? { unit: e.target.value as Repeat['unit'], interval: 1 }
                      : undefined,
                  })
                }
              >
                <option value="">Never</option>
                <option value="day">Daily</option>
                <option value="week">Weekly</option>
                <option value="month">Monthly</option>
                <option value="year">Yearly</option>
              </select>
            </label>
            {t.repeat && (
              <div className="form-stack soft-box">
                <div className="grid grid-cols-2 gap-3">
                  <label>
                    Every ({t.repeat.unit}s)
                    <input
                      type="number"
                      min="1"
                      max="365"
                      required
                      value={t.repeat.interval || ''}
                      onChange={(e) => repeat({ interval: Number(e.target.value) })}
                    />
                  </label>
                  <label>
                    Until (optional)
                    <input
                      type="date"
                      min={t.date}
                      value={t.repeat.until || ''}
                      onChange={(e) => repeat({ until: e.target.value })}
                    />
                  </label>
                </div>
                {t.repeat.unit === 'week' && (
                  <div className="flex justify-between">
                    {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((d, i) => {
                      const days = t.repeat?.weekdays || [new Date(t.date + 'T12:00').getDay()]
                      return (
                        <button
                          type="button"
                          className="chip"
                          key={d}
                          aria-pressed={days.includes(i)}
                          onClick={() =>
                            repeat({
                              weekdays: days.includes(i) ? days.filter((v) => v !== i) : [...days, i],
                            })
                          }
                        >
                          {d}
                        </button>
                      )
                    })}
                  </div>
                )}
                <p className="hint">
                  The next task appears on completion or when its reminder or date arrives.
                </p>
              </div>
            )}
            {t.time && siren && (
              <label className="switch-row">
                30-second alarm at task time
                <input
                  type="checkbox"
                  checked={t.alarm !== false}
                  onChange={(e) => change({ alarm: e.target.checked })}
                />
              </label>
            )}
            <div>
              <span className="label-title">
                <Bell />
                {t.time && siren && t.alarm !== false ? 'Advance reminders' : 'Reminders'}{' '}
                {!t.time && '· due at 11:59 PM'}
              </span>
              <div className="flex flex-wrap gap-2 mt-2">
                {Array.from(new Set([0, 10, 30, 60, 1440, ...t.reminders]))
                  .filter((m) => m > 0 || !t.time || !siren || t.alarm === false)
                  .map((m) => (
                    <button
                      key={m}
                      className="chip"
                      type="button"
                      aria-pressed={t.reminders.includes(m)}
                      onClick={() => reminder(m)}
                    >
                      {m === 0 ? 'At time' : m === 60 ? '1 hr' : m === 1440 ? '1 day' : m + ' min'}
                    </button>
                  ))}
              </div>
              <div className="flex items-center gap-2 mt-2">
                <input
                  type="number"
                  min="1"
                  max="525600"
                  aria-label="Minutes before"
                  value={custom}
                  onChange={(e) => setCustom(e.target.value)}
                  placeholder="Custom minutes before"
                />
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Add reminder"
                  disabled={
                    !Number.isInteger(+custom) ||
                    +custom < 1 ||
                    +custom > 525600 ||
                    t.reminders.includes(+custom)
                  }
                  onClick={() => {
                    reminder(+custom)
                    setCustom('')
                  }}
                >
                  <Plus size={18} />
                </button>
              </div>
              {!enabled && (
                <p className="hint mt-2">
                  {t.time && siren && t.alarm !== false
                    ? android
                      ? 'Use the bell to enable advance notifications.'
                      : 'Keep MyDay open for sound. Tap the bell to enable notifications.'
                    : 'Use the bell in the header to enable notifications.'}
                </p>
              )}
            </div>
          </>
        )}
        <label>
          Location
          <input
            value={t.location}
            placeholder="Add a place or link"
            onChange={(e) => change({ location: e.target.value })}
          />
        </label>
        <label>
          Notes
          <textarea
            rows={2}
            value={t.notes}
            placeholder="Add details or instructions"
            onChange={(e) => change({ notes: e.target.value })}
          />
        </label>
        {t.subtasks.map((s) => (
          <div className="flex gap-2 items-center" key={s.id}>
            <input
              type="checkbox"
              aria-label={'Complete subtask ' + s.title}
              checked={s.done}
              onChange={() =>
                change({ subtasks: t.subtasks.map((i) => (i === s ? { ...s, done: !s.done } : i)) })
              }
            />
            <input
              aria-label="Subtask"
              autoFocus
              value={s.title}
              placeholder="Subtask"
              onChange={(e) =>
                change({ subtasks: t.subtasks.map((i) => (i === s ? { ...s, title: e.target.value } : i)) })
              }
            />
            <button
              type="button"
              aria-label="Remove subtask"
              onClick={() => change({ subtasks: t.subtasks.filter((i) => i !== s) })}
            >
              <X size={18} />
            </button>
          </div>
        ))}
        <div className="flex flex-wrap items-center gap-5">
          <button
            type="button"
            className="text-btn"
            onClick={() => change({ subtasks: [...t.subtasks, { id: uid(), title: '', done: false }] })}
          >
            <Plus size={17} />
            Add subtask
          </button>
          <label className="text-btn file-label">
            <Paperclip size={16} />
            Attach files
            <input
              type="file"
              multiple
              onChange={(e) => {
                const incoming = Array.from(e.target.files || [])
                e.target.value = ''
                if (incoming.some((f) => f.size > 25 * 1024 ** 2))
                  return setError('Attachments must be 25 MB or smaller each.')
                const map = new Map(files)
                const additions = incoming.map((f) => {
                  const id = uid()
                  map.set(id, f)
                  return { id, name: f.name, size: f.size, type: f.type }
                })
                setFiles(map)
                change({ attachments: [...t.attachments, ...additions] })
              }}
            />
          </label>
        </div>
        {t.attachments.map((f) => (
          <div className="flex items-center gap-2 justify-between" key={f.id}>
            <button className="text-btn break-all" type="button" onClick={() => download(f.id, f.name)}>
              <Download size={16} />
              {f.name}
            </button>
            <button
              type="button"
              aria-label="Remove file"
              onClick={() => change({ attachments: t.attachments.filter((i) => i !== f) })}
            >
              <X size={18} />
            </button>
          </div>
        ))}
        <div className="form-end">
          {!error && warning && (
            <p className="error" role="status">
              {warning}
            </p>
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <div className="flex items-center gap-3">
            {!isNew && (
              <button
                type="button"
                className="icon-btn danger"
                aria-label="Delete task"
                onClick={() => onDelete(task)}
              >
                <Trash2 size={18} />
              </button>
            )}
            <button className="btn primary flex-1" disabled={busy}>
              {busy ? 'Saving…' : isNew ? 'Save task' : 'Save changes'}
            </button>
          </div>
        </div>
      </form>
      {category && (
        <CategoryForm
          categories={categories}
          onClose={() => setCategory(false)}
          onSave={(c) => {
            onCategory(c)
            change({ categoryId: c.id })
            setCategory(false)
          }}
        />
      )}
    </Modal>
  )
}
