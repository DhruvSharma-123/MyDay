import type { AlarmTone, Preferences } from './types'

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
export function playSiren(seconds: number, report: (state: State) => void, tone: AlarmTone = 'pulse') {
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
    oscillator.type = tone === 'bell' ? 'sine' : 'triangle'
    oscillator.frequency.setValueAtTime(620, t)
    volume.gain.setValueAtTime(0, t)
    if (tone === 'siren') {
      for (let i = 0; i < seconds; i += 1.5) {
        const at = t + i
        oscillator.frequency.linearRampToValueAtTime(1060, at + 0.68)
        oscillator.frequency.linearRampToValueAtTime(620, at + 1.42)
        volume.gain.linearRampToValueAtTime(0.27, at + 0.09)
        volume.gain.setValueAtTime(0.27, at + 1.32)
        volume.gain.linearRampToValueAtTime(0, at + 1.42)
        volume.gain.setValueAtTime(0, at + 1.5)
      }
    } else if (tone === 'bell') {
      for (let i = 0; i < seconds; i++) {
        const at = t + i
        oscillator.frequency.setValueAtTime(1140, at)
        volume.gain.linearRampToValueAtTime(0.22, at + 0.012)
        volume.gain.exponentialRampToValueAtTime(0.001, at + 0.97)
        volume.gain.linearRampToValueAtTime(0, at + 1)
      }
    } else {
      for (let i = 0; i < seconds; i += 0.5) {
        const at = t + i
        oscillator.frequency.setValueAtTime(i % 1 === 0 ? 840 : 1120, at)
        volume.gain.linearRampToValueAtTime(0.36, at + 0.02)
        volume.gain.setValueAtTime(0.36, at + 0.34)
        volume.gain.linearRampToValueAtTime(0, at + 0.38)
        volume.gain.setValueAtTime(0, at + 0.5)
      }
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
