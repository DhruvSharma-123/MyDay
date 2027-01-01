import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  Component,
  type ReactNode,
} from 'react'
import { createRoot } from 'react-dom/client'
import { motion, MotionConfig } from 'framer-motion'
import {
  Bell,
  CalendarDays,
  House,
  ListChecks,
  Plus,
  Search,
  UserRound,
  X,
  ArrowUpRight,
  WifiOff,
} from 'lucide-react'
import logo from '@lobehub/icons-static-svg/icons/openai.svg'
import { registerSW } from 'virtual:pwa-register'
import './style.css'
import './forms.css'
import { android, usePhoneSchedule, useStatus } from './android'
import { Dashboard } from './Dashboard'
import { Focus } from './Focus'
import { AlarmDialog } from './Alarm'
import { sirenEnabled } from './siren'
import { Editor } from './Editor'
import { Notifications, ProfilePage } from './Profile'
import { CalendarPage, InsightsPage, PendingPage } from './pages'
import { copyPending } from './pages/export'
import { readData, persist } from './storage'
import { expandRepeats, isSeriesTail } from '../supabase/functions/_shared/recurrence'
import { localDay, emptyData, mergeData, newTask, toggleTask, stamp } from './tasks'
import { startReminders, sync, watchUser } from './cloud'
import type { Data, Task, Category, PageProps, Profile, Filter } from './types'

const ImportSchedule = lazy(() => import('./import/ImportSchedule'))
const base = import.meta.env.BASE_URL
const nav = [
  ['home', House, 'Home'],
  ['calendar', CalendarDays, 'Calendar'],
  ['add', Plus, 'Add task'],
  ['pending', ListChecks, 'Pending'],
  ['profile', UserRound, 'Profile'],
] as const
type Page = Exclude<(typeof nav)[number][0], 'add'> | 'insights'
type Identity = { id: string; email?: string }
type Alert = { title: string; body: string; taskId?: string }
type Popup = Task | 'import' | 'notifications' | null

