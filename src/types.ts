export type Priority = 'high' | 'medium' | 'low'
export type Repeat = {
  unit: 'day' | 'week' | 'month' | 'year'
  interval: number
  weekdays?: number[]
  until?: string
}
export type Attachment = { id: string; name: string; size: number; type: string }
export type Task = {
  id: string
  title: string
  date: string // local YYYY-MM-DD, "" for unscheduled
  time: string // local HH:mm or ""
  endTime?: string
  priority: Priority
  categoryId: string
  location: string
  notes: string
  subtasks: { id: string; title: string; done: boolean }[]
  attachments: Attachment[]
  reminders: number[] // minutes before due
  alarm?: boolean // opt out of the siren on an individual timed task
  repeat?: Repeat
  seriesId?: string
  completedAt?: string // ISO timestamp
  deletedAt?: string
  snoozeUntil?: string
  createdAt: string
  updatedAt: string
}
export type Category = { id: string; name: string; icon: string; color: string }
export type AlarmTone = 'pulse' | 'bell' | 'siren' | 'system'
export type Preferences = {
  tone?: AlarmTone
  enabled: boolean
  overdue: boolean
  morning: string
  evening: string
  sound: 'chime' | 'bell' | 'none'
  siren?: boolean
  timezone: string
}
export type Profile = {
  name: string
  theme: 'light' | 'dark' | 'auto'
  categories: Category[]
  notifications: Preferences
  updatedAt: string
}
export type Data = { tasks: Task[]; profile: Profile }
export type Filter = 'all' | 'today' | 'pending' | 'overdue' | 'upcoming' | 'completed'
export type PageProps = {
  tasks: Task[]
  categories: Category[]
  now: Date
  onEdit: (task: Task) => void
  onToggle: (task: Task) => void
  onDelete: (task: Task) => void
  onReschedule: (task: Task, date: string, time?: string) => void
  onAdd: (date?: string, time?: string) => void
  onImport: () => void
  onCopy: () => void
  toast: (message: string) => void
}
