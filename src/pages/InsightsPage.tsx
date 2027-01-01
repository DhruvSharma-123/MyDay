import { useMemo, useState } from 'react'
import { format } from 'date-fns'
import { Activity, CalendarDays, CheckCheck, Flame, PieChart, Trophy } from 'lucide-react'
import { activity } from './data'
import type { PageProps } from '../types'

export function InsightsPage({ tasks, categories, now }: PageProps) {
  const [period, setPeriod] = useState(7)
  const [hovered, setHovered] = useState<number>()
  const data = useMemo(() => activity(tasks, now, period), [tasks, now, period])
  const max = Math.max(...data.chart.map((day) => day.count), 1)
  const selected = data.chart[hovered ?? period - 1]
  const stats = [
    { Icon: CheckCheck, title: 'Completed', count: data.total, hue: '#22b781' },
    { Icon: CalendarDays, title: 'Active days', count: data.activeDays, hue: 'var(--blue)' },
    { Icon: Flame, title: 'Current streak', count: data.current, hue: '#ff8b2a' },
    { Icon: Trophy, title: 'Best streak', count: data.best, hue: '#9974ea' },
  ]
  return (
    <div className="mdp">
      <header className="mdp-heading">
        <h1>Insights</h1>
        <div className="mdp-segments" role="group" aria-label="Reporting period">
          {[7, 28].map((n) => (
            <button
              key={n}
              aria-pressed={period === n}
              onClick={() => {
                setHovered(undefined)
                setPeriod(n)
              }}
            >
              {n} days
            </button>
          ))}
        </div>
      </header>
      <div className="mdp-stats">
        {stats.map(({ Icon, title, count, hue }) => (
          <section key={title} className="card mdp-stat">
            <span style={{ color: hue }}>
              <Icon size={21} />
            </span>
            <h2>{title}</h2>
            <strong>{count}</strong>
          </section>
        ))}
      </div>
      <div className="mdp-split">
        <section className="card mdp-chart">
          <h2>
            <Activity size={20} /> Tasks completed
          </h2>
          <p>
            {format(data.chart[0].date, 'MMM d')} – {format(now, 'MMM d, yyyy')}
          </p>
          <div
            className="mdp-bars"
            onPointerLeave={() => setHovered(undefined)}
            onBlur={() => setHovered(undefined)}
            role="group"
            aria-label="Completed tasks by day"
          >
            {data.chart.map(({ date, count }, index) => (
              <button
                key={+date}
                onFocus={() => setHovered(index)}
                onClick={() => setHovered(index)}
                onPointerEnter={() => setHovered(index)}
                aria-label={format(date, 'EEEE, MMMM d') + ', ' + count + ' completed'}
                aria-pressed={index === (hovered ?? period - 1)}
              >
                <span style={{ height: (count / max) * 100 + '%' }} />
                <small>{period === 7 ? format(date, 'EEE') : index % 4 === 2 ? format(date, 'd') : ''}</small>
              </button>
            ))}
          </div>
          <p className="mdp-chart-caption">
            {format(selected.date, 'EEE, MMM d')} · {selected.count} completed
          </p>
        </section>
        <section className="card mdp-categories">
          <h2>
            <PieChart size={20} /> By category
          </h2>
          {data.categories.length === 0 && (
            <div className="mdp-empty">
              <CheckCheck size={28} />
              <strong>No completions yet</strong>
              <p>Finish a task to see your progress here.</p>
            </div>
          )}
          {data.categories.map(([id, count]) => {
            const category = categories.find((c) => c.id === id)
            return (
              <div key={id} className="mdp-proportion">
                <div>
                  <span>{category?.name || 'Uncategorized'}</span>
                  <b>{count}</b>
                </div>
                <div>
                  <span
                    style={{
                      width: (100 * count) / data.total + '%',
                      backgroundColor: category?.color || 'var(--blue)',
                    }}
                  />
                </div>
              </div>
            )
          })}
        </section>
      </div>
      <p className="mdp-note">
        Streaks count consecutive days with at least one completed task across all time. Your current streak
        stays active through today.
      </p>
    </div>
  )
}
