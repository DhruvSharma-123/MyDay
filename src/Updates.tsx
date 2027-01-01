import { useEffect, useState } from 'react'
import { ArrowUpCircle, CheckCircle2, ExternalLink, LoaderCircle } from 'lucide-react'
import { android, apkUrl, refreshNative } from './android'

const labels = {
  idle: 'Update now',
  checking: 'Checking…',
  current: 'Check again',
  downloading: 'Downloading…',
  verifying: 'Verifying…',
  permission: 'Continue',
  ready: 'Install update',
  installing: 'Installing…',
  error: 'Try again',
}
type Update = {
  version: string
  state: keyof typeof labels
  latest?: string
  progress?: number
  message?: string
}

function readUpdate(): Update {
  try {
    const update = JSON.parse(android?.updateStatus?.() || 'null')
    if (typeof update?.version === 'string' && Object.hasOwn(labels, update.state)) return update
  } catch {
    // The manual download stays available even if Android's updater is unavailable.
  }
  return { version: '', state: 'error', message: 'Use the APK link below to update manually.' }
}

export function installedVersion() {
  return readUpdate().version
}

function description({ state, latest, message }: Update) {
  const release = latest ? 'MyDay ' + latest : 'the update'
  switch (state) {
    case 'idle':
      return 'Checks GitHub for a newer version. Your tasks stay on this phone. Android asks before installing.'
    case 'checking':
      return 'Looking for the latest release on GitHub…'
    case 'current':
      return 'MyDay is up to date.'
    case 'downloading':
      return 'Downloading ' + release + '…'
    case 'verifying':
      return 'Verifying the download and its signature…'
    case 'permission':
      return 'Tap Continue to allow installs from MyDay Alarm in Android settings, then return here.'
    case 'ready':
      return 'Ready to install ' + release + '. Choose Update when Android asks.'
    case 'installing':
      return 'Confirm the update in Android’s installer.'
    case 'error':
      return message || 'Could not update MyDay. Check your connection or download the APK below.'
  }
}

export function Updates() {
  const [update, setUpdate] = useState(readUpdate)
  const { state, version, progress } = update
  const busy = ['checking', 'downloading', 'verifying', 'installing'].includes(state)
  const canUpdate = !!android?.updateApp && !!android.updateStatus
  useEffect(() => {
    function refresh() {
      if (!document.hidden) setUpdate(readUpdate())
    }
    const timer = busy ? window.setInterval(refresh, 400) : undefined
    window.addEventListener(refreshNative, refresh)
    window.addEventListener('myday-update', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener(refreshNative, refresh)
      window.removeEventListener('myday-update', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [busy])
  function start() {
    if (busy || !canUpdate) return
    try {
      android?.updateApp?.()
      setUpdate(readUpdate())
    } catch {
      setUpdate({ version, state: 'error', message: 'Could not start the update. Try the APK link below.' })
    }
  }
  const Icon = state === 'current' ? CheckCircle2 : ArrowUpCircle
  return (
    <section className="card col-span-full" aria-labelledby="update-title">
      <div className="flex flex-wrap items-center gap-3">
        <span className="tint">
          <Icon aria-hidden="true" />
        </span>
        <div className="flex-1 min-w-[92px]">
          <h2 id="update-title">Updates</h2>
          <p className="hint">{version ? 'Version ' + version : 'MyDay Alarm'}</p>
        </div>
        {canUpdate && (
          <button type="button" className="btn primary" disabled={busy} onClick={start}>
            {busy && <LoaderCircle size={15} className="motion-safe:animate-spin" aria-hidden="true" />}
            {labels[state]}
          </button>
        )}
      </div>
      <div className="grid gap-2">
        <p className={state === 'error' ? 'error' : 'hint'} role={state === 'error' ? 'alert' : 'status'}>
          {description(update)}
        </p>
        {state === 'downloading' && typeof progress === 'number' && progress >= 0 && (
          <progress
            aria-label="Update download"
            className="w-full h-2 accent-blue-500"
            value={Math.min(100, progress)}
            max={100}
          />
        )}
        <a className="text-btn justify-self-start py-1" href={apkUrl} target="_blank" rel="noopener noreferrer">
          Download APK manually <ExternalLink size={14} aria-hidden="true" />
        </a>
      </div>
    </section>
  )
}
