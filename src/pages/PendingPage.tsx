import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { addDays } from 'date-fns'
import {
  ArrowDownWideNarrow,
  CalendarClock,
  CheckCheck,
  ChevronDown,
  Copy,
  Flag,
  Plus,
  Search,
  Tag,
  X,
} from 'lucide-react'
import { TaskRow } from '../TaskRow'
import { filterTasks, localDay } from '../tasks'
import type { Filter, PageProps, Task } from '../types'
import { chronological } from './data'

type PendingProps = PageProps & { initialFilter: Filter; initialSearch?: string }
const filters: [Filter, string][] = [
  ['pending', 'Pending'],
  ['today', 'Today'],
  ['overdue', 'Overdue'],
  ['upcoming', 'Upcoming'],
  ['completed', 'Completed'],
  ['all', 'All tasks'],
]
const ranks = { high: 1, medium: 2, low: 3 }

function MoveTask({
  task,
  close,
  now,
  onReschedule,
}: Pick<PageProps, 'now' | 'onReschedule'> & { task: Task; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [date, setDate] = useState(task.date || localDay(now))
  const [time, setTime] = useState(task.time)
  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [])
  return (
    <dialog
      ref={dialog}
      className="mdp-dialog"
      onCancel={close}
      aria-labelledby="move-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          onReschedule(task, date, time)
          close()
        }}
      >
        <div className="mdp-row">
          <h2 id="move-title">Reschedule</h2>
          <button type="button" className="icon-btn" onClick={close} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <p>{task.title}</p>
        <div className="mdp-shortcuts">
          {[
            ['Today', 0],
            ['Tomorrow', 1],
            ['In a week', 7],
          ].map(([name, offset]) => {
            const day = localDay(addDays(now, Number(offset)))
            return (
              <button key={name} type="button" aria-pressed={day === date} onClick={() => setDate(day)}>
                {name}
              </button>
            )
          })}
        </div>
        <label>
          Date
          <input
            type="date"
            value={date}
            required
            min="0001-01-01"
            max="9999-12-31"
            onChange={(e) => setDate(e.target.value)}
          />
        </label>
        <label>
          Time
          <input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
        </label>
        <button className="btn primary" type="submit">
          Save changes
        </button>
      </form>
    </dialog>
  )
}

