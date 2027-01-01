import { test, expect, type Page } from '@playwright/test'
import { format, addMinutes } from 'date-fns'
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true }).first()
const go = (p: Page, name: string) => p.locator('nav').getByRole('button', { name, exact: true }).click()
async function add(page: Page, title: string) {
  await go(page, 'Add task')
  await page.getByLabel('Task name', { exact: true }).fill(title)
  await button(page, 'Save task').click()
}
test.beforeEach(async ({ page }) => {
  page.on('pageerror', (e) => {
    throw e
  })
  await page.goto('./')
  await expect(button(page, 'Import schedule')).toBeVisible()
})
test('local tasks, subtasks, attachment, edit, recurrence, filtering, completion & deletion', async ({
  page,
}) => {
  await go(page, 'Add task')
  await page.getByLabel('Task name').fill('Research')
  await page.getByLabel('Priority').selectOption('high')
  await page.getByRole('combobox', { name: 'Repeat' }).selectOption('week')
  await button(page, 'Add subtask').click()
  await page.getByLabel('Subtask', { exact: true }).fill('Read')
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'outline.txt', mimeType: 'text/plain', buffer: Buffer.from('Test outline') })
  await button(page, 'Save task').click()
  await expect(page.locator('.timeline-card').getByText('Research')).toBeVisible()
  await page.reload()
  await page.locator('.timeline-card').getByText('Research').click()
  await expect(page.getByLabel('Subtask', { exact: true })).toHaveValue('Read')
  await expect(page.getByText('outline.txt')).toBeVisible()
  await page.getByLabel('Task name').fill('Research chapter')
  await button(page, 'Save changes').click()
  await button(page, 'Complete Research chapter').click()
  await expect(page.getByText('100%', { exact: true })).toBeVisible()
  await go(page, 'Pending')
  await expect(page.getByText('Research chapter', { exact: true })).toHaveCount(1)
  await page.getByLabel('Search tasks').fill('unmatched')
  await expect(page.getByText('No matching tasks')).toBeVisible()
  await button(page, 'Clear filters').click()
  await page.getByText('Research chapter', { exact: true }).click()
  page.once('dialog', (d) => d.accept())
  await button(page, 'Delete task').click()
  await expect(page.getByText('All caught up')).toBeVisible()
  await button(page, 'Undo').click()
  await expect(page.getByText('Research chapter', { exact: true })).toBeVisible()
})
test('schedule review, duplicates, clipboard, backup restore and disconnected reload', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await button(page, 'Import schedule').click()
  await page
    .getByLabel('Type or paste a schedule')
    .fill('Submit maths assignment next Friday at 5 PM\nSubmit maths assignment next Friday at 5 PM')
  await button(page, 'Preview tasks').click()
  await expect(page.getByText(/Duplicate · excluded/)).toBeVisible()
  await expect(page.locator('input[type=time]').first()).toHaveValue('17:00')
  await button(page, 'Add 1 task').click()
  await button(page, 'Copy Pending Tasks').click()
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toContain('Submit maths assignment')
  await go(page, 'Profile')
  const wait = page.waitForEvent('download')
  await button(page, 'Back up').click()
  const backup = await wait
  await go(page, 'Home')
  await add(page, 'Temporary')
  await go(page, 'Profile')
  page.once('dialog', (d) => d.accept())
  await page.locator('input[type=file]').setInputFiles(await backup.path())
  await expect(page.getByText('Backup restored')).toBeVisible()
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await context.setOffline(true)
  await page.reload()
  await go(page, 'Pending')
  await expect(page.getByText('Submit maths assignment', { exact: true })).toBeVisible()
  await expect(page.getByText('Temporary', { exact: true })).toHaveCount(0)
})
test('permission, service worker notification, real scheduled local alert and snooze', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['notifications'])
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await page.evaluate(() => {
    const send = ServiceWorkerRegistration.prototype.showNotification
    // Headless Chrome may dismiss OS notifications immediately. Observe the real
    // browser call resolving, without replacing the delivery implementation.
    ServiceWorkerRegistration.prototype.showNotification = async function (title, options) {
      await send.call(this, title, options)
      document.body.dataset.receipts = JSON.stringify([
        ...JSON.parse(document.body.dataset.receipts || '[]'),
        title,
      ])
    }
  })
  await button(page, 'Notifications').click()
  await button(page, 'Enable notifications').click()
  await button(page, 'Send test').click()
  await expect(page.getByText(/Test sent/)).toBeVisible()
  const alerts = () => page.evaluate(() => JSON.parse(document.body.dataset.receipts || '[]'))
  await expect.poll(alerts).toContain('MyDay')
  await button(page, 'Close').click()
  await go(page, 'Add task')
  await page.getByLabel('Task name').fill('Delivery check')
  const when = addMinutes(new Date(), 10)
  await page.getByLabel('Due date').fill(format(when, 'yyyy-MM-dd'))
  await page.getByLabel('Time', { exact: true }).fill(format(when, 'HH:mm'))
  await button(page, 'Save task').click()
  await expect.poll(alerts).toContain('Delivery check')
  if ((await button(page, 'Dismiss').isVisible()) && !(await button(page, 'Snooze 10m').isVisible()))
    await button(page, 'Dismiss').click()
  await button(page, 'Snooze 10m').click()
  await expect(page.getByText('Snoozed for 10 min')).toBeVisible()
})
test('mobile profile, theme, focus and calendar', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await go(page, 'Profile')
  await page.getByLabel('Display name').fill('Tester')
  await button(page, 'Save profile').click()
  await button(page, 'dark').click()
  await go(page, 'Home')
  await expect(page.getByRole('heading', { name: /Tester/ })).toBeVisible()
  await expect(page.locator('html')).toHaveClass('dark')
  await button(page, 'Focus timer').click()
  await button(page, 'Start').click()
  await button(page, 'Pause').click()
  await button(page, 'Close').click()
  await go(page, 'Calendar')
  await button(page, 'Week').click()
  await button(page, 'Day').click()
  await expect(page.getByRole('link', { name: 'Open ChatGPT in a new tab' })).toHaveAttribute(
    'href',
    'https://chatgpt.com/',
  )
  await go(page, 'Home')
  await add(page, 'Phone task')
  await page.reload()
  await expect(button(page, 'Complete Phone task')).toBeVisible()
  await expect(page.locator('html')).toHaveClass('dark')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
})

test('offline OCR of a printed schedule on first import', async ({ page, context }) => {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await context.setOffline(true)
  await page.reload()
  const data = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 1300
    canvas.height = 140
    const g = canvas.getContext('2d')!
    g.fillStyle = '#fff'
    g.fillRect(0, 0, 1300, 140)
    g.fillStyle = '#111'
    g.font = '42px Arial'
    g.fillText('Submit maths assignment next Friday at 5 PM', 40, 86)
    return canvas.toDataURL('image/png').split(',')[1]
  })
  await button(page, 'Import schedule').click()
  await page
    .getByLabel('Choose schedule files')
    .setInputFiles({ name: 'schedule.png', mimeType: 'image/png', buffer: Buffer.from(data, 'base64') })
  await button(page, 'Preview tasks').click()
  await expect(page.getByLabel('Task title')).toHaveValue(/Submit maths assignment/i, { timeout: 25000 })
  await expect(page.locator('input[type=time]').first()).toHaveValue('17:00')
  await button(page, 'Add 1 task').click()
  await expect(page.getByText(/Submit maths assignment/i)).toBeVisible()
})
