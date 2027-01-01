import { android } from '../android'
import { openDB } from 'idb'
import type { Data, Preferences } from '../types'
import { dueAlerts, type Alert } from '../../supabase/functions/_shared/alerts'
import { assertUser, supabase } from './client'
import { currentAudio, unlockAudio, sirenEnabled } from '../siren'

type Sound = Preferences['sound']
const vapid = import.meta.env.VITE_VAPID_PUBLIC_KEY?.trim()
const scope = () => new URL(import.meta.env.BASE_URL, location.origin).href
const icon = () => new URL('icon-192.png', scope()).href
const ledger = () =>
  openDB('myday-alerts:' + scope(), 1, {
    upgrade(db) {
      db.createObjectStore('events')
    },
  })

async function worker() {
  if (!('serviceWorker' in navigator)) return
  const registration = await navigator.serviceWorker.getRegistration(scope())
  if (registration?.active && registration.scope === scope()) return registration
}

// The service worker shares this ledger with every open tab. All claims use
// read-write transactions, so a local reminder and Web Push cannot race.
async function claim(key: string) {
  const db = await ledger()
  try {
    const tx = db.transaction('events', 'readwrite')
    const fresh = !(await tx.store.get(key))
    if (fresh) await tx.store.put(Date.now(), key)
    await tx.done
    return fresh
  } finally {
    db.close()
  }
}

async function updateOwner(userId?: string) {
  const db = await ledger()
  try {
    if (userId) await db.put('events', userId, 'push-owner')
    else await db.delete('events', 'push-owner')
  } finally {
    db.close()
  }
}

export async function reconcileDevice(userId?: string) {
  const db = await ledger()
  try {
    const tx = db.transaction('events', 'readwrite')
    const old = await tx.store.get('push-owner')
    if (old && old !== userId) {
      await tx.store.delete('push-owner')
      localStorage.removeItem('myday-notify-' + old)
    }
    await tx.done
  } finally {
    db.close()
  }
}

let lastPruned = 0
async function expireEvents() {
  const now = Date.now()
  if (now - lastPruned < 86_400_000) return
  lastPruned = now
  const db = await ledger()
  try {
    const tx = db.transaction('events', 'readwrite')
    let cursor = await tx.store.openCursor()
    while (cursor) {
      if (typeof cursor.value === 'number' && now - cursor.value > 3 * 86_400_000) {
        await cursor.delete()
      }
      cursor = await cursor.continue()
    }
    await tx.done
  } finally {
    db.close()
  }
}

function playSound(sound: Sound) {
  const ctx = currentAudio()
  if (sound === 'none' || !ctx || ctx.state !== 'running') return
  const bell = sound === 'bell'
  const oscillator = ctx.createOscillator()
  const gain = ctx.createGain()
  const offset = ctx.currentTime
  oscillator.frequency.setValueAtTime(bell ? 1050 : 740, offset)
  oscillator.type = bell ? 'triangle' : 'sine'
  gain.gain.setValueAtTime(0.001, offset)
  gain.gain.exponentialRampToValueAtTime(0.12, offset + 0.02)
  gain.gain.exponentialRampToValueAtTime(0.001, offset + (bell ? 0.92 : 0.43))
  oscillator.connect(gain).connect(ctx.destination)
  oscillator.start(offset)
  oscillator.stop(offset + 1)
}

function requirePermission() {
  if (!('Notification' in window)) {
    throw new Error(
      'Notifications are unavailable. On iPhone, install MyDay on your Home Screen and open it there.',
    )
  }
  if (Notification.permission !== 'granted')
    throw new Error('Allow notifications for MyDay in site settings first.')
}

async function show(alert: Alert, sound: Sound) {
  requirePermission()
  const registration = await worker()
  const options = {
    body: alert.body,
    icon: icon(),
    tag: 'myday:' + alert.key,
    data: { taskId: alert.taskId },
    silent: sound === 'none' || currentAudio()?.state === 'running',
  }
  if (registration) return registration.showNotification(alert.title, options)
  const notification = new Notification(alert.title, options)
  notification.onclick = () => {
    window.focus()
    notification.close()
  }
}

export async function testNotification(sound: Sound): Promise<void> {
  unlockAudio()
  await show({ key: 'test', title: 'MyDay', body: 'Test reminder received on this device.' }, sound)
  playSound(sound)
}

