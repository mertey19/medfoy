import { expect, test } from '@playwright/test'

test('Tekrarlanan şeklin değişen etiketi yalnızca kendi sayfasında bulunur', async ({ page }) => {
  await page.goto('/')
  await page.locator('#files').setInputFiles('tmp/pdfs/labels.pdf')
  await expect(page.getByText('6/6 sayfa hazır')).toBeVisible({ timeout: 30000 })
  await page.getByLabel('Arama', { exact: true }).fill('Fener Bayiri')
  await page.getByRole('button', { name: 'Kaynağı bul', exact: true }).click()
  await expect(page.getByTestId('crop').first()).toHaveAttribute('data-page', '4')
  await expect(page.getByTestId('crop').first().locator('canvas')).toBeVisible()
  await expect(page.locator('.alternative')).toHaveCount(0)
  await page.getByLabel('Arama', { exact: true }).fill('Kuzey Kulesi')
  await page.getByRole('button', { name: 'Kaynağı bul', exact: true }).click()
  await expect(page.locator('.alternative')).toHaveCount(4)
  await expect(page.locator('.alternative').filter({ hasText: 's. 4' })).toHaveCount(0)
})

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
