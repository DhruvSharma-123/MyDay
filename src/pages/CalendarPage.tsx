import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent } from 'react'
import { addDays, addMonths, format, isSameMonth, isSameYear } from 'date-fns'
import { CalendarDays, ChevronLeft, ChevronRight, Download, Import, Plus, Repeat } from 'lucide-react'
import { TaskRow } from '../TaskRow'
import { localDay } from '../tasks'
import type { PageProps, Task } from '../types'
import { chronological, occurrences, visibleDays, type Occurrence, type View } from './data'
import { exportICS } from './export'

const dragType = 'application/x-myday-task'
const views: View[] = ['Month', 'Week', 'Day']
const hours = Array.from({ length: 24 }, (_, hour) => String(hour).padStart(2, '0'))
const hourText = (hour: number) => (hour % 12 || 12) + (hour < 12 ? ' AM' : ' PM')
const timeText = (time: string) => (time ? format(new Date('2000-01-01T' + time), 'h:mm a') : 'All day')

function periodTitle(days: Date[], selected: Date, view: View) {
  if (view === 'Month') return format(selected, 'MMMM yyyy')
  if (view === 'Day') return format(selected, 'MMM d, yyyy')
  const start = days[0]
  const end = days[6]
  if (isSameMonth(start, end)) return format(start, 'MMM d') + ' – ' + format(end, 'd, yyyy')
  return format(start, isSameYear(start, end) ? 'MMM d' : 'MMM d, yy') + ' – ' + format(end, 'MMM d, yyyy')
}

