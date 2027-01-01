import { useEffect, useState } from 'react'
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
import { android, apkUrl, useStatus } from './android'
import { TestSiren } from './Alarm'
import { Updates, installedVersion } from './Updates'
import { sirenEnabled, unlockAudio } from './siren'
import * as cloud from './cloud'
import type { Category, Data, Preferences, Profile } from './types'
import { CategoryForm, CategoryIcon } from './Editor'
import { exportICS, exportPDF, exportCSV } from './pages/export'
const message = (e: unknown) => (e instanceof Error ? e.message : 'Could not finish. Please try again.')
const alarmDate = (ms: number) =>
  new Date(ms).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
  })
const refreshSchedule = () => window.dispatchEvent(new Event('myday-scheduled'))
function AndroidDownload() {
  if (android || /iPad|iPhone|iPod/.test(navigator.userAgent)) return null
  return (
    <div className="soft-box">
      <strong>Android alarms with the screen off</strong>
      <p className="hint mt-1 mb-3">
        Install the Android app for local alarms when MyDay is closed. Save a backup in Profile first, then
        restore it in the Android app.
      </p>
      <a className="text-btn" target="_blank" rel="noopener noreferrer" href={apkUrl}>
        <Download size={16} />
        Download MyDay for Android
      </a>
    </div>
  )
}
export function PhoneHelp() {
  if (android)
    return (
      <div className="phone-help">
        <strong>Alarms on this phone</strong>
        <p>
          Open the bell and allow both notifications and Alarms &amp; reminders. Check your phone’s alarm
          volume and Do Not Disturb settings. Force-stopping MyDay prevents alarms until you reopen the app.
        </p>
        <p>
          To bring over saved tasks, choose Profile → Back up in the web app. Choose Profile → Restore here
          and select the downloaded JSON file.
        </p>
        <p>
          This Android version stores tasks on your phone. Open MyDay at least once a year to refresh
          recurring alarms.
        </p>
      </div>
    )

  return (
    <div className="phone-help">
      <strong>iPhone · iOS 16.4 or later</strong>
      <p>
        Open the site in Safari. Tap Share → Add to Home Screen → Add. Launch MyDay from the new icon. Tap the
        bell, enable notifications and choose Allow.
      </p>
      <AndroidDownload />
      <strong>Android browser</strong>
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
  const device = useStatus()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [mode, setMode] = useState(localStorage.getItem('myday-notify-' + user) || '')
  const ready = device.notifications && device.exact
  const testing = !!device.testAt && device.testAt > Date.now()
  useEffect(() => {
    if (!android) return
    const timer = window.setInterval(
      () => {
        if (!document.hidden) refreshSchedule()
      },
      testing ? 1000 : 5000,
    )
    return () => clearInterval(timer)
  }, [testing])
  function scheduleTest() {
    setError('')
    try {
      android?.scheduleTest?.(prefs.tone || 'pulse')
      refreshSchedule()
    } catch {
      setError('Could not change the test alarm. Check permissions and try again.')
    }
  }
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
        {android && (
          <section className="soft-box grid gap-2">
            <p className="hint">MyDay Alarm {installedVersion()}</p>
            <strong role="status">
              {!ready
                ? 'Allow alarms when MyDay is closed'
                : !sirenEnabled(prefs)
                  ? 'Task alarms are off'
                  : device.nextAlarm
                    ? 'Next alarm · ' + alarmDate(device.nextAlarm)
                    : 'No timed alarms scheduled'}
            </strong>
            {ready ? (
              <p className="hint">Exact alarms allowed · Notifications allowed</p>
            ) : (
              <p className="hint">
                Allow notifications and exact alarms to receive alerts with the screen off.
              </p>
            )}
            {!device.notifications && (
              <button className="btn primary" onClick={() => android?.requestNotifications()}>
                Allow notifications
              </button>
            )}
            {!device.exact && (
              <button className="btn primary" onClick={() => android?.requestExact()}>
                Allow alarms &amp; reminders
              </button>
            )}
            {device.error && (
              <p className="error" role="alert">
                {device.error}
              </p>
            )}
            {device.nextAt > 0 && device.nextAt !== device.nextAlarm && (
              <p className="hint">Next scheduled alert · {alarmDate(device.nextAt)}</p>
            )}
            {device.last && (
              <p className="hint" role="status">
                Last alert{device.lastAt ? ' · ' + alarmDate(device.lastAt) : ''}
                <br />
                {device.last}
              </p>
            )}
            {device.volume === 0 && <p className="error">Alarm volume is muted. Raise it to hear alarms.</p>}
            {device.dnd && (
              <p className="error">Do Not Disturb is on. Check that your phone allows alarms in this mode.</p>
            )}
            {device.restricted && (
              <p className="error">Android is restricting MyDay in the background. Check battery settings.</p>
            )}
            <div className="flex flex-wrap gap-2">
              {android.openVolume && (
                <button className="chip" onClick={() => android?.openVolume?.()}>
                  Alarm volume{typeof device.volume === 'number' ? ' · ' + device.volume + '%' : ''}
                </button>
              )}
              {android.openBatterySettings && (
                <button className="chip" onClick={() => android?.openBatterySettings?.()}>
                  Battery settings
                </button>
              )}
            </div>
          </section>
        )}
        <section className="soft-box">
          <label className="switch-row">
            <strong>30-second alarm</strong>
            <input
              type="checkbox"
              checked={sirenEnabled(prefs)}
              onChange={(e) => {
                if (!android && e.target.checked) unlockAudio()
                change({ siren: e.target.checked })
              }}
            />
          </label>
          <p className="hint mt-1 mb-3">
            {android
              ? 'Rings at task times and when a focus timer ends. Use Test alarm for a 3-second preview.'
              : 'Keep MyDay visible with media volume on. Enable notifications below for a banner at task time. Chrome may pause alarms in the background.'}
          </p>
          <label className="block mb-3">
            Alarm sound
            <select
              value={!android && prefs.tone === 'system' ? 'pulse' : prefs.tone || 'pulse'}
              onChange={(e) => change({ tone: e.target.value as Preferences['tone'] })}
            >
              <option value="pulse">Power pulse</option>
              <option value="siren">Siren</option>
              <option value="bell">Repeating bell</option>
              {android && <option value="system">Phone alarm sound</option>}
            </select>
          </label>
          {android ? (
            <>
              <div className="flex flex-wrap gap-2">
                <button
                  className="btn"
                  disabled={!device.notifications}
                  onClick={() => android?.test(prefs.tone || 'pulse')}
                >
                  Test alarm
                </button>
                {android.scheduleTest && (
                  <button
                    className="btn primary"
                    disabled={!testing && (!ready || !sirenEnabled(prefs))}
                    onClick={scheduleTest}
                  >
                    {testing ? 'Cancel test' : 'Test in 30 seconds'}
                  </button>
                )}
              </div>
              {testing && device.testAt && (
                <p className="hint mt-2" role="status">
                  Test set for {alarmDate(device.testAt)}. Lock the phone now to check screen-off delivery.
                </p>
              )}
            </>
          ) : (
            <TestSiren key={prefs.tone} tone={prefs.tone} />
          )}
        </section>
        {android ? (
          <>
            <div className="grid gap-3">
              {android.openAlarmSettings && (
                <button className="text-btn" onClick={() => android?.openAlarmSettings?.()}>
                  Task alarm notifications
                  <ChevronRight size={16} />
                </button>
              )}
              <button className="text-btn" onClick={() => android?.openSoundSettings()}>
                Reminder notification sound
                <ChevronRight size={16} />
              </button>
            </div>
            <label className="switch-row">
              Advance reminders and summaries
              <input
                type="checkbox"
                checked={prefs.enabled}
                onChange={(e) => change({ enabled: e.target.checked })}
              />
            </label>
          </>
        ) : (
          <>
            <AndroidDownload />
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
          </>
        )}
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
        {(!android || prefs.enabled) && (
          <>
            {' '}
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
          </>
        )}
        {!android && (
          <>
            {' '}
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
          </>
        )}
        <details>
          <summary>{android ? 'Move tasks from your browser' : 'Set up on iPhone or Android'}</summary>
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
        {android && <Updates />}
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
            {android ? 'Android help' : 'Install on your phone'}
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
                : android
                  ? 'Local mode. Your tasks and alarms stay on this phone.'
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
        <Modal title={android ? 'Android help' : 'Install MyDay'} onClose={close}>
          <PhoneHelp />
        </Modal>
      )}
    </div>
  )
}
