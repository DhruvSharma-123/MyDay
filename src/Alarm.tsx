import { useEffect, useState, useRef } from 'react'
import { AlarmClock, Volume2, Square, Check } from 'lucide-react'
import { Modal } from './Modal'
import { alarmSeconds, playSiren } from './siren'

import type { AlarmTone } from './types'
export function TestSiren({ tone }: { tone?: AlarmTone }) {
  const [status, setStatus] = useState<'playing' | 'blocked' | 'ended'>('ended')
  const stop = useRef<() => void>(() => {})
  useEffect(() => () => stop.current(), [])
  return (
    <div>
      <button
        className="btn"
        onClick={() => {
          if (status === 'playing') stop.current()
          else stop.current = playSiren(3, setStatus, tone)
        }}
      >
        {status === 'playing' ? (
          <>
            <Square size={15} fill="currentColor" />
            Stop test
          </>
        ) : (
          <>
            <Volume2 size={17} />
            Test alarm
          </>
        )}
      </button>
      {status === 'blocked' && (
        <p className="hint" role="status">
          Allow sound in your browser and tap Test siren again.
        </p>
      )}
    </div>
  )
}

type Props = {
  tone?: AlarmTone
  titles: string[]
  onStop: () => void
  onSnooze?: (minutes: number) => void
  onComplete?: () => void
}
export function AlarmDialog({ tone, titles, onStop, onSnooze, onComplete }: Props) {
  const [state, setState] = useState<'playing' | 'blocked' | 'ended'>('playing')
  const previousCount = useRef(titles.length)
  const stop = useRef<() => void>(() => {})
  useEffect(() => {
    stop.current = playSiren(alarmSeconds, setState, tone)
    return () => stop.current()
  }, [])
  useEffect(() => {
    // A later deadline should still ring if the previous dialog was left open.
    if (titles.length > previousCount.current && state === 'ended')
      stop.current = playSiren(alarmSeconds, setState, tone)
    previousCount.current = titles.length
  }, [titles.length, state])
  function dismiss() {
    stop.current()
    onStop()
  }
  return (
    <Modal title={onSnooze ? 'Task alarm' : 'Timer finished'} onClose={dismiss}>
      <div className="form-stack text-center">
        <span className="tint mx-auto" style={{ color: 'var(--danger)' }}>
          <AlarmClock aria-hidden size={26} />
        </span>
        <div aria-live="polite">
          {titles.map((name, i) => (
            <h2 key={i}>{name}</h2>
          ))}
        </div>
        {state === 'blocked' ? (
          <button
            className="btn"
            onClick={() => {
              stop.current = playSiren(alarmSeconds, setState, tone)
            }}
          >
            <Volume2 size={17} />
            Tap to play alarm
          </button>
        ) : (
          <p className="hint">
            {state === 'playing' ? 'The alarm stops automatically after 30 seconds.' : 'Sound ended'}
          </p>
        )}
        <button className="btn primary" onClick={dismiss}>
          <Square size={15} fill="currentColor" />
          {state === 'ended' ? 'Dismiss' : 'Stop alarm'}
        </button>
        {onSnooze && (
          <div className="flex justify-center flex-wrap gap-2">
            {[5, 10, 30].map((m) => (
              <button
                key={m}
                className="chip"
                onClick={() => {
                  stop.current()
                  onSnooze(m)
                }}
              >
                Snooze {m}m
              </button>
            ))}
          </div>
        )}
        {onComplete && (
          <button
            className="text-btn justify-center"
            onClick={() => {
              stop.current()
              onComplete()
            }}
          >
            <Check size={16} />
            Complete task
          </button>
        )}
      </div>
    </Modal>
  )
}
