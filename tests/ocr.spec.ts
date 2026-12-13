import { expect, test } from '@playwright/test'
test('PNG üzerinde yerel OCR', async ({ page }) => {
  page.on('console', (m) => {
    if (m.type() === 'error') console.error(m.text().slice(0, 200))
  })
  page.on('pageerror', (e) => console.log(e.stack?.slice(0, 400)))
  await page.goto('/')
  await page.locator('#files').setInputFiles('tmp/pdfs/soru.png')
  await expect(page.getByText(/1\/1 sayfa hazır/).first()).toBeVisible({ timeout: 30000 })
  await page.getByLabel('Arama', { exact: true }).fill('Merkez halka')
  await page.getByRole('button', { name: 'Kaynağı bul', exact: true }).click()
  await expect(page.getByTestId('crop').first().locator('canvas')).toBeVisible({ timeout: 15000 })
})
