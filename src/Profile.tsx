import { useState } from 'react'
import {
  Bell,
  ClipboardCopy,
  Download,
  Folder,
  LogOut,
  Monitor,
  Sun,
  Moon,
  Plus,
  BarChart3,
  UserRound,
  ChevronRight,
  Smartphone,
  Cloud,
  FileText,
  CalendarDays,
} from 'lucide-react'
import { Modal } from './Modal'
import { TestSiren } from './Alarm'
import { sirenEnabled, unlockAudio } from './siren'
import * as cloud from './cloud'
import type { Category, Data, Preferences, Profile } from './types'
import { CategoryForm, CategoryIcon } from './Editor'
import { exportICS, exportPDF, exportCSV } from './pages/export'
const message = (e: unknown) => (e instanceof Error ? e.message : 'Could not finish. Please try again.')
export function PhoneHelp() {
  return (
    <div className="phone-help">
      <strong>iPhone · iOS 16.4 or later</strong>
      <p>
        Open the site in Safari. Tap Share → Add to Home Screen → Add. Launch MyDay from the new icon. Tap the
        bell, enable notifications and choose Allow.
      </p>
      <strong>Android</strong>
      <p>
        Use Chrome’s ⋮ menu → Add to Home screen → Install. Open MyDay, tap the bell and allow notifications.
        Check Chrome’s Site settings → Notifications if blocked.
      </p>
      <p>
        Use HTTPS on your phone. For alerts after closing the app, sign in and enable push on each device with
        a configured backend.
      </p>
    </div>
  )
}
export function Notifications({
  prefs,
  user,
  update,
  onClose,
}: {
  prefs: Preferences
  user: string
  update: (p: Preferences) => void
  onClose: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [mode, setMode] = useState(localStorage.getItem('myday-notify-' + user) || '')
  const change = (patch: Partial<Preferences>) => update({ ...prefs, ...patch })
  async function act(action: 'enable' | 'disable' | 'test') {
    setBusy(true)
    setInfo('')
    setError('')
    try {
      if (action === 'test') {
        await cloud.testNotification(prefs.sound)
        setInfo('Test sent. Check this device’s notifications.')
      } else {
        const status =
          action === 'enable'
            ? await cloud.enableNotifications(user)
            : (await cloud.disableNotifications(), '')
        change({
          enabled: !!status || (user !== 'guest' && prefs.enabled),
          timezone: status ? Intl.DateTimeFormat().resolvedOptions().timeZone : prefs.timezone,
        })
        localStorage.setItem('myday-notify-' + user, status)
        setMode(status)
      }
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  const active = prefs.enabled && mode && 'Notification' in window && Notification.permission === 'granted'
  return (
    <Modal title="Alarms & notifications" onClose={onClose}>
      <div className="form-stack">
        <section className="soft-box">
          <label className="switch-row">
            <strong>30-second siren</strong>
            <input
              type="checkbox"
              checked={sirenEnabled(prefs)}
              onChange={(e) => {
                if (e.target.checked) unlockAudio()
                change({ siren: e.target.checked })
              }}
            />
          </label>
          <p className="hint mt-1 mb-3">
            Rings at task times and when a focus timer ends. Keep MyDay open and your media volume on. Tap
            Test siren to hear a 3-second preview.
          </p>
          <TestSiren />
        </section>
        <div className="soft-box">
          <strong>
            {active
              ? mode === 'push'
                ? 'Web Push enabled'
                : 'Browser reminders enabled'
              : 'Reminders on this device'}
          </strong>
          <p className="hint mt-1">
            {active && mode === 'push'
              ? 'Your scheduled reminders can arrive when MyDay is closed.'
              : 'Keep MyDay open for local reminders. Closed-app delivery needs a signed-in account and configured Web Push.'}
          </p>
          <div className="flex gap-2 flex-wrap mt-3">
            <button
              className="btn primary"
              disabled={busy}
              onClick={() => act(active ? 'disable' : 'enable')}
            >
              {busy ? 'Working…' : active ? 'Disable notifications' : 'Enable notifications'}
            </button>
            {active && (
              <button className="btn" disabled={busy} onClick={() => act('test')}>
                Send test
              </button>
            )}
          </div>
        </div>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        {info && (
          <p role="status" className="hint">
            {info}
          </p>
        )}
        <label className="switch-row">
          Overdue alerts
          <input
            type="checkbox"
            checked={prefs.overdue}
            onChange={(e) => change({ overdue: e.target.checked })}
          />
        </label>
        {(['morning', 'evening'] as const).map((k) => (
          <div className="switch-row" key={k}>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={!!prefs[k]}
                onChange={(e) =>
                  change({ [k]: e.target.checked ? (k === 'morning' ? '08:00' : '19:00') : '' })
                }
              />
              {k === 'morning' ? 'Morning schedule' : 'Evening pending work'}
            </label>
            {prefs[k] && (
              <input
                type="time"
                aria-label={k + ' summary time'}
                value={prefs[k]}
                onChange={(e) => change({ [k]: e.target.value })}
              />
            )}
          </div>
        ))}
        <label>
          Other reminder sounds
          <select
            value={prefs.sound}
            onChange={(e) =>
              change({ sound: e.target.value as Preferences['sound'], siren: sirenEnabled(prefs) })
            }
          >
            <option value="bell">Bell</option>
            <option value="chime">Chime</option>
            <option value="none">Silent</option>
          </select>
        </label>
        <p className="hint">
          Times use {prefs.timezone}. Your operating system controls background notification sounds.
        </p>
        {prefs.timezone !== Intl.DateTimeFormat().resolvedOptions().timeZone && (
          <button
            className="text-btn"
            onClick={() => change({ timezone: Intl.DateTimeFormat().resolvedOptions().timeZone })}
          >
            Use this device’s time zone
          </button>
        )}
        <details>
          <summary>Set up on iPhone or Android</summary>
          <PhoneHelp />
        </details>
      </div>
    </Modal>
  )
}
function SignIn({ onClose }: { onClose: () => void }) {
  const [signup, setSignup] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  async function submit(google = false) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      if (google) await cloud.loginGoogle()
      else if (signup) {
        if (!(await cloud.signup(email, password))) setNotice('Check your email for the confirmation link.')
      } else await cloud.login(email, password)
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title={signup ? 'Create account' : 'Sign in'} onClose={onClose}>
      <form
        className="form-stack"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <p className="hint">
          Local tasks stay separate. To transfer them to your account, make a backup and restore it after
          signing in.
        </p>
        <label>
          Email
          <input
            required
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <label>
          Password
          <input
            required
            type="password"
            minLength={signup ? 8 : 1}
            autoComplete={signup ? 'new-password' : 'current-password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        {notice && <p role="status">{notice}</p>}
        <button className="btn primary" disabled={busy}>
          {signup ? 'Sign up' : 'Sign in'}
        </button>
        <button type="button" className="btn" disabled={busy} onClick={() => submit(true)}>
          Continue with Google
        </button>
        <button type="button" className="text-btn justify-center" onClick={() => setSignup(!signup)}>
          {signup ? 'Already registered? Sign in' : 'Create a new account'}
        </button>
      </form>
    </Modal>
  )
}
type Props = {
  user: string
  email?: string
  data: Data
  status: string
  update: (p: Partial<Profile>) => void
  onRestore: (d: Data) => void
  onCategory: (c: Category) => void
  onCopy: () => void
  onNotify: () => void
  onInsights: () => void
  toast: (s: string) => void
}
export function ProfilePage({
  data,
  user,
  email,
  update,
  onRestore,
  status,
  onCategory,
  onCopy,
  onNotify,
  onInsights,
  toast,
}: Props) {
  const [dialog, setDialog] = useState('')
  const [busy, setBusy] = useState(false)
  const { tasks, profile } = data
  const [name, setName] = useState(profile.name)
  const close = () => setDialog('')
  async function run(fn: () => Promise<unknown>) {
    try {
      setBusy(true)
      await fn()
    } catch (e) {
      toast(message(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="profile-page">
      <h1>Profile</h1>
      <div className="settings-grid">
        <section className="card">
          <div className="flex items-center gap-3">
            <span className="tint">
              <UserRound />
            </span>
            <div className="min-w-0">
              <h2>{profile.name || 'My profile'}</h2>
              <p className="hint break-all">{email || 'On this device'}</p>
            </div>
          </div>
          <form
            className="form-stack"
            onSubmit={(e) => {
              e.preventDefault()
              update({ name: name.trim() })
              toast('Profile saved')
            }}
          >
            <label>
              Display name
              <input
                value={name}
                maxLength={36}
                placeholder="Your name"
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            {profile.name !== name && <button className="btn primary">Save profile</button>}
            <div className="setting-label">Appearance</div>
            <div className="theme-options">
              {(
                [
                  ['auto', Monitor],
                  ['light', Sun],
                  ['dark', Moon],
                ] as const
              ).map(([key, Icon]) => (
                <button
                  type="button"
                  key={key}
                  aria-pressed={profile.theme === key}
                  className="chip"
                  onClick={() => update({ theme: key })}
                >
                  <Icon size={16} />
                  {key}
                </button>
              ))}
            </div>
          </form>
          <button className="setting-row" onClick={onNotify}>
            <Bell />
            Notifications
            <ChevronRight />
          </button>
          <button className="setting-row" onClick={onInsights}>
            <BarChart3 />
            Productivity insights
            <ChevronRight />
          </button>
          <button className="setting-row" onClick={() => setDialog('install')}>
            <Smartphone />
            Install on your phone
            <ChevronRight />
          </button>
        </section>
        <section className="card">
          <h2>
            <Cloud size={21} />
            Account & sync
          </h2>
          <p className="hint">
            {user === 'guest'
              ? cloud.configured
                ? 'Sign in for cloud sync. Local tasks are stored separately.'
                : 'Local mode. Tasks are saved in this browser. Cloud sync, Google sign-in and closed-app push need Supabase setup.'
              : status}
          </p>
          {user !== 'guest' ? (
            <button className="btn" disabled={busy} onClick={() => run(cloud.logout)}>
              <LogOut size={17} />
              Sign out
            </button>
          ) : cloud.configured ? (
            <button className="btn primary" onClick={() => setDialog('auth')}>
              Sign in or sign up
            </button>
          ) : (
            <a
              href="https://github.com/DhruvSharma-123/MyDay/blob/main/docs/cloud.md"
              className="text-btn"
              target="_blank"
              rel="noopener noreferrer"
            >
              Cloud setup guide
              <ChevronRight size={15} />
            </a>
          )}
          <h2 className="mt-4">
            <Folder size={20} />
            Categories
          </h2>
          <div className="flex flex-wrap gap-2">
            {profile.categories.map((c) => (
              <span className="category-pill" key={c.id}>
                <CategoryIcon cat={c} />
                {c.name}
              </span>
            ))}
          </div>
          <button className="text-btn" onClick={() => setDialog('category')}>
            <Plus size={17} />
            New category
          </button>
        </section>
        <section className="card">
          <h2>Data & export</h2>
          <p className="hint">
            Backups include attachments and are unencrypted. Store the downloaded file privately.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              className="btn"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  const { backup } = await import('./backup')
                  await backup(user, data)
                })
              }
            >
              <Download size={17} />
              Back up
            </button>
            <label className="btn file-label">
              Restore
              <input
                type="file"
                accept=".json"
                disabled={busy}
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  e.target.value = ''
                  if (f)
                    void run(async () => {
                      const { restore } = await import('./backup')
                      const d = await restore(f, user, data)
                      if (d) {
                        onRestore(d)
                        setName(d.profile.name)
                        toast('Backup restored')
                      }
                    })
                }}
              />
            </label>
          </div>
          {busy && <p role="status">Working…</p>}
          <button className="setting-row" onClick={onCopy} disabled={!tasks.some((t) => !t.completedAt)}>
            <ClipboardCopy />
            Copy Pending Tasks
            <ChevronRight />
          </button>
          <button
            className="setting-row"
            disabled={!tasks.length}
            onClick={() => run(async () => exportPDF(tasks, profile.categories))}
          >
            <FileText />
            Print / Save PDF
            <ChevronRight />
          </button>
          <button
            className="setting-row"
            disabled={!tasks.length}
            onClick={() => run(async () => exportCSV(tasks, profile.categories))}
          >
            <Download />
            Export CSV
            <ChevronRight />
          </button>
          <button
            className="setting-row"
            disabled={!tasks.some((t) => t.date)}
            onClick={() => run(async () => exportICS(tasks))}
          >
            <CalendarDays />
            Export calendar (.ics)
            <ChevronRight />
          </button>
        </section>
      </div>
      {dialog === 'category' && (
        <CategoryForm
          categories={profile.categories}
          onSave={(c) => {
            onCategory(c)
            close()
          }}
          onClose={close}
        />
      )}
      {dialog === 'auth' && <SignIn onClose={close} />}
      {dialog === 'install' && (
        <Modal title="Install MyDay" onClose={close}>
          <PhoneHelp />
        </Modal>
      )}
    </div>
  )
}
