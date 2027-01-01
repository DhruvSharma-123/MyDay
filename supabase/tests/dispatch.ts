// Local integration test. No external requests are allowed or needed.
import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import webpush from 'npm:web-push@3.6.7'
import { handleReminderRequest } from '../functions/send-reminders/handler.ts'

const secret = crypto.randomUUID()
const vapid = webpush.generateVAPIDKeys()
const recipient = webpush.generateVAPIDKeys()
const environment = {
  CRON_SECRET: secret,
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: crypto.randomUUID(),
  VAPID_PUBLIC_KEY: vapid.publicKey,
  VAPID_PRIVATE_KEY: vapid.privateKey,
  VAPID_SUBJECT: 'mailto:test@example.com',
}
for (const [key, val] of Object.entries(environment)) Deno.env.set(key, val)
const endpoint = 'https://fcm.googleapis.com/fcm/send/mock'
const device = {
  id: crypto.randomUUID(),
  endpoint,
  keys: {
    p256dh: recipient.publicKey,
    auth: Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('base64url'),
  },
}
const data = {
  user_id: crypto.randomUUID(),
  settings: { enabled: true, timezone: 'UTC', sound: 'none' },
  devices: [device, { ...device, endpoint: 'https://example.com/untrusted' }],
  tasks: [
    {
      title: 'Private test message',
      id: crypto.randomUUID(),
      snoozeUntil: new Date().toISOString(),
      reminders: [],
    },
  ],
}

let deliveries = 0
let claimed = false
let retired = false
let pushStatus = 201
globalThis.fetch = async (input, init) => {
  const req = new Request(input, init)
  const url = new URL(req.url)
  if (url.origin === environment.SUPABASE_URL) {
    if (url.pathname.endsWith('/rpc/myday_recipients')) return Response.json([data])
    if (url.pathname.endsWith('/myday_deliveries')) {
      if (req.method === 'DELETE') {
        claimed = false
        return new Response(null, { status: 204 })
      }
      if (claimed) return Response.json({ code: '23505' }, { status: 409 })
      claimed = true
      return new Response(null, { status: 201 })
    }
    if (url.pathname.endsWith('/myday_devices') && req.method === 'DELETE') {
      retired = true
      return new Response(null, { status: 204 })
    }
  }
  assert.equal(req.url, endpoint)
  assert.equal(req.method, 'POST')
  assert.equal(req.headers.get('content-encoding'), 'aes128gcm')
  assert.match(req.headers.get('authorization') || '', /^vapid /)
  const bytes = await req.text()
  assert(bytes.length > 100)
  assert(!bytes.includes(data.tasks[0].title))
  deliveries++
  return new Response(null, { status: pushStatus })
}
const send = (token: string = secret) =>
  handleReminderRequest(
    new Request('https://example.com', {
      method: 'POST',
      headers: { 'x-myday-cron': token },
    }),
  )
assert.equal((await send('wrong')).status, 401)
assert.equal(deliveries, 0)
assert.deepEqual(await (await send()).json(), { delivered: 1, failed: 0, retired: 0, invalid: 1 })
assert.equal((await send()).status, 200)
assert.equal(deliveries, 1)
claimed = false
pushStatus = 503
assert.equal((await send()).status, 503)
assert.equal(claimed, false)
pushStatus = 410
assert.equal((await send()).status, 200)
assert.equal(retired, true)
console.log('Passed auth, Web Push encryption, deduplication, retry and expired subscription checks.')
