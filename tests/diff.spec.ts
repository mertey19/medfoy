import { test, expect } from '@playwright/test'
import { btn } from './flows'
test('400 sayfa, ekleme, iki taşıma, sayı, tablo ve taşınan görsel', async ({ page: p }) => {
  test.setTimeout(145000)
  await p.goto('/')
  await expect(btn(p, 'Şık Otopsisi')).toBeVisible()
  await p.locator('#files').setInputFiles(['tmp/pdfs/edition0.pdf', 'tmp/pdfs/edition1.pdf'])
  await expect(p.getByText(/400\/400 sayfa hazır/)).toHaveCount(1, { timeout: 60000 })
  await expect(p.getByText(/401\/401 sayfa hazır/).first()).toBeVisible({ timeout: 60000 })
  await btn(p, 'Kütüphane').click()
  await btn(p, 'Sürüm farkı').click()
  const timer = Date.now()
  await btn(p, 'Sürümleri karşılaştır').click()
  await expect(p.getByTestId('diffCount')).toBeVisible({ timeout: 60000 })
  console.log(
    'Karşılaştırma ms',
    Date.now() - timer,
    await p.locator('.switches').allTextContents(),
  )
  await expect(p.getByTestId('diffCount')).toHaveText('5 değişen sayfa')
  for (const t of ['Taşındı · 2', 'Görsel · 1', 'Tablo hücresi · 1', 'Sayı · 1', 'Eklendi · 1'])
    await expect(btn(p, t)).toBeVisible()
  await btn(p, 'Sayı · 1').click()
  await expect(p.locator('del')).toContainText('60')
  await expect(p.locator('ins')).toContainText('63')
  await btn(p, 'Taşımayı önizle').click()
  await btn(p, 'Yeni bağlantıyı onayla').click()
  await p.getByText(/Onaylı bağlantıyı aç/).click()
  await expect(p.locator('.reader .paper')).toHaveAttribute('data-page', '75')
  await btn(p, 'Okuyucuyu kapat').click()
  await btn(p, 'Sürümleri karşılaştır').click()
  await btn(p, 'Duraklat').click()
  await expect(p.getByText(/Tamamlanan parçalar korundu/)).toBeVisible()
  await btn(p, 'Sürümleri karşılaştır').click()
  await expect(p.locator('progress')).toHaveCount(0, { timeout: 25000 })
  await expect(p.getByTestId('diffCount')).toHaveText('5 değişen sayfa')
  await btn(p, 'Sayı · 1').click()
  await expect(p.getByText(/Onaylı bağlantıyı aç/)).toBeVisible()
})
