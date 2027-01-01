import { android } from './android'
import { useEffect, useState } from 'react'
import { Timer, Pause, Play, RotateCcw } from 'lucide-react'
import { Modal } from './Modal'
const modes = ['Focus', 'Short break', 'Long break'] as const
const lengths = [25, 5, 15]
const initial = { mode: 0, minutes: 25, remaining: 1500, end: 0, round: 0 }
export function Focus({
  user,
  toast,
  onAlarm,
}: {
  user: string
  toast: (message: string) => void
  onAlarm?: (alert: { title: string; body: string }) => void
}) {
  const key = 'myday-clock-' + user
  const [open, setOpen] = useState(false)
  const [timer, set] = useState<typeof initial>(
    () => JSON.parse(localStorage.getItem(key) || 'null') || initial,
  )
  const [now, tick] = useState(Date.now)
  const seconds = timer.end ? Math.max(0, Math.ceil((timer.end - now) / 1000)) : timer.remaining
  const label =
    String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0')
  useEffect(() => {
    localStorage.setItem(key, JSON.stringify(timer))
    if (android) window.dispatchEvent(new Event('myday-focus'))
  }, [timer, key])
  useEffect(() => {
    if (!timer.end) return
    const interval = window.setInterval(() => tick(Date.now()), 500)
    return () => clearInterval(interval)
  }, [timer.end])
  function select(mode: number, minutes = lengths[mode], round = timer.round) {
    set({ mode, minutes, remaining: minutes * 60, end: 0, round })
  }
  useEffect(() => {
    if (!timer.end || seconds > 0) return
    const round = timer.round + Number(timer.mode === 0)
    const mode = timer.mode === 0 ? (round % 4 === 0 ? 2 : 1) : 0
    select(mode, lengths[mode], round)
    const message = modes[timer.mode] + ' finished. Ready for ' + modes[mode].toLowerCase() + '?'
    if (android) {
      setOpen(true)
      return
    }
    if (onAlarm && Date.now() - timer.end < 60000) {
      onAlarm({ title: modes[timer.mode] + ' finished', body: message })
      return
    }
    toast(message)
    setOpen(true)
    if ('Notification' in window && Notification.permission === 'granted' && document.hidden)
      void navigator.serviceWorker
        ?.getRegistration()
        .then((r) => r?.showNotification('MyDay', { body: message }))
  }, [seconds, timer, onAlarm])
  return (
    <>
      <button
        className={'head-btn focus-btn' + (timer.end ? ' running' : '')}
        onClick={() => setOpen(true)}
        aria-label="Focus timer"
      >
        <Timer size={19} />
        <span>{timer.end ? label : 'Focus timer'}</span>
      </button>
      {open && (
        <Modal title="Focus timer" onClose={() => setOpen(false)}>
          <div className="form-stack">
            <div className="flex gap-1 justify-center">
              {modes.map((m, i) => (
                <button className="chip" key={m} aria-pressed={i === timer.mode} onClick={() => select(i)}>
                  {m}
                </button>
              ))}
            </div>
            <div
              className="clock-disc"
              style={{
                background:
                  'conic-gradient(var(--blue) ' +
                  (seconds / (timer.minutes * 60)) * 100 +
                  '%, var(--tint) 0)',
              }}
            >
              <div>
                {label}
                <small>{modes[timer.mode]}</small>
              </div>
            </div>
            <p className="hint text-center">{timer.round} Pomodoros completed · Long break every 4</p>
            <div className="flex gap-3 items-center">
              <select
                style={{ width: '105px' }}
                aria-label="Timer duration"
                value={timer.minutes}
                disabled={!!timer.end}
                onChange={(e) => select(timer.mode, +e.target.value)}
              >
                {[1, 5, 10, 15, 20, 25, 30, 45, 50, 60, 90].map((m) => (
                  <option key={m} value={m}>
                    {m} min
                  </option>
                ))}
              </select>
              <button
                className="btn primary flex-1"
                onClick={() => {
                  tick(Date.now())
                  set({ ...timer, remaining: seconds, end: timer.end ? 0 : Date.now() + seconds * 1000 })
                }}
              >
                {timer.end ? (
                  <>
                    <Pause size={17} />
                    Pause
                  </>
                ) : (
                  <>
                    <Play size={17} />
                    Start
                  </>
                )}
              </button>
              <button
                className="icon-btn"
                aria-label="Reset timer"
                onClick={() => select(timer.mode, timer.minutes)}
              >
                <RotateCcw size={18} />
              </button>
            </div>
            <p className="hint text-center">
              {android
                ? 'Check alarm permissions under the bell.'
                : 'Keep MyDay open for the end-of-session alert.'}
            </p>
          </div>
        </Modal>
      )}
    </>
  )
}