class Boundary extends Component<{ children: ReactNode }> {
  state = { crash: false }
  static getDerivedStateFromError() {
    return { crash: true }
  }
  render() {
    return this.state.crash ? <Failure /> : this.props.children
  }
}
function Failure() {
  return (
    <div className="launch">
      <h2>Couldn’t load MyDay</h2>
      <p className="hint">Check browser storage and your connection.</p>
      <button className="btn primary" onClick={() => location.reload()}>
        Try again
      </button>
    </div>
  )
}
function Loading() {
  return (
    <div className="launch" role="status">
      <img width="72" src={base + 'mark.svg'} alt="" />
      Loading MyDay…
    </div>
  )
}
function Root() {
  const [user, setUser] = useState<Identity>()
  useEffect(() => watchUser((u) => setUser(u ? { id: u.id, email: u.email } : { id: 'guest' })), [])
  return user ? <Session key={user.id} user={user} /> : <Loading />
}
function Session({ user }: { user: Identity }) {
  const [data, setData] = useState<Data>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    readData(user.id).then(
      (d) => setData(d || emptyData()),
      () => setFailed(true),
    )
  }, [user.id])
  if (failed) return <Failure />
  return data ? <Workspace user={user} initial={data} /> : <Loading />
}
function Workspace({ user: { id: user, email }, initial }: { user: Identity; initial: Data }) {
  const [data, setData] = useState(initial)
  const [status, setStatus] = useState('Waiting for sync')
  const [page, setPage] = useState<Page>('home')
  const device = useStatus()
  const [popup, setPopup] = useState<Popup>(() =>
    android && (!device.notifications || !device.exact) && !localStorage.getItem('myday-android-setup')
      ? 'notifications'
      : null,
  )
  const [filter, setFilter] = useState<Filter>('pending')
  const [cycle, reset] = useState(0)
  const [now, setNow] = useState(() => new Date())
  const phoneError = usePhoneSchedule(user, data, localDay(now))
  const [online, setOnline] = useState(navigator.onLine)
  const [alertQueue, setAlerts] = useState<Alert[]>([])
  const [ringing, setRinging] = useState<Alert[]>([])
  const ring = useCallback((a: Alert) => setRinging((q) => [...q, a]), [])
  const [notice, notify] = useState<{ message: string; undo?: () => void }>()
  const [storageError, setStorageError] = useState(false)
  const current = useRef(initial)
  const channel = useRef<BroadcastChannel | null>(null)
  const toast = useCallback((message: string, undo?: () => void) => notify({ message, undo }), [])
  useEffect(() => {
    if (notice) {
      const id = setTimeout(() => notify(undefined), notice.undo ? 6000 : 3300)
      return () => clearTimeout(id)
    }
  }, [notice])
  const { profile } = data
  const tasks = useMemo(() => {
    const stopped = new Set(data.tasks.filter((t) => t.deletedAt && t.seriesId).map((t) => t.seriesId))
    return data.tasks
      .filter((t) => !t.deletedAt)
      .map((t) =>
        t.repeat && stopped.has(t.seriesId || t.id) && !isSeriesTail(data.tasks, t)
          ? { ...t, repeat: undefined }
          : t,
      )
  }, [data.tasks])
  function accept(d: Data) {
    const merged = mergeData(current.current, d)
    if (
      merged.profile === current.current.profile &&
      merged.tasks.length === current.current.tasks.length &&
      merged.tasks.every((t, i) => t === current.current.tasks[i])
    )
      return
    current.current = merged
    setData(merged)
  }
  function commit(d: Data, broadcast = true) {
    current.current = d
    setData(d)
    persist(user, d)
      .then((saved) => {
        setStorageError(false)
        accept(saved)
        if (broadcast) channel.current?.postMessage('refresh')
      })
      .catch(() => setStorageError(true))
  }
  useEffect(() => {
    if (!('BroadcastChannel' in window)) return
    const c = (channel.current = new BroadcastChannel('myday:' + user))
    c.onmessage = () => {
      void readData(user).then((d) => {
        if (d) accept(d)
      })
    }
    return () => c.close()
  }, [user])
  useEffect(() => {
    const update = () => {
      setNow(new Date())
      setOnline(navigator.onLine)
    }
    const tick = window.setInterval(update, 20000)
    const events = ['online', 'offline', 'focus']
    events.forEach((k) => window.addEventListener(k, update))
    return () => {
      clearInterval(tick)
      events.forEach((k) => window.removeEventListener(k, update))
    }
  }, [])
  const syncing = useRef(false)
  useEffect(() => {
    if (user === 'guest' || !online) return
    let stopped = false
    let retry: number | undefined
    // Keep a cloud attachment available during the whole local Undo period.
    // All tabs see the deletion marker through IndexedDB.
    const refresh = async () => {
      if (stopped) return
      window.clearTimeout(retry)
      const holdUntil = current.current.tasks.reduce(
        (end, t) =>
          t.deletedAt && Date.parse(t.deletedAt) <= Date.now()
            ? Math.max(end, Date.parse(t.deletedAt) + 7000)
            : end,
        0,
      )
      const wait = Math.min(7000, holdUntil - Date.now())
      if (syncing.current || wait > 0) {
        retry = window.setTimeout(refresh, Math.max(400, wait))
        return
      }
      syncing.current = true
      setStatus('Syncing…')
      try {
        const remote = await sync(user, current.current)
        if (!stopped) {
          const stored = await persist(user, remote)
          accept(stored)
          setStatus('Synced with Supabase')
        }
      } catch {
        setStatus('Sync failed. Saved on this device. Retrying automatically.')
      } finally {
        syncing.current = false
      }
    }
    const timer = setTimeout(refresh, 900)
    const poll = setInterval(refresh, 60000)
    window.addEventListener('focus', refresh)
    return () => {
      stopped = true
      clearTimeout(timer)
      window.clearTimeout(retry)
      clearInterval(poll)
      window.removeEventListener('focus', refresh)
    }
  }, [data, user, online])
  const minute = now.toISOString().slice(0, 16)
  useEffect(() => {
    const wall = new Date()
    const expanded = expandRepeats(data.tasks, localDay(wall), wall.toISOString())
    if (expanded !== data.tasks) commit({ ...data, tasks: expanded })
  }, [data, minute])
  useEffect(
    () =>
      startReminders(user, data, (a) => {
        if (a.siren) ring(a)
        else setAlerts((q) => [...q, a])
      }),
    [user, data, ring],
  )
  useEffect(() => {
    if (!android) return
    const tapped = (event: Event) => {
      const t = tasks.find((t) => t.id === (event as CustomEvent<string>).detail)
      if (t) setPopup(t)
    }
    window.addEventListener('myday-task', tapped)
    return () => window.removeEventListener('myday-task', tapped)
  }, [tasks])
  useEffect(() => {
    const url = new URL(location.href)
    const t = tasks.find((t) => t.id === url.searchParams.get('task'))
    if (t) {
      if (t.completedAt) setPopup(t)
      else setAlerts((q) => [...q, { title: t.title, body: 'Task reminder', taskId: t.id }])
      url.searchParams.delete('task')
      history.replaceState(null, '', url)
    }
  }, [tasks])
  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)')
    const apply = () => {
      const dark = profile.theme === 'auto' ? media.matches : profile.theme === 'dark'
      document.documentElement.classList.toggle('dark', dark)
      document
        .querySelector('meta[name="theme-color"]')
        ?.setAttribute('content', dark ? '#10131c' : '#f4f7fd')
    }
    apply()
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [profile.theme])
  function update(patch: Partial<Profile>) {
    commit({ ...current.current, profile: { ...current.current.profile, ...patch, updatedAt: stamp() } })
  }
  function upsert(items: Task[]) {
    const updatedAt = stamp()
    const map = new Map(current.current.tasks.map((t) => [t.id, t]))
    for (const task of items) map.set(task.id, { ...task, updatedAt })
    commit({ ...current.current, tasks: [...map.values()] })
  }
  function close() {
    if (android && popup === 'notifications') localStorage.setItem('myday-android-setup', '1')
    setPopup(null)
  }
  function navigate(next: Page, f: Filter = 'pending') {
    setPage(next)
    setFilter(f)
    reset((i) => i + 1)
    window.scrollTo(0, 0)
  }
  function search() {
    navigate('pending', 'all')
    requestAnimationFrame(() =>
      document.querySelector<HTMLInputElement>('[aria-label="Search tasks"]')?.focus(),
    )
  }
  const onCategory = (c: Category) => update({ categories: [...profile.categories, c] })
  const onNotify = () => setPopup('notifications')
  const insights = () => navigate('insights')
  const p: PageProps = {
    tasks,
    now,
    categories: profile.categories,
    toast,
    onAdd: (date, time) => setPopup(newTask(date, time)),
    onImport: () => setPopup('import'),
    onEdit: (t) => setPopup(t),
    onCopy: () =>
      void copyPending(tasks).then(
        () => toast('Pending tasks copied'),
        (e) => toast(e.message),
      ),
    onToggle: (t) => {
      const changed = toggleTask(current.current.tasks, t)
      const added = changed.length > current.current.tasks.length
      commit({ ...current.current, tasks: changed })
      toast(
        t.completedAt ? 'Task reopened' : added ? 'Completed · Next occurrence scheduled' : 'Task completed',
      )
    },
    onDelete: (t) => {
      if (!confirm('Delete “' + t.title + '”?')) return
      upsert([
        { ...t, deletedAt: stamp(), title: '', location: '', notes: '', subtasks: [], attachments: [] },
      ])
      close()
      toast('Task deleted', () => upsert([t]))
    },
    onReschedule: (t, date, time = t.time) => {
      const diff = (a: string) => Number(a.slice(0, 2)) * 60 + Number(a.slice(-2))
      const end = t.endTime && t.time && time ? diff(time) + diff(t.endTime) - diff(t.time) : 0
      const endTime =
        end > 0 && end < 1440
          ? String(Math.floor(end / 60)).padStart(2, '0') + ':' + String(end % 60).padStart(2, '0')
          : undefined
      upsert([{ ...t, date, time, endTime, snoozeUntil: undefined }])
      toast('Task rescheduled', () => upsert([t]))
    },
  }
  const reminder = alertQueue[0]
  const alarmsOn = sirenEnabled(profile.notifications)
  const ringingTasks = tasks.filter(
    (t) => !t.completedAt && t.alarm !== false && ringing.some((a) => a.taskId === t.id),
  )
  const alarmTitles = ringing
    .filter((a) => !a.taskId || ringingTasks.some((t) => t.id === a.taskId))
    .map((a) => a.title)
  const stopAlarm = () => setRinging([])
  const source = reminder && tasks.find((t) => t.id === reminder.taskId && !t.completedAt)
  const dismiss = () => setAlerts((q) => q.slice(1))
  return (
    <>
      <div className="shell">
        <header className="site-header">
          <button className="wordmark" aria-label="MyDay home" onClick={() => navigate('home')}>
            <img src={base + 'mark.svg'} alt="" />
            MyDay
          </button>
          <div className="head-actions">
            {!online && <WifiOff size={17} aria-label="Offline" />}
            <Focus user={user} toast={toast} onAlarm={alarmsOn ? ring : undefined} />
            <button className="head-btn" aria-label="Search" onClick={search}>
              <Search />
            </button>
            <button className="head-btn" aria-label="Notifications" onClick={onNotify}>
              <Bell />
            </button>
            <button className="head-btn avatar" aria-label="My profile" onClick={() => navigate('profile')}>
              {profile.name ? profile.name.slice(0, 1).toUpperCase() : <UserRound />}
            </button>
          </div>
        </header>
        {android && (phoneError || device.error || !device.exact || !device.notifications) && (
          <button className="btn mb-3" onClick={onNotify}>
            <Bell size={16} />
            {phoneError || device.error || 'Finish Android alarm setup'}
          </button>
        )}
        {storageError && (
          <div className="error" role="alert">
            Device storage failed. Keep this tab open and back up your tasks from Profile.{' '}
            <button className="text-btn" onClick={() => commit(current.current)}>
              Retry
            </button>
          </div>
        )}
        <motion.main
          key={cycle}
          initial={{ opacity: 0, y: 5 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.19 }}
        >
          {page === 'home' && (
            <Dashboard
              {...p}
              name={profile.name}
              openFilter={(f) => navigate('pending', f)}
              insights={insights}
              calendar={() => navigate('calendar')}
            />
          )}
          {page === 'calendar' && <CalendarPage {...p} />}
          {page === 'pending' && <PendingPage {...p} initialFilter={filter} />}
          {page === 'insights' && <InsightsPage {...p} />}
          {page === 'profile' && (
            <ProfilePage
              {...p}
              user={user}
              email={email}
              data={{ profile, tasks }}
              status={online ? status : 'Offline · Sync resumes on reconnect'}
              update={update}
              onRestore={commit}
              onCategory={onCategory}
              onNotify={onNotify}
              onInsights={insights}
            />
          )}
        </motion.main>
      </div>
      <nav className="dock" aria-label="Main navigation">
        {nav.map(([k, Icon, label]) => (
          <button
            className={k === 'add' ? 'fab' : ''}
            key={k}
            onClick={() => (k === 'add' ? p.onAdd() : navigate(k))}
            aria-label={label}
            aria-current={page === k ? 'page' : undefined}
          >
            <Icon size={k === 'add' ? 30 : 23} strokeWidth={k === 'add' ? 2.4 : 2} />
            {k !== 'add' && <span>{label}</span>}
          </button>
        ))}
      </nav>
      <a
        aria-label="Open ChatGPT in a new tab"
        className="chat-link"
        href="https://chatgpt.com/"
        target="_blank"
        rel="noopener noreferrer"
      >
        <img src={logo} width="25" alt="" />
        <span>ChatGPT</span>
        <ArrowUpRight size={15} />
      </a>
      {popup === 'notifications' && (
        <Notifications
          user={user}
          prefs={profile.notifications}
          update={(notifications) => update({ notifications })}
          onClose={close}
        />
      )}
      {popup === 'import' && (
        <Suspense
          fallback={
            <div role="status" className="toast">
              Loading importer…
            </div>
          }
        >
          <ImportSchedule
            tasks={tasks}
            categories={profile.categories}
            onSave={(items) => {
              upsert(items)
              close()
              toast('Added ' + items.length + (items.length === 1 ? ' task' : ' tasks'))
              navigate('pending')
            }}
            onClose={close}
          />
        </Suspense>
      )}
      {popup && typeof popup === 'object' && (
        <Editor
          user={user}
          siren={alarmsOn}
          enabled={
            android
              ? device.notifications && profile.notifications.enabled
              : profile.notifications.enabled &&
                !!localStorage.getItem('myday-notify-' + user) &&
                'Notification' in window &&
                Notification.permission === 'granted'
          }
          categories={profile.categories}
          tasks={tasks}
          task={popup}
          isNew={!tasks.some((t) => t.id === popup.id)}
          onClose={close}
          onSave={(t) => {
            upsert([t])
            close()
            toast('Task saved')
          }}
          onDelete={p.onDelete}
          onCategory={onCategory}
        />
      )}
      {alarmsOn && alarmTitles.length > 0 && (
        <AlarmDialog
          tone={profile.notifications.tone}
          titles={alarmTitles}
          onStop={stopAlarm}
          onSnooze={
            ringingTasks.length
              ? (minutes) => {
                  const snoozeUntil = new Date(Date.now() + minutes * 60000).toISOString()
                  upsert(ringingTasks.map((t) => ({ ...t, snoozeUntil })))
                  stopAlarm()
                  toast('Snoozed for ' + minutes + ' min')
                }
              : undefined
          }
          onComplete={
            ringingTasks.length === 1
              ? () => {
                  p.onToggle(ringingTasks[0])
                  stopAlarm()
                }
              : undefined
          }
        />
      )}
      {!popup && reminder ? (
        <div className="alert-panel card" role="alert">
          <div className="section-head">
            <strong>{reminder.title}</strong>
            <button aria-label="Dismiss" onClick={dismiss}>
              <X size={18} />
            </button>
          </div>
          <p>{reminder.body}</p>
          {source && (
            <div className="flex gap-2 flex-wrap mt-3">
              {[5, 10, 30].map((m) => (
                <button
                  className="chip"
                  key={m}
                  onClick={() => {
                    upsert([{ ...source, snoozeUntil: new Date(Date.now() + m * 60000).toISOString() }])
                    dismiss()
                    toast('Snoozed for ' + m + ' min')
                  }}
                >
                  Snooze {m}m
                </button>
              ))}
              <button
                className="text-btn"
                onClick={() => {
                  p.onToggle(source)
                  dismiss()
                }}
              >
                Complete
              </button>
            </div>
          )}
        </div>
      ) : (
        notice && (
          <div className="toast" role="status">
            {notice.message}
            {notice.undo && (
              <button
                onClick={() => {
                  notice.undo?.()
                  notify(undefined)
                }}
              >
                Undo
              </button>
            )}
          </div>
        )
      )}
    </>
  )
}
if (!android) registerSW({ onRegisterError: () => console.warn('Offline cache unavailable') })
createRoot(document.getElementById('root')!).render(
  <Boundary>
    <MotionConfig reducedMotion="user">
      <Root />
    </MotionConfig>
  </Boundary>,
)
