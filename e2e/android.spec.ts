import { test, expect } from '@playwright/test'
test('Android setup reschedules alerts after permission changes and persists selected tone', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript(() => {
    const state = { notifications: false, exact: false, nextAt: 0, testAt: 0, volume: 60, error: '' }
    const update = () => window.dispatchEvent(new Event('myday-resume'))
    window.MyDayAndroid = {
      status: () => JSON.stringify(state),
      requestNotifications: () => {
        state.notifications = true
        update()
      },
      requestExact: () => {
        state.exact = true
        update()
      },
      schedule: (json) => {
        const plan = JSON.parse(json)
        state.nextAt = plan.events[0]?.at || 0
        sessionStorage.setItem('test-plan', json)
      },
      openSoundSettings: () => {},
      openVolume: () => {},
      scheduleTest: (tone) => {
        sessionStorage.setItem('check-tone', tone)
        state.testAt = state.testAt ? 0 : Date.now() + 30000
      },
      test: (tone) => sessionStorage.setItem('test-tone', tone),
      stop: () => {},
    }
  })
  await page.goto('./')
  const button = (name: string) => page.getByRole('button', { name, exact: true }).first()
  await expect(button('Test in 30 seconds')).toBeDisabled()
  await button('Allow notifications').click()
  await button('Allow alarms & reminders').click()
  await page.getByRole('combobox', { name: 'Alarm sound' }).selectOption('bell')
  await expect(button('Alarm volume · 60%')).toBeVisible()
  await button('Test in 30 seconds').click()
  await expect(page.getByText(/Lock the phone now/)).toBeVisible()
  expect(await page.evaluate(() => sessionStorage.getItem('check-tone'))).toBe('bell')
  await button('Cancel test').click()
  await expect(page.getByText(/Lock the phone now/)).toHaveCount(0)
  await button('Test alarm').click()
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('test-tone'))).toBe('bell')
  await button('Close').click()
  await page.getByRole('navigation').getByRole('button', { name: 'Add task' }).click()
  await page.getByLabel('Task name').fill('Read')
  await page.getByLabel('Due date').fill('2099-04-03')
  await page.getByLabel('Time', { exact: true }).fill('22:10')
  await button('Save task').click()
  const plan = () => page.evaluate(() => JSON.parse(sessionStorage.getItem('test-plan') || '{}'))
  const saved = {
    tone: 'bell',
    events: expect.arrayContaining([expect.objectContaining({ title: 'Read', alarm: true })]),
  }
  await expect.poll(plan).toMatchObject(saved)
  await page.evaluate(() => sessionStorage.removeItem('test-plan'))
  await page.reload()
  await expect.poll(plan).toMatchObject(saved)
})
