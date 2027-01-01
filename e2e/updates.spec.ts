import { expect, test } from '@playwright/test'

test('Android updates start on request, show progress and resume at the installer', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript(() => {
    let calls = 0
    window.MyDayAndroid = {
      status: () => JSON.stringify({ notifications: true, exact: true, nextAt: 0, error: '' }),
      requestNotifications() {},
      requestExact() {},
      openSoundSettings() {},
      schedule() {},
      test() {},
      stop() {},
      updateStatus: () =>
        JSON.stringify({
          version: '1.0.2',
          state: sessionStorage.getItem('state') || 'idle',
          latest: '1.0.3',
          progress: 42,
          message: 'Unable to contact GitHub.',
        }),
      updateApp: () => {
        const next = ['checking', 'permission', 'installing', 'error', 'current'][calls++]
        sessionStorage.setItem('state', next)
        sessionStorage.setItem('calls', String(calls))
      },
    }
  })
  await page.goto('./')
  await page.getByRole('navigation').getByRole('button', { name: 'Profile' }).click()
  const card = page.getByRole('region', { name: 'Updates' })
  const button = (name: string) => card.getByRole('button', { name, exact: true })
  await expect(card.getByText('Version 1.0.2')).toBeVisible()
  await expect(card.getByRole('link')).toHaveAttribute(
    'href',
    'https://github.com/DhruvSharma-123/MyDay/releases/latest/download/MyDay.apk',
  )
  expect(await page.evaluate(() => sessionStorage.getItem('calls'))).toBeNull()
  await button('Update now').click()
  await expect(button('Checking…')).toBeDisabled()
  await page.evaluate(() => sessionStorage.setItem('state', 'downloading'))
  await expect(card.getByRole('progressbar')).toHaveAttribute('value', '42')
  await page.evaluate(() => sessionStorage.setItem('state', 'permission'))
  await button('Continue').click()
  await page.evaluate(() => {
    sessionStorage.setItem('state', 'ready')
    window.dispatchEvent(new Event('myday-resume'))
  })
  await button('Install update').click()
  await expect(button('Installing…')).toBeDisabled()
  await page.evaluate(() => sessionStorage.setItem('state', 'error'))
  await expect(card.getByRole('alert')).toHaveText('Unable to contact GitHub.')
  await button('Try again').click()
  await button('Try again').click()
  await expect(card.getByRole('status')).toHaveText('MyDay is up to date.')
  await expect(button('Check again')).toBeEnabled()
  await page.getByRole('button', { name: 'Notifications', exact: true }).first().click()
  await expect(page.getByText('MyDay Alarm 1.0.2')).toBeVisible()
})