export function PendingPage(props: PendingProps) {
  const { tasks, categories, initialFilter, now, onCopy, onAdd, initialSearch = '' } = props
  const [filter, setFilter] = useState(initialFilter)
  const [priority, setPriority] = useState('')
  const [category, setCategory] = useState('')
  const [order, setOrder] = useState('deadline')
  const [search, setSearch] = useState(initialSearch)
  const [moveId, setMoveId] = useState<string>()
  const moving = tasks.find((t) => t.id === moveId)
  const query = useDeferredValue(search.trim().toLowerCase())
  const strip = useRef<HTMLDivElement>(null)
  useEffect(() => {
    setFilter(initialFilter)
    setSearch(initialSearch)
  }, [initialFilter, initialSearch])
  useEffect(() => {
    const row = strip.current
    const active = row?.querySelector<HTMLElement>('[aria-pressed=true]')
    if (active && row) row.scrollLeft = active.offsetLeft + (active.clientWidth - row.clientWidth) / 2
  }, [filter])
  const list = useMemo(() => {
    const names = new Map(categories.map((c) => [c.id, c.name]))
    return filterTasks(tasks, filter, now)
      .filter(
        (t) =>
          (!priority || t.priority === priority) &&
          (!category || t.categoryId === category) &&
          (!query ||
            [
              t.title,
              t.notes,
              t.location,
              names.get(t.categoryId),
              t.date,
              ...t.subtasks.map((s) => s.title),
            ].some((field) => field?.toLowerCase().includes(query))),
      )
      .sort((a, b) => {
        if (order === 'recent') return b.createdAt.localeCompare(a.createdAt)
        if (order === 'name') return a.title.localeCompare(b.title)
        if (order === 'priority') return ranks[a.priority] - ranks[b.priority] || chronological(a, b)
        if (filter === 'completed') return (b.completedAt || '').localeCompare(a.completedAt || '')
        return chronological(a, b) || ranks[a.priority] - ranks[b.priority]
      })
  }, [tasks, categories, filter, priority, category, query, order, now])
  const narrowed = !!(priority || category || search)
  return (
    <div className="mdp">
      <header className="mdp-heading">
        <h1>Tasks</h1>
        <button className="btn" onClick={onCopy} disabled={!tasks.some((t) => !t.completedAt)}>
          <Copy size={16} />
          Copy Pending Tasks
        </button>
      </header>
      <div className="mdp-filter-strip" ref={strip} role="group" aria-label="Task status">
        {filters.map(([id, name]) => (
          <button key={id} aria-pressed={id === filter} onClick={() => setFilter(id)}>
            {name}
          </button>
        ))}
      </div>
      <section className="card mdp-list">
        <div className="mdp-tools">
          <div className="mdp-search">
            <Search size={18} />
            <input
              type="text"
              aria-label="Search tasks"
              placeholder="Search tasks, notes, and locations"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {search && (
              <button onClick={() => setSearch('')} aria-label="Clear search">
                <X size={16} />
              </button>
            )}
          </div>
          <div className="mdp-selects">
            <label className="mdp-select">
              <Tag size={15} />
              <select
                aria-label="Filter by category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                <option value="">Category</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <ChevronDown size={13} />
            </label>
            <label className="mdp-select">
              <Flag size={15} />
              <select
                aria-label="Filter by priority"
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
              >
                <option value="">Priority</option>
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>
              <ChevronDown size={13} />
            </label>
            <label className="mdp-select">
              <ArrowDownWideNarrow size={15} />
              <select aria-label="Sort tasks" value={order} onChange={(e) => setOrder(e.target.value)}>
                <option value="deadline">{filter === 'completed' ? 'Finished' : 'Due date'}</option>
                <option value="priority">Priority</option>
                <option value="recent">Newest</option>
                <option value="name">A to Z</option>
              </select>
              <ChevronDown size={13} />
            </label>
          </div>
        </div>
        <div className="mdp-row mdp-count">
          <h2>
            {filters.find(([id]) => filter === id)?.[1]} <span aria-live="polite">{list.length}</span>
          </h2>
          {narrowed && (
            <button
              onClick={() => {
                setSearch('')
                setPriority('')
                setCategory('')
              }}
            >
              Clear filters
            </button>
          )}
        </div>
        {list.length === 0 ? (
          <div className="mdp-empty">
            {narrowed ? <Search size={28} /> : <CheckCheck size={30} />}
            <strong>
              {narrowed
                ? 'No matching tasks'
                : filter === 'completed'
                  ? 'No completed tasks yet'
                  : filter === 'overdue'
                    ? 'Nothing overdue'
                    : filter === 'pending'
                      ? 'All caught up'
                      : 'No tasks here yet'}
            </strong>
            {narrowed ? (
              <p>Try a different search or clear the filters.</p>
            ) : filter === 'completed' ? (
              <p>Tasks you finish will appear here.</p>
            ) : (
              <button className="btn" onClick={() => onAdd()}>
                <Plus size={16} />
                Add task
              </button>
            )}
          </div>
        ) : (
          list.map((task) => (
            <div key={task.id} className="mdp-list-item">
              <div>
                <TaskRow
                  task={task}
                  categories={categories}
                  onEdit={props.onEdit}
                  onToggle={props.onToggle}
                  onDelete={props.onDelete}
                  showDate
                />
              </div>
              {!task.completedAt && (
                <button
                  className="icon-btn mdp-move"
                  onClick={() => setMoveId(task.id)}
                  aria-label={'Reschedule ' + task.title}
                  title="Reschedule"
                >
                  <CalendarClock size={18} />
                </button>
              )}
            </div>
          ))
        )}
      </section>
      {moving && (
        <MoveTask
          task={moving}
          now={now}
          onReschedule={props.onReschedule}
          close={() => setMoveId(undefined)}
        />
      )}
    </div>
  )
}