export async function enableNotifications(userId: string): Promise<'local' | 'push'> {
  unlockAudio()
  if ('Notification' in window && Notification.permission === 'default') {
    await Notification.requestPermission()
  }
  requirePermission()
  if (!vapid || !supabase || userId === 'guest' || !('PushManager' in window)) return 'local'
  const registration = await worker()
  if (!registration) return 'local'
  const db = await assertUser(userId)
  const key = Uint8Array.from(atob(vapid.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: key,
  })
  const { endpoint, keys } = subscription.toJSON()
  const { error } = await db
    .from('myday_devices')
    .upsert({ user_id: userId, endpoint, keys }, { onConflict: 'user_id,endpoint' })
  if (error) throw error
  await updateOwner(userId)
  return 'push'
}

export async function disableNotifications() {
  // Clear the local gate first so a late push cannot reveal a signed-out account.
  await updateOwner()
  const registration = await worker()
  if (!registration) return
  const shown = registration.getNotifications ? await registration.getNotifications() : []
  for (const n of shown) if (n.tag.startsWith('myday:')) n.close()
  const sub = await registration.pushManager?.getSubscription()
  if (!sub) return
  await sub.unsubscribe()
  // Unsubscribed endpoints are also purged on 404/410 by the dispatcher.
  if (supabase && navigator.onLine) {
    await supabase.from('myday_devices').delete().eq('endpoint', sub.endpoint)
  }
}

export function startReminders(userId: string, data: Data, onAlert: (alert: Alert) => void) {
  if (android) return () => {}
  const prefs = data.profile.notifications
  const enabled = () => prefs.enabled && !!localStorage.getItem('myday-notify-' + userId)
  const siren = sirenEnabled(prefs)
  if (!enabled() && !siren) return () => {}
  void expireEvents().catch(() => {})
  let cancelled = false
  const notify = (alert: Alert) => {
    if (cancelled) return
    if (!alert.siren) playSound(prefs.sound)
    onAlert(alert)
  }
  const tick = async () => {
    const active = enabled()
    for (const alert of dueAlerts(data.tasks, { ...prefs, enabled: active }, new Date(), siren)) {
      if (cancelled || !(await claim(userId + ':' + alert.key))) continue
      // A data refresh may have rerun the effect during the transaction.
      if (cancelled) {
        const db = await ledger()
        await db.delete('events', userId + ':' + alert.key)
        db.close()
        continue
      }
      notify(alert)
      if (!active) continue
      try {
        await show(alert, prefs.sound)
      } catch {
        /* In-app reminder was shown. */
      }
    }
  }
  const check = () => {
    void tick().catch((e) => console.warn('Could not check MyDay alerts', e))
  }
  const pushed = (event: MessageEvent) => {
    const packet = event.data
    if (packet?.type === 'myday-reminder' && packet.owner === userId && enabled()) {
      const task = data.tasks.find((t) => t.id === packet.alert.taskId)
      const ring =
        siren &&
        task?.time &&
        task.alarm !== false &&
        (packet.alert.key.endsWith(':0') || packet.alert.key.includes(':snooze:'))
      notify({ ...packet.alert, siren: !!ring })
    }
  }
  // Align with the next minute or precise snooze instant, instead of polling 15s late.
  let timeout: number
  const schedule = () => {
    const now = Date.now()
    let wait = 60_000 - (now % 60_000)
    for (const t of data.tasks)
      if (t.snoozeUntil && !t.completedAt && !t.deletedAt) {
        const ms = Date.parse(t.snoozeUntil) - now
        if (ms > 0) wait = Math.min(ms, wait)
      }
    timeout = window.setTimeout(() => {
      check()
      schedule()
    }, wait + 15)
  }
  schedule()
  window.addEventListener('click', unlockAudio)
  window.addEventListener('keydown', unlockAudio)
  document.addEventListener('visibilitychange', check)
  navigator.serviceWorker?.addEventListener('message', pushed)
  check()
  return () => {
    cancelled = true
    clearTimeout(timeout)
    window.removeEventListener('click', unlockAudio)
    window.removeEventListener('keydown', unlockAudio)
    document.removeEventListener('visibilitychange', check)
    navigator.serviceWorker?.removeEventListener('message', pushed)
  }
}
