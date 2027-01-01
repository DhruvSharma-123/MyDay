import { createClient } from 'npm:@supabase/supabase-js@2.121.0'
import webpush from 'npm:web-push@3.6.7'
import { timingSafeEqual } from 'node:crypto'
import { dueAlerts, type Alert, type ScheduledTask, type Settings } from '../_shared/alerts.ts'

type Device = {
  id: string
  endpoint: string
  keys: { auth: string; p256dh: string }
}
type Recipient = {
  user_id: string
  settings: Settings & { sound: string }
  devices: Device[]
  tasks: ScheduledTask[]
}

function required(name: string) {
  const value = Deno.env.get(name)
  if (!value) throw new Error('Missing Edge Function secret ' + name)
  return value
}

function authorized(request: Request) {
  const expected = new TextEncoder().encode(required('CRON_SECRET'))
  const token = new TextEncoder().encode(request.headers.get('x-myday-cron') || '')
  return expected.length >= 32 && expected.length === token.length && timingSafeEqual(expected, token)
}

// Endpoints are supplied by users. Never follow a redirect or send an
// authenticated request to a host outside these known push providers.
function validEndpoint(value: string) {
  try {
    const url = new URL(value)
    const host = url.hostname
    return (
      url.protocol === 'https:' &&
      !url.port &&
      !url.username &&
      !url.password &&
      (host === 'fcm.googleapis.com' ||
        host === 'updates.push.services.mozilla.com' ||
        host === 'web.push.apple.com' ||
        host.endsWith('.notify.windows.com'))
    )
  } catch {
    return false
  }
}

async function dispatch() {
  const db = createClient(required('SUPABASE_URL'), required('SUPABASE_SERVICE_ROLE_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const vapidDetails = {
    subject: required('VAPID_SUBJECT'),
    publicKey: required('VAPID_PUBLIC_KEY'),
    privateKey: required('VAPID_PRIVATE_KEY'),
  }
  const stats = { delivered: 0, failed: 0, retired: 0, invalid: 0 }
  const now = new Date()

  async function deliver(device: Device, user: Recipient, alert: Alert) {
    if (!validEndpoint(device.endpoint)) {
      stats.invalid++
      return
    }
    const claim = { device_id: device.id, event_key: alert.key }
    const { error } = await db.from('myday_deliveries').insert(claim)
    if (error?.code === '23505') return // Already claimed by another invocation.
    if (error) {
      stats.failed++
      return
    }
    try {
      const payload = JSON.stringify({ owner: user.user_id, alert, silent: user.settings.sound === 'none' })
      const request = webpush.generateRequestDetails(device, payload, {
        TTL: 300,
        urgency: 'high',
        vapidDetails,
      })
      const response = await fetch(device.endpoint, {
        method: 'POST',
        headers: request.headers,
        body: new Uint8Array(request.body),
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
      })
      await response.body?.cancel()
      if (response.ok) {
        stats.delivered++
        return
      }
      if (response.status === 404 || response.status === 410) {
        await db.from('myday_devices').delete().eq('id', device.id)
        stats.retired++
        return
      }
      // Log only the status, never private task data or subscription secrets.
      console.warn('Push provider status', response.status)
    } catch {
      console.warn('Push encryption or transport failed')
    }
    // Release failed claims so next minute's retry can send them again.
    await db.from('myday_deliveries').delete().match(claim)
    stats.failed++
  }

  for (let offset = 0; ; offset += 100) {
    const { data, error } = await db
      .rpc('myday_recipients')
      .order('user_id')
      .range(offset, offset + 99)
    if (error) throw new Error('Could not read the reminder queue.')
    const batch: Array<() => Promise<void>> = []
    for (const user of data as Recipient[]) {
      try {
        for (const alert of dueAlerts(user.tasks, user.settings, now)) {
          for (const device of user.devices) batch.push(() => deliver(device, user, alert))
        }
      } catch {
        stats.invalid++
      }
    }
    for (let i = 0; i < batch.length; i += 8) {
      await Promise.all(batch.slice(i, i + 8).map((send) => send()))
    }
    if (data.length < 100) return stats
  }
}

export async function handleReminderRequest(req: Request) {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 })
  if (!authorized(req)) return new Response('Unauthorized', { status: 401 })
  const stats = await dispatch()
  if (stats.failed || stats.invalid) console.warn('Reminder delivery totals', stats)
  return Response.json(stats, { status: stats.failed ? 503 : 200 })
}
