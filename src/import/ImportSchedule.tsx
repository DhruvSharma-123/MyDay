import { useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  ChevronDown,
  CloudUpload,
  FileText,
  LoaderCircle,
  LockKeyhole,
  X,
} from 'lucide-react'
import { Modal } from '../Modal'
import { supabase } from '../cloud'
import type { Category, Repeat, Task } from '../types'
import { duplicates, weekdays, type Candidate } from './parse'
import { accepted, extract } from './files'
import './import.css'

type Props = {
  tasks: Task[]
  categories: Category[]
  onClose: () => void
  onSave: (tasks: Task[]) => void
}

function validation(task: Task) {
  if (!task.title.trim()) return 'Enter a title'
  if (task.title.trim().length > 350) return 'Use up to 350 characters'
  if (task.date && (task.date < '1900-01-01' || task.date.length !== 10))
    return 'Choose a year from 1900 to 9999'
  if (task.notes.length > 30000) return 'Shorten notes to 30,000 characters'
  if (!task.date && (task.time || task.repeat)) return 'Choose a date'
  if (task.endTime && (!task.time || task.endTime <= task.time)) return 'Check end time'
  if (task.repeat?.until && task.date > task.repeat.until) return 'Check repeat end'
  return ''
}

function ReviewCard({
  item,
  categories,
  duplicate,
  skipped,
  onSkip,
  update,
}: {
  item: Candidate
  categories: Category[]
  duplicate: boolean
  skipped: boolean
  onSkip: () => void
  update: (fields: Partial<Task>) => void
}) {
  const { task, source } = item
  const issues = item.issues.filter(
    (message) =>
      !(task.date && message === 'No date') &&
      !(task.time && message === 'No time') &&
      !(task.title.trim() && message === 'No title'),
  )
  const repeat = task.repeat
  const problem = validation(task)
  return (
    <article className={'import-review' + (skipped || duplicate ? ' excluded' : '')}>
      <div className="import-review-head">
        <input
          type="checkbox"
          aria-label={'Include ' + task.title}
          checked={!duplicate && !skipped}
          disabled={duplicate}
          onChange={onSkip}
        />
        <input
          type="text"
          aria-label="Task title"
          value={task.title}
          placeholder="Task title"
          onChange={(e) => update({ title: e.target.value })}
        />
      </div>
      <div className="import-review-status">
        <span title={source}>{source}</span>
        {task.completedAt && <span>Completed</span>}
        {duplicate ? (
          <b>Duplicate · excluded</b>
        ) : problem ? (
          <b>{problem}</b>
        ) : (
          !!issues.length && (
            <strong>
              <AlertTriangle size={13} /> {issues.join(' · ')}
            </strong>
          )
        )}
      </div>
      <div className="import-fields">
        <label>
          Date
          <input
            type="date"
            min="1900-01-01"
            max="9999-12-31"
            value={task.date}
            onChange={(e) => update({ date: e.target.value })}
          />
        </label>
        <label>
          Time
          <input type="time" value={task.time} onChange={(e) => update({ time: e.target.value })} />
        </label>
        <label>
          Priority
          <select
            value={task.priority}
            onChange={(e) => update({ priority: e.target.value as Task['priority'] })}
          >
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
        </label>
        <label>
          Repeat
          <select
            value={repeat?.unit ?? ''}
            onChange={(e) =>
              update({
                repeat: e.target.value ? { unit: e.target.value as Repeat['unit'], interval: 1 } : undefined,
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
      </div>
      <details>
        <summary>
          Details & reminders <ChevronDown size={15} />
        </summary>
        <div className="import-fields details-fields">
          <label>
            End time
            <input
              type="time"
              value={task.endTime || ''}
              onChange={(e) => update({ endTime: e.target.value })}
            />
          </label>
          <label>
            Category
            <select value={task.categoryId} onChange={(e) => update({ categoryId: e.target.value })}>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          {repeat && (
            <>
              <label>
                Every {repeat.unit}(s)
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={repeat.interval}
                  onChange={(e) =>
                    update({
                      repeat: {
                        ...repeat,
                        interval: Math.min(365, Math.max(1, parseInt(e.target.value) || 1)),
                      },
                    })
                  }
                />
              </label>
              <label>
                Repeat until
                <input
                  type="date"
                  max="9999-12-31"
                  value={repeat.until || ''}
                  min={task.date}
                  onChange={(e) => update({ repeat: { ...repeat, until: e.target.value || undefined } })}
                />
              </label>
            </>
          )}
        </div>
        {repeat?.unit === 'week' && (
          <div className="import-choices">
            <span>Weekdays</span>
            {weekdays.map((day, index) => {
              const days = repeat.weekdays || []
              return (
                <label key={day}>
                  <input
                    type="checkbox"
                    checked={days.includes(index)}
                    onChange={() => {
                      const next = days.includes(index) ? days.filter((i) => i !== index) : [...days, index]
                      update({ repeat: { ...repeat, weekdays: next } })
                    }}
                  />
                  {day}
                </label>
              )
            })}
          </div>
        )}
        <label>
          Location
          <input value={task.location} onChange={(e) => update({ location: e.target.value })} />
        </label>
        <label>
          Notes
          <textarea value={task.notes} rows={2} onChange={(e) => update({ notes: e.target.value })} />
        </label>
        {task.subtasks.map((s) => (
          <label key={s.id} className="import-checklist">
            <input
              type="checkbox"
              aria-label={'Completed ' + s.title}
              checked={s.done}
              onChange={() =>
                update({ subtasks: task.subtasks.map((t) => (t === s ? { ...s, done: !s.done } : t)) })
              }
            />
            <input
              aria-label="Subtask"
              value={s.title}
              onChange={(e) =>
                update({
                  subtasks: task.subtasks.map((t) => (t === s ? { ...s, title: e.target.value } : t)),
                })
              }
            />
          </label>
        ))}
        <div className="import-choices">
          <span>Remind before</span>
          {Array.from(new Set([0, 10, 30, 60, 1440, ...task.reminders])).map((n) => (
            <label key={n}>
              <input
                type="checkbox"
                checked={task.reminders.includes(n)}
                onChange={() =>
                  update({
                    reminders: task.reminders.includes(n)
                      ? task.reminders.filter((m) => m !== n)
                      : [...task.reminders, n],
                  })
                }
              />
              {n === 60 ? '1 hr' : n === 1440 ? '1 day' : n === 0 ? 'At due time' : n + ' min'}
            </label>
          ))}
        </div>
      </details>
    </article>
  )
}

export default function ImportSchedule({ tasks, categories, onSave, onClose }: Props) {
  const [text, setText] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [items, setItems] = useState<Candidate[]>([])
  const [skipped, setSkipped] = useState(new Set<string>())
  const [errors, setErrors] = useState<string[]>([])
  const [consent, setConsent] = useState(false)
  const [progress, setProgress] = useState('')
  const [drag, setDrag] = useState(false)
  const controller = useRef<AbortController | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const camera = useRef<HTMLInputElement>(null)
  const top = useRef<HTMLDivElement>(null)
  useEffect(() => () => controller.current?.abort(), [])
  const duplicate = duplicates(items, tasks, skipped)
  const selected = items.map((i) => i.task).filter((t) => !skipped.has(t.id) && !duplicate.has(t.id))
  const invalid = selected.some(validation)
  const review = !!items.length
  function addFiles(incoming: FileList | null) {
    setConsent(false)
    if (!incoming?.length) return
    const next = [...files, ...Array.from(incoming)]
    if (
      next.length > 12 ||
      next.reduce((n, f) => n + f.size, 0) > 40000000 ||
      next.some((f) => f.size > 15000000)
    ) {
      setErrors(['Choose up to 12 files, 15 MB each and 40 MB total.'])
      return
    }
    setErrors([])
    setFiles(next)
  }
  async function preview() {
    const abort = new AbortController()
    controller.current = abort
    setErrors([])
    setSkipped(new Set())
    setProgress('Reading schedule…')
    try {
      const result = await extract(text, files, consent, setProgress, abort.signal)
      if (abort.signal.aborted) return
      setItems(
        result.items.map((item) => {
          if (!item.categoryName) return item
          const category = categories.find((c) => c.name.toLowerCase() === item.categoryName?.toLowerCase())
          return category
            ? { ...item, task: { ...item.task, categoryId: category.id } }
            : { ...item, issues: [...item.issues, 'Unknown category'] }
        }),
      )
      setErrors(result.errors)
    } catch (error) {
      if (!abort.signal.aborted)
        setErrors([error instanceof Error ? error.message : 'Unable to read schedule.'])
    } finally {
      if (!abort.signal.aborted) {
        setProgress('')
        setConsent(false)
        requestAnimationFrame(() => top.current?.scrollIntoView({ block: 'start' }))
      }
    }
  }
  function close() {
    controller.current?.abort()
    onClose()
  }
  return (
    <Modal title={review ? 'Review tasks' : 'Import schedule'} wide onClose={close}>
      <div className="import-schedule" ref={top}>
        {errors.length > 0 && (
          <div className="import-error" role="alert">
            {errors.map((error, i) => (
              <p key={i}>{error}</p>
            ))}
          </div>
        )}
        {progress ? (
          <div className="import-loading" role="status">
            <LoaderCircle size={28} />
            <span>{progress}</span>
            <button className="btn" onClick={close}>
              Cancel
            </button>
          </div>
        ) : !review ? (
          <>
            <label className="import-text">
              Type or paste a schedule
              <textarea
                rows={4}
                maxLength={24000}
                placeholder="Submit maths assignment next Friday at 5 PM"
                value={text}
                onChange={(e) => {
                  setText(e.target.value)
                  setConsent(false)
                }}
                onPaste={(e) => {
                  if (e.clipboardData.files.length) {
                    e.preventDefault()
                    addFiles(e.clipboardData.files)
                  }
                }}
              />
            </label>
            <div className="import-divider">or add files</div>
            <input
              hidden
              type="file"
              multiple
              accept={accepted}
              ref={fileInput}
              aria-label="Choose schedule files"
              onChange={(e) => {
                addFiles(e.target.files)
                e.target.value = ''
              }}
            />
            <input
              hidden
              type="file"
              accept="image/*"
              capture="environment"
              ref={camera}
              aria-label="Take a photo"
              onChange={(e) => {
                addFiles(e.target.files)
                e.target.value = ''
              }}
            />
            <div
              className={'import-drop' + (drag ? ' dragging' : '')}
              onDragOver={(e) => {
                e.preventDefault()
                setDrag(true)
              }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e) => {
                e.preventDefault()
                setDrag(false)
                addFiles(e.dataTransfer.files)
              }}
            >
              <CloudUpload size={29} />
              <strong>Drop your schedule here</strong>
              <p>Photos, screenshots, PDF, Word, Excel, CSV, text or ICS</p>
              <div>
                <button className="btn" onClick={() => fileInput.current?.click()}>
                  <FileText size={16} /> Choose files
                </button>
                <button className="btn" onClick={() => camera.current?.click()}>
                  <Camera size={16} /> Camera
                </button>
              </div>
            </div>
            {files.map((file, i) => (
              <div key={i} className="import-file">
                <FileText size={16} />
                <span>{file.name}</span>
                <button
                  aria-label={'Remove ' + file.name}
                  className="icon-btn"
                  onClick={() => {
                    setFiles(files.filter((_, j) => j !== i))
                    setConsent(false)
                  }}
                >
                  <X size={15} />
                </button>
              </div>
            ))}
            <p className="import-private">
              <LockKeyhole size={14} /> Local extraction keeps your documents on this device. Review every
              task before saving.
            </p>
            {supabase && (
              <label className="import-consent">
                <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
                <span>
                  Use AI for this preview. I consent to sending this text and selected document content,
                  including photos and PDF pages, through Supabase to the configured AI provider. Provider
                  fees and retention policies may apply.
                </span>
              </label>
            )}
            <button
              className="btn primary import-submit"
              disabled={!text.trim() && !files.length}
              onClick={preview}
            >
              {consent ? 'Send to AI & preview' : 'Preview tasks'}
            </button>
          </>
        ) : (
          <>
            <div className="import-list-head">
              <span>
                {selected.length} of {items.length} selected
                {duplicate.size
                  ? ' · ' + duplicate.size + (duplicate.size === 1 ? ' duplicate' : ' duplicates')
                  : ''}
              </span>
              <button
                disabled={duplicate.size === items.length}
                onClick={() => setSkipped(skipped.size ? new Set() : new Set(items.map((i) => i.task.id)))}
              >
                {skipped.size ? 'Select all' : 'Deselect all'}
              </button>
            </div>
            {items.map((item, index) => (
              <ReviewCard
                key={item.task.id}
                item={item}
                categories={categories}
                duplicate={duplicate.has(item.task.id)}
                skipped={skipped.has(item.task.id)}
                onSkip={() =>
                  setSkipped((prev) => {
                    const next = new Set(prev)
                    if (next.has(item.task.id)) next.delete(item.task.id)
                    else next.add(item.task.id)
                    return next
                  })
                }
                update={(fields) =>
                  setItems((prev) =>
                    prev.map((candidate, i) =>
                      i === index ? { ...candidate, task: { ...candidate.task, ...fields } } : candidate,
                    ),
                  )
                }
              />
            ))}
            <footer className="import-actions">
              <button
                className="btn"
                onClick={() => {
                  setItems([])
                  setErrors([])
                }}
              >
                <ArrowLeft size={16} /> Back
              </button>
              <button
                className="btn primary"
                disabled={!selected.length || invalid}
                onClick={() =>
                  onSave(
                    selected.map((t) => ({
                      ...t,
                      title: t.title.trim(),
                      subtasks: t.subtasks.filter((s) => s.title.trim()),
                    })),
                  )
                }
              >
                Add {selected.length} task{selected.length !== 1 && 's'}
              </button>
            </footer>
          </>
        )}
      </div>
    </Modal>
  )
}
