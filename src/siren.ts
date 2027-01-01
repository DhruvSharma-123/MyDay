import type { Preferences } from './types'

export const alarmSeconds = 30
export const sirenEnabled = (prefs: Preferences) => prefs.siren ?? prefs.sound !== 'none'

let audio: AudioContext | undefined
export function unlockAudio() {
  if (typeof AudioContext === 'undefined') return
  try {
    if (!audio || audio.state === 'closed') audio = new AudioContext()
    if (audio.state !== 'running') void audio.resume().catch(() => {})
    return audio
  } catch {
    return undefined
  }
}
export function currentAudio() {
  return audio
}

type State = 'playing' | 'blocked' | 'ended'
let stopPrevious: (() => void) | undefined

// The audio clock runs the pitch sweep and cutoff even if JS timers are delayed.
// No external assets, system volume changes, or loops left running after Stop.
export function playSiren(seconds: number, report: (state: State) => void) {
  stopPrevious?.()
  const ctx = unlockAudio()
  if (!ctx) {
    report('blocked')
    return () => {}
  }
  let stopped = false
  let oscillator: OscillatorNode | undefined
  let volume: GainNode | undefined
  let timeout: number
  const stop = () => {
    if (stopped) return
    stopped = true
    window.clearTimeout(timeout)
    ctx.removeEventListener('statechange', start)
    if (stopPrevious === stop) stopPrevious = undefined
    if (oscillator && volume) {
      oscillator.onended = null
      oscillator.stop()
      oscillator.disconnect()
      volume.disconnect()
    }
    report('ended')
  }
  function start() {
    if (stopped || !ctx || oscillator) return
    if (ctx.state !== 'running') {
      report('blocked')
      return
    }
    report('playing')
    const t = ctx.currentTime
    const end = t + seconds
    oscillator = ctx.createOscillator()
    volume = ctx.createGain()
    oscillator.type = 'triangle'
    oscillator.frequency.setValueAtTime(620, t)
    volume.gain.setValueAtTime(0, t)
    // A brief fade and breathing space between alternating rising and falling beeps.
    for (let i = 0; i < seconds; i += 1.5) {
      const at = t + i
      oscillator.frequency.linearRampToValueAtTime(1060, at + 0.68)
      oscillator.frequency.linearRampToValueAtTime(620, at + 1.42)
      volume.gain.linearRampToValueAtTime(0.21, at + 0.09)
      volume.gain.setValueAtTime(0.21, at + 1.32)
      volume.gain.linearRampToValueAtTime(0, at + 1.42)
      volume.gain.setValueAtTime(0, at + 1.5)
    }
    oscillator.connect(volume).connect(ctx.destination)
    oscillator.onended = stop
    oscillator.start(t)
    oscillator.stop(end)
  }
  stopPrevious = stop
  ctx.addEventListener('statechange', start)
  timeout = window.setTimeout(stop, seconds * 1000 + 200)
  start()
  return stop
}
