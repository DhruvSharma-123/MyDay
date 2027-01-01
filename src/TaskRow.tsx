import { motion } from 'framer-motion'
import { Check, CalendarDays, MapPin, Paperclip, Repeat2, Flag, ListChecks, Trash2 } from 'lucide-react'
import { format, parseISO } from 'date-fns'
import { clockLabel, isOverdue, localDay } from './tasks'
import type { PageProps, Task } from './types'
type Props = Pick<PageProps, 'categories' | 'onToggle' | 'onDelete' | 'onEdit'> & {
  task: Task
  showDate?: boolean
}
export function TaskRow({ task: t, categories, onToggle, onEdit, onDelete, showDate }: Props) {
  const cat = categories.find((c) => c.id === t.categoryId)
  const overdue = isOverdue(t, new Date())
  const color = cat?.color || '#2879ff'
  return (
    <div className="task-track">
      <div className="swipe-track" aria-hidden>
        <Check />
        <Trash2 />
      </div>
      <motion.div
        className={'task-line' + (t.completedAt ? ' finished' : '')}
        drag={matchMedia('(pointer:coarse)').matches ? 'x' : false}
        dragConstraints={{ left: 0, right: 0 }}
        dragElastic={0.48}
        dragMomentum={false}
        onDragEnd={(_, info) => {
          if (info.offset.x > 95) onToggle(t)
          if (info.offset.x < -95) onDelete(t)
        }}
      >
        <button
          aria-label={(t.completedAt ? 'Reopen ' : 'Complete ') + t.title}
          className="task-tick"
          onClick={() => onToggle(t)}
        >
          <motion.span
            animate={{ scale: t.completedAt ? [0.75, 1.24, 1] : 1 }}
            style={{ borderColor: color, background: t.completedAt ? color : 'transparent' }}
          >
            {t.completedAt && <Check size={15} strokeWidth={3} />}
          </motion.span>
        </button>
        <button className="task-info" onClick={() => onEdit(t)}>
          <span className="task-main">
            <span>{t.title}</span>
            {t.priority !== 'medium' && (
              <Flag
                size={14}
                fill="currentColor"
                color={t.priority === 'high' ? '#f45156' : '#547ebe'}
                aria-label={t.priority + ' priority'}
              />
            )}
          </span>
          <span className="task-meta">
            {showDate && (
              <span className={overdue ? 'late' : ''}>
                <CalendarDays size={13} />
                {t.date ? (localDay() === t.date ? 'Today' : format(parseISO(t.date), 'MMM d')) : 'No date'}
              </span>
            )}
            {cat && (
              <span>
                <i style={{ background: color }} />
                {cat.name}
              </span>
            )}
            {t.repeat && <Repeat2 size={14} />}
            {!!t.subtasks.length && (
              <span>
                <ListChecks size={14} />
                {t.subtasks.filter((s) => s.done).length}/{t.subtasks.length}
              </span>
            )}
            {!!t.attachments.length && <Paperclip size={13} />}
            {t.location && (
              <span>
                <MapPin size={13} />
                {t.location}
              </span>
            )}
          </span>
        </button>
        <button onClick={() => onEdit(t)} className={'task-time' + (overdue ? ' late' : '')}>
          {t.date ? clockLabel(t.time) : 'Schedule'}
          {overdue && <small>Overdue</small>}
        </button>
      </motion.div>
    </div>
  )
}
