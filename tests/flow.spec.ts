import { expect, test } from '@playwright/test'
test('Orijinal PDF → kesit → işaretlenmiş bölge', async ({ page }) => {
  page.on('pageerror', (e) => console.error(e.message))
  await page.goto('/')
  await page.locator('#files').setInputFiles('public/samples/Atlas.pdf')
  await expect(page.getByText(/3\/3 sayfa hazır/).first()).toBeVisible({ timeout: 30000 })
  await page.getByLabel('Arama', { exact: true }).fill('merkez halka petrol yeşilidir')
  await page.getByRole('button', { name: 'Kaynağı bul', exact: true }).click()
  const first = page.getByTestId('crop').first()
  await expect(first.locator('canvas')).toBeVisible({ timeout: 20000 })
  await expect(first).toHaveAttribute('data-page', '3')
  await page.getByRole('button', { name: 'Sayfada göster' }).first().click()
  const full = page.getByTestId('full')
  await expect(full.locator('canvas')).toBeVisible()
  const area = (await full.boundingBox())!,
    marker = (await full.locator('.highlight').first().boundingBox())!
  expect((marker.x - area.x) / area.width).toBeCloseTo(53 / 800, 2)
  expect((marker.y - area.y) / area.height).toBeCloseTo(154 / 500, 1)
  await page.screenshot({ path: 'tmp/flow.png' })
})
