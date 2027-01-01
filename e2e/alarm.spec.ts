import { test, expect, type Page } from '@playwright/test'

type Tone = { start: number; stops: number[]; ended: boolean }
declare global {
  interface Window {
    sirenProbe: { tones: Tone[]; notices: string[] }
  }
}

const noon = Date.parse('2030-04-15T12:00:00Z')
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).first()
const probe = (page: Page) => page.evaluate(() => window.sirenProbe)
const durations = async (page: Page) =>
  (await probe(page)).tones.map((tone) => Math.round(tone.stops[0] - tone.start))

async function schedule(page: Page) {
  await page.getByRole('navigation').getByRole('button', { name: 'Add task' }).click()
  await page.getByLabel('Task name').fill('Library visit')
  await page.getByLabel('Time', { exact: true }).fill('12:00')
  await button(page, 'Save task').click()
  await expect(button(page, 'Complete Library visit')).toBeVisible()
}

async function reachNoon(page: Page) {
  const now = await page.evaluate(() => Date.now())
  await page.clock.fastForward(noon + 1000 - now)
}

test.use({ timezoneId: 'UTC', viewport: { width: 390, height: 844 } })
test.beforeEach(async ({ page }) => {
  // Only the page's wall clock advances. Web Audio uses the real audio clock.
  await page.clock.install({ time: new Date(noon - 45_000) })
  await page.addInitScript(() => {
    const probe = (window.sirenProbe = { tones: [] as Tone[], notices: [] as string[] })
    const sources = new WeakMap<OscillatorNode, Tone>()
    const { start, stop } = OscillatorNode.prototype
    OscillatorNode.prototype.start = function (when = 0) {
      const tone = { start: when || this.context.currentTime, stops: [] as number[], ended: false }
      start.call(this, when)
      sources.set(this, tone)
      probe.tones.push(tone)
      this.addEventListener('ended', () => {
        tone.ended = true
      })
    }
    OscillatorNode.prototype.stop = function (when = 0) {
      stop.call(this, when)
      sources.get(this)?.stops.push(when || this.context.currentTime)
    }
    const show = ServiceWorkerRegistration.prototype.showNotification
    ServiceWorkerRegistration.prototype.showNotification = function (title, options) {
      probe.notices.push(title)
      return show.call(this, title, options)
    }
  })
  await page.goto('./')
  await expect(button(page, 'Notifications')).toBeVisible()
})

test('rings at the deadline without permission, snoozes, rings again, and stops', async ({ page }) => {
  await schedule(page)
  expect(await page.evaluate(() => Notification.permission)).not.toBe('granted')
  expect(await durations(page)).toEqual([])
  await reachNoon(page)
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('Library visit')
  await expect.poll(() => durations(page)).toEqual([30])
  await dialog.getByRole('button', { name: 'Snooze 5m', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect.poll(async () => (await probe(page)).tones[0].ended).toBe(true)
  await page.clock.fastForward(280_000)
  expect(await durations(page)).toEqual([30])
  await page.clock.fastForward(22_000)
  await expect.poll(() => durations(page)).toEqual([30, 30])
  await dialog.getByRole('button', { name: 'Stop alarm', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect.poll(async () => (await probe(page)).tones[1].ended).toBe(true)
  expect((await probe(page)).notices).toEqual([])
})

test('the deadline alarm sounds and sends one system notification when enabled', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['notifications'])
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await button(page, 'Notifications').click()
  await button(page, 'Enable notifications').click()
  await expect(button(page, 'Send test')).toBeVisible()
  await button(page, 'Close').click()
  await schedule(page)
  await reachNoon(page)
  await expect.poll(() => durations(page)).toEqual([30])
  await button(page, 'Stop alarm').click()
  await page.clock.fastForward(16_000)
  expect((await probe(page)).notices).toEqual(['Library visit'])
  expect(await durations(page)).toEqual([30])
})

test('completed tasks stay silent at the deadline', async ({ page }) => {
  await schedule(page)
  await button(page, 'Complete Library visit').click()
  await expect(button(page, 'Reopen Library visit')).toBeVisible()
  await reachNoon(page)
  await page.clock.fastForward(16_000)
  await expect(button(page, 'Stop alarm')).toBeHidden()
  expect(await probe(page)).toEqual({ tones: [], notices: [] })
})

test('the siren preview ends after three seconds without showing a notification', async ({ page }) => {
  await button(page, 'Notifications').click()
  await button(page, 'Test alarm').click()
  await expect.poll(() => durations(page)).toEqual([3])
  await expect.poll(async () => (await probe(page)).tones[0].ended, { timeout: 8000 }).toBe(true)
  expect((await probe(page)).notices).toEqual([])
})
test('the focus timer also rings and returns to break controls after Stop', async ({ page }) => {
  await button(page, 'Focus timer').click()
  await page.getByLabel('Timer duration').selectOption('1')
  await button(page, 'Start').click()
  await page.clock.fastForward(61_000)
  await expect.poll(() => durations(page)).toEqual([30])
  await button(page, 'Stop alarm').click()
  await expect(button(page, 'Short break')).toHaveAttribute('aria-pressed', 'true')
  expect((await probe(page)).notices).toEqual([])
})
test('a task can opt out of the deadline siren', async ({ page }) => {
  await page.getByRole('navigation').getByRole('button', { name: 'Add task' }).click()
  await page.getByLabel('Task name').fill('Silent task')
  await page.getByLabel('Time', { exact: true }).fill('12:00')
  await page.getByLabel('30-second alarm at task time').uncheck()
  await button(page, 'Save task').click()
  await expect(button(page, 'Complete Silent task')).toBeVisible()
  await reachNoon(page)
  await page.clock.fastForward(16_000)
  await expect(button(page, 'Stop alarm')).toBeHidden()
  expect(await probe(page)).toEqual({ tones: [], notices: [] })
})
