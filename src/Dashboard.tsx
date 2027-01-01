import { useState } from 'react'
import { motion } from 'framer-motion'
import {
  CalendarDays,
  ClipboardList,
  ChevronRight,
  ChevronLeft,
  CircleCheck,
  Clock3,
  TriangleAlert,
  ChartNoAxesColumn,
  Plus,
  ScanLine,
  Sparkles,
  ArrowRight,
  Copy,
  CheckCheck,
  CalendarClock,
  Sun,
  Sunset,
  Moon,
} from 'lucide-react'
import { addDays, format, isSameDay, startOfWeek } from 'date-fns'
import { TaskRow } from './TaskRow'
import { due, filterTasks, localDay, isOverdue } from './tasks'
import type { PageProps, Filter, Task } from './types'
const cards = [
  ['today', 'Today', CalendarDays, '#2479ff'],
  ['pending', 'Pending', Clock3, '#f3931a'],
  ['overdue', 'Overdue', TriangleAlert, '#fb4b55'],
  ['upcoming', 'Upcoming', CalendarClock, '#9053ef'],
  ['completed', 'Completed', CircleCheck, '#18b678'],
] as const
type Props = PageProps & {
  name: string
  openFilter: (filter: Filter) => void
  insights: () => void
  calendar: () => void
}
export function suggested(tasks: Task[], now: Date) {
  const weights = { high: 0, medium: 1, low: 2 }
  const rank = (t: Task) =>
    isOverdue(t, now)
      ? 0
      : due(t) < now.getTime() + 3600000
        ? 1
        : t.date === localDay(now)
          ? 2
          : t.date
            ? 3
            : 4
  return tasks
    .filter((t) => !t.completedAt)
    .sort(
      (a, b) =>
        rank(a) - rank(b) ||
        (rank(a) === 2 ? weights[a.priority] - weights[b.priority] : 0) ||
        due(a) - due(b) ||
        weights[a.priority] - weights[b.priority],
    )[0]
}
export function Dashboard(p: Props) {
  const { now, tasks } = p
  const [offset, setOffset] = useState(0)
  const day = addDays(now, offset)
  const week = startOfWeek(day, { weekStartsOn: 1 })
  const display = filterTasks(tasks, 'today', day).sort(
    (a, b) => Number(!!a.completedAt) - Number(!!b.completedAt) || due(a) - due(b),
  )
  const today = filterTasks(tasks, 'today', now)
  const completed = today.filter((t) => t.completedAt).length
  const percent = today.length ? Math.round((completed / today.length) * 100) : 0
  const next = suggested(tasks, now)
  const hour = now.getHours()
  const greeting = hour < 5 || hour >= 18 ? 'evening' : hour < 12 ? 'morning' : 'afternoon'
  const Sky = hour >= 20 || hour < 5 ? Moon : hour >= 17 ? Sunset : Sun
  return (
    <div className="home-grid">
      <section className="hero" style={{ backgroundImage: 'url(' + import.meta.env.BASE_URL + 'lake.webp)' }}>
        <div className="hero-copy">
          <div className="hero-date">
            <Sky size={19} strokeWidth={2.3} />
            {format(now, 'EEEE, MMMM d')}
          </div>
          <h1>
            Good {greeting}
            {p.name ? ', ' + p.name.split(' ')[0] : ''}
          </h1>
          <div className="flex flex-wrap gap-2.5">
            <button className="btn primary" onClick={() => p.onAdd()}>
              <Plus size={19} strokeWidth={2.5} />
              Add task
            </button>
            <button className="btn glass-btn" onClick={p.onImport}>
              <ScanLine size={18} />
              Import schedule
            </button>
          </div>
        </div>
      </section>
      <div className="count-grid">
        {cards.map(([filter, label, Icon, color]) => (
          <button className="count-card card" key={filter} onClick={() => p.openFilter(filter)}>
            <span className="tint" style={{ color }}>
              <Icon size={23} strokeWidth={2.15} />
            </span>
            <span className="count-copy">
              <strong>{filterTasks(tasks, filter, now).length}</strong>
              <span>{label}</span>
            </span>
            <ChevronRight className="count-chevron" size={16} />
          </button>
        ))}
      </div>
      <div className="home-detail">
        <section className="card timeline-card">
          <div className="section-head">
            <h2>{offset === 0 ? 'Today’s timeline' : format(day, 'EEE, MMM d')}</h2>
            <button className="text-btn" onClick={offset ? () => setOffset(0) : p.calendar}>
              {offset ? 'Today' : 'Calendar'}
              <ChevronRight size={15} />
            </button>
          </div>
          <div className="date-strip">
            <button aria-label="Previous week" onClick={() => setOffset(offset - 7)}>
              <ChevronLeft size={18} />
            </button>
            {Array.from({ length: 7 }, (_, i) => {
              const d = addDays(week, i)
              return (
                <button
                  key={localDay(d)}
                  aria-pressed={isSameDay(day, d)}
                  aria-label={format(d, 'EEEE, MMMM d')}
                  className={isSameDay(day, d) ? 'chosen' : isSameDay(now, d) ? 'today' : ''}
                  onClick={() => setOffset(offset + i - ((day.getDay() + 6) % 7))}
                >
                  <span>{format(d, 'EEE')}</span>
                  <strong>{format(d, 'd')}</strong>
                  {tasks.some((t) => t.date === localDay(d) && !t.completedAt) && <i />}
                </button>
              )
            })}
            <button aria-label="Next week" onClick={() => setOffset(offset + 7)}>
              <ChevronRight size={18} />
            </button>
          </div>
          <div className="timeline-list">
            {display.map((t) => (
              <TaskRow key={t.id} task={t} {...p} />
            ))}
            {!display.length && (
              <div className="open-day">
                <svg width="114" height="80" viewBox="0 0 132 90" aria-hidden>
                  <ellipse cx="65" cy="79" rx="48" ry="5" fill="#5388eb" opacity=".09" />
                  <path fill="#91b5f9" opacity=".14" d="M17 61C1 16 58 2 84 12s47 18 34 44S25 87 17 61" />
                  <g transform="rotate(-9 63 42)">
                    <rect x="38" y="15" width="53" height="62" rx="10" fill="#86afff" />
                    <rect
                      x="41"
                      y="13"
                      width="52"
                      height="60"
                      rx="9"
                      fill="#fff"
                      stroke="#b5d2ff"
                      strokeWidth="2"
                    />
                    <rect x="55" y="9" width="24" height="10" rx="4" fill="#619afc" />
                    <path
                      d="M61 32h20M61 44h20M61 56h10"
                      strokeWidth="4"
                      stroke="#c8ddff"
                      strokeLinecap="round"
                    />
                    <path
                      d="m48 31 3 3 5-6m-8 16 3 3 5-6m-8 16 3 3 5-6"
                      fill="none"
                      stroke="#367dfa"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                    />
                  </g>
                  <circle cx="90" cy="61" r="17" fill="#307dff" stroke="#fff" strokeWidth="3" />
                  <path
                    d="m83 61 5 5 9-10"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    stroke="#fff"
                    strokeWidth="3.2"
                    fill="none"
                  />
                  <path
                    d="m20 24 2 6 6 2-6 2-2 6-2-6-6-2 6-2zm87-11 2 5 5 2-5 2-2 5-2-5-5-2 5-2z"
                    fill="#fbb54c"
                  />
                  <circle cx="119" cy="46" r="3.5" fill="#93b9ff" />
                </svg>
                <h3>{offset ? 'Nothing scheduled' : 'Your day is clear'}</h3>
                <button className="text-btn" onClick={() => p.onAdd(localDay(day))}>
                  <Plus size={16} />
                  Add a task {offset ? '' : 'for today'}
                </button>
              </div>
            )}
            {!!display.length && (
              <button className="text-btn line-add" onClick={() => p.onAdd(localDay(day))}>
                <Plus size={17} />
                Add task
              </button>
            )}
          </div>
        </section>
        <aside className="home-side">
          <button className="card progress-card" onClick={p.insights}>
            <span className="section-head">
              <strong className="card-title">Daily progress</strong>
              <ChartNoAxesColumn size={21} color="var(--blue)" />
            </span>
            <span className="ring-line">
              <span className="progress-ring">
                <svg viewBox="0 0 104 104">
                  <circle cx="52" cy="52" r="45" stroke="var(--tint)" />
                  <motion.circle
                    cx="52"
                    cy="52"
                    r="45"
                    stroke="var(--blue)"
                    strokeLinecap="round"
                    initial={{ pathLength: 0 }}
                    animate={{ pathLength: percent / 100, opacity: percent ? 1 : 0 }}
                    transition={{ duration: 0.5 }}
                  />
                </svg>
                <b>{percent}%</b>
              </span>
              <span className="ring-desc">
                <strong>
                  {completed} of {today.length} tasks
                </strong>
                <span>Completed today</span>
                <span className="text-btn">
                  View insights
                  <ChevronRight size={14} />
                </span>
              </span>
            </span>
          </button>
          <section className="card next-card">
            <div className="section-head">
              <h2>
                <Sparkles size={20} color="#8c5af6" />
                Up next
              </h2>
              {next && (
                <button title="Copy Pending Tasks" aria-label="Copy Pending Tasks" onClick={p.onCopy}>
                  <Copy size={17} />
                </button>
              )}
            </div>
            {next ? (
              <TaskRow task={next} {...p} showDate />
            ) : (
              <button className="suggest-btn" onClick={tasks.length ? p.calendar : p.onImport}>
                <span className="tint">{tasks.length ? <CheckCheck /> : <ClipboardList />}</span>
                <span>
                  <strong>{tasks.length ? 'All caught up' : 'Plan your day'}</strong>
                  <small>{tasks.length ? 'View your calendar' : 'Import a schedule to get started'}</small>
                </span>
                <ArrowRight size={17} />
              </button>
            )}
          </section>
        </aside>
      </div>
    </div>
  )
}