export function CalendarPage(props: PageProps) {
  const { tasks, categories, now, onEdit, onToggle, onDelete, onAdd, onImport, onReschedule, toast } = props
  const [selected, setSelected] = useState(now)
  const [view, setView] = useState<View>('Month')
  const [target, setTarget] = useState('')
  const scroller = useRef<HTMLDivElement>(null)
  const today = localDay(now)
  const key = localDay(selected)
  const days = useMemo(() => visibleDays(selected, view), [selected, view])
  const events = useMemo(() => occurrences(tasks, days), [tasks, days])
  const selectedEvents = events.get(key) || []
  const colors = useMemo(() => new Map(categories.map((c) => [c.id, c.color])), [categories])
  const colorOf = (task: Task) => colors.get(task.categoryId) || 'var(--blue)'
  const upcoming = tasks
    .filter(
      (t) =>
        t.date &&
        !t.completedAt &&
        !t.deletedAt &&
        (t.date > today || (t.date === today && t.time > format(now, 'HH:mm'))) &&
        t.date !== key,
    )
    .sort(chronological)
    .slice(0, 4)
  const firstDay = localDay(days[0])
  const firstHour = Math.min(
    8,
    ...days.flatMap((date) => {
      const timed = events.get(localDay(date))?.find((event) => event.task.time)
      return timed ? [Number(timed.task.time.slice(0, 2))] : []
    }),
  )
  useLayoutEffect(() => {
    const container = scroller.current
    if (!container || view === 'Month') return
    const hour = container.querySelector<HTMLElement>('[data-hour="' + Math.max(0, firstHour - 1) + '"]')
    const header = container.querySelector<HTMLElement>('.mdp-time-head')
    if (hour && header) container.scrollTop = hour.offsetTop - header.offsetHeight
  }, [view, firstDay, firstHour])
  function step(direction: number) {
    setSelected(
      view === 'Month'
        ? addMonths(selected, direction)
        : addDays(selected, direction * (view === 'Week' ? 7 : 1)),
    )
  }
  function dragStart(event: DragEvent, task: Task) {
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData(dragType, task.id)
  }
  function dropHandlers(day: Date, hour?: string) {
    const date = localDay(day)
    const id = date + (hour || '')
    return {
      'data-drop': target === id || undefined,
      onDragOver(event: DragEvent) {
        if (!event.dataTransfer.types.includes(dragType)) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'move'
        if (target !== id) setTarget(id)
      },
      onDragLeave(event: DragEvent) {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setTarget('')
      },
      onDrop(event: DragEvent) {
        if (!event.dataTransfer.types.includes(dragType)) return
        event.preventDefault()
        setTarget('')
        const id = event.dataTransfer.getData(dragType)
        const task = tasks.find((t) => t.id === id && !t.completedAt)
        if (!task) return
        const time =
          hour === undefined ? task.time : hour === '' ? '' : hour + ':' + (task.time.slice(3, 5) || '00')
        if (task.date !== date || task.time !== time) onReschedule(task, date, time)
        setSelected(day)
      },
    }
  }
  function editEvent(event: Occurrence) {
    if (event.projected) toast('Editing the repeating task due ' + event.task.date)
    onEdit(event.task)
  }
  function chip(event: Occurrence) {
    const { task, projected } = event
    const label = (projected ? 'Repeats · ' : '') + timeText(task.time) + ' · ' + task.title
    const draggable = !projected && !task.completedAt
    return (
      <button
        key={task.id}
        className="mdp-event"
        data-done={!!task.completedAt}
        data-repeat={projected}
        style={{ '--event': colorOf(task) } as CSSProperties}
        title={label}
        aria-label={label}
        draggable={draggable}
        onClick={() => editEvent(event)}
        onDragStart={(e) => dragStart(e, task)}
        onDragEnd={() => setTarget('')}
      >
        {projected && <Repeat size={12} />}
        {view !== 'Month' && task.time && (
          <time>
            {timeText(task.time)}
            {task.endTime && ' – ' + timeText(task.endTime)}
          </time>
        )}
        <span>{task.title}</span>
      </button>
    )
  }
  function dayButton(day: Date, weekday = false) {
    const date = localDay(day)
    const count = events.get(date)?.length || 0
    return (
      <button
        className="mdp-day-button"
        aria-pressed={date === key}
        aria-current={date === today ? 'date' : undefined}
        aria-label={format(day, 'EEEE, MMMM d, yyyy') + ', ' + count + (count === 1 ? ' task' : ' tasks')}
        onClick={() => setSelected(day)}
      >
        {weekday && <small>{format(day, 'EEE')}</small>}
        <span>{day.getDate()}</span>
      </button>
    )
  }
  function row(task: Task, showDate = false) {
    return (
      <div
        key={task.id}
        draggable={!task.completedAt}
        onDragStart={(e) => dragStart(e, task)}
        onDragEnd={() => setTarget('')}
      >
        <TaskRow
          task={task}
          categories={categories}
          onEdit={onEdit}
          onToggle={onToggle}
          onDelete={onDelete}
          showDate={showDate}
        />
      </div>
    )
  }
  return (
    <div className="mdp">
      <header className="mdp-heading">
        <h1>Calendar</h1>
        <div className="mdp-actions">
          <button className="btn" onClick={onImport} aria-label="Import schedule">
            <Import size={17} />
            Import
          </button>
          <button
            className="btn"
            disabled={!tasks.some((t) => t.date)}
            onClick={() => exportICS(tasks)}
            aria-label="Export calendar"
            title="Export calendar (.ics)"
          >
            <Download size={17} />
            <span>Export</span>
          </button>
        </div>
      </header>
      <div className="mdp-calendar">
        <section className="card mdp-grid">
          <div className="mdp-calendar-top">
            <div className="mdp-controls">
              <h2>{periodTitle(days, selected, view)}</h2>
              <div className="mdp-step">
                <button aria-label={'Previous ' + view.toLowerCase()} onClick={() => step(-1)}>
                  <ChevronLeft size={19} />
                </button>
                <button onClick={() => setSelected(now)}>Today</button>
                <button aria-label={'Next ' + view.toLowerCase()} onClick={() => step(1)}>
                  <ChevronRight size={19} />
                </button>
              </div>
            </div>
            <div className="mdp-segments" role="group" aria-label="Calendar view">
              {views.map((item) => (
                <button key={item} aria-pressed={view === item} onClick={() => setView(item)}>
                  {item}
                </button>
              ))}
            </div>
          </div>
          {view === 'Month' ? (
            <div className="mdp-month">
              {days.slice(0, 7).map((day) => (
                <div className="mdp-weekday" key={+day}>
                  {format(day, 'EEE')}
                </div>
              ))}
              {days.map((day) => {
                const date = localDay(day)
                const list = events.get(date) || []
                return (
                  <div
                    key={date}
                    className="mdp-cell"
                    data-out={!isSameMonth(day, selected)}
                    data-selected={date === key}
                    {...dropHandlers(day)}
                  >
                    {dayButton(day)}
                    <div className="mdp-chips">
                      {list.slice(0, 2).map(chip)}
                      {list.length > 2 && (
                        <button onClick={() => setSelected(day)}>+{list.length - 2} more</button>
                      )}
                    </div>
                    <div className="mdp-dots" aria-hidden="true">
                      {list.slice(0, 3).map(({ task }) => (
                        <span
                          key={task.id}
                          style={{ background: colorOf(task), opacity: task.completedAt ? 0.45 : 1 }}
                        />
                      ))}
                    </div>
                  </div>
                )
              })}
            </div>
          ) : (
            <div className="mdp-time-scroll" ref={scroller}>
              <div className={'mdp-time-grid ' + (view === 'Week' ? 'mdp-week' : '')}>
                <header className="mdp-time-head">
                  <div />
                  {days.map((day) => (
                    <div key={+day}>{dayButton(day, true)}</div>
                  ))}
                </header>
                {['', ...hours].map((hour) => (
                  <div key={hour} data-hour={hour === '' ? -1 : Number(hour)} className="mdp-hour">
                    <time>{hour ? hourText(Number(hour)) : 'All day'}</time>
                    {days.map((day) => {
                      const date = localDay(day)
                      const current = date === today && hour === format(now, 'HH')
                      const list = events.get(date)?.filter((e) => e.task.time.slice(0, 2) === hour) || []
                      const time = hour && hour + ':00'
                      const label = 'Add task on ' + format(day, 'EEEE, MMMM d') + ', ' + timeText(time)
                      return (
                        <div
                          key={date}
                          className="mdp-slot"
                          {...dropHandlers(day, hour)}
                          data-selected={key === date}
                        >
                          <button
                            tabIndex={days.length > 1 && key !== date ? -1 : 0}
                            aria-label={label}
                            title={label}
                            onClick={() => {
                              setSelected(day)
                              onAdd(date, time)
                            }}
                          />
                          {list.map(chip)}
                          {current && (
                            <div className="mdp-now" style={{ top: (now.getMinutes() / 60) * 100 + '%' }} />
                          )}
                        </div>
                      )
                    })}
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
        <aside className="mdp-aside">
          <section className="card">
            <div className="mdp-row">
              <h2>
                {key === today ? 'Today' : format(selected, 'EEEE')}
                <span>{format(selected, 'MMMM d, yyyy')}</span>
              </h2>
              <button className="icon-btn" aria-label="Add task on selected day" onClick={() => onAdd(key)}>
                <Plus size={20} />
              </button>
            </div>
            {!selectedEvents.length && (
              <div className="mdp-empty">
                <CalendarDays size={28} />
                <strong>Nothing scheduled</strong>
                <button onClick={() => onAdd(key)}>Add a task</button>
              </div>
            )}
            {selectedEvents.map((event) =>
              !event.projected ? (
                row(event.task)
              ) : (
                <button key={event.task.id} className="mdp-projection" onClick={() => editEvent(event)}>
                  <Repeat color={colorOf(event.task)} size={18} />
                  <span>
                    {event.task.title}
                    <small>{timeText(event.task.time)} · Repeats · Edit series</small>
                  </span>
                </button>
              ),
            )}
          </section>
          {!!upcoming.length && (
            <section className="card">
              <h2>Coming up</h2>
              {upcoming.map((task) => row(task, true))}
            </section>
          )}
        </aside>
      </div>
    </div>
  )
}
