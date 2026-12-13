import { chromium, test, expect } from '@playwright/test'
import { resolve } from 'node:path'
test('Chrome kapatıp açma, yarım kalan dizini aynı profil ile sürdürme', async ({}, testInfo) => {
  const profile = resolve(testInfo.outputDir, 'clean-profile')
  const url = String(testInfo.project.use.baseURL)
  const start = () =>
    chromium.launchPersistentContext(profile, {
      channel: process.env.BROWSER_CHANNEL || 'chrome',
      headless: true,
      viewport: { width: 1280, height: 850 },
    })
  const first = await start()
  try {
    const p = await first.newPage()
    await p.goto(url)
    await p.locator('#files').setInputFiles('tmp/pdfs/many.pdf')
    await expect(p.getByText(/^[1-9]\d{0,2}\/500 sayfa hazır$/)).toBeVisible({ timeout: 20000 })
    await expect(p.getByText(/500\/500 sayfa hazır/)).toHaveCount(0)
  } finally {
    await first.close()
  }
  const second = await start()
  try {
    const p = await second.newPage()
    await p.goto(url)
    await expect(p.getByText(/500\/500 sayfa hazır/)).toBeVisible({ timeout: 40000 })
    await p.getByLabel('Arama', { exact: true }).fill('Numune seti 0500')
    await p.getByRole('button', { name: 'Kaynağı bul', exact: true }).click()
    await expect(p.getByTestId('crop').first()).toHaveAttribute('data-page', '500')
    await expect(p.getByTestId('crop').first().locator('canvas')).toBeVisible()
  } finally {
    await second.close()
  }
})
