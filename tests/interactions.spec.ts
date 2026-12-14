import { test, expect } from '@playwright/test'
import { claudeEnabled } from '../lib/features'
test('İpucu, şık saklama ve yeniden açma', async ({ page }) => {
  await page.goto('/')
  await page.getByText('Örnek kütüphaneyi dene').click()
  await expect(page.getByText(/3\/3 sayfa hazır/)).toBeVisible({ timeout: 25000 })
  await page.getByText('Yalnız ipucu').click()
  await page.getByRole('button', { name: 'Kaynağı bul', exact: true }).click()
  await expect(page.getByText('Kaynak kesitini göster')).toBeVisible()
  await expect(page.getByTestId('crop')).toHaveCount(0)
  await page.getByText('Kaynak kesitini göster').click()
  await expect(page.getByTestId('crop').first().locator('canvas')).toBeVisible()
})
test('OCR düzeltmesi ve etiket çevrimdışı dizinde aranabilir', async ({ page }) => {
  await page.goto('/')
  await page.locator('#files').setInputFiles('tmp/pdfs/scan.jpg')
  await expect(page.getByText(/1\/1 sayfa hazır/)).toBeVisible({ timeout: 25000 })
  const input = page.getByLabel('Arama', { exact: true })
  await input.fill('Kaktüs defteri')
  await input.press('Enter')
  await page.getByTitle('Etiketle veya OCR metnini düzelt').click()
  await page.getByLabel(/OCR metnini düzelt/).fill('Gözlem defteri dikey duruyor')
  await page.getByLabel('Konu etiketleri').fill('Defne')
  await page.getByText('Kaydet ve dizini güncelle').click()
  await expect(page.getByText('Dizin güncellendi.')).toBeVisible()
  await page.reload()
  await input.fill('Defne')
  await input.press('Enter')
  await expect(page.getByText('Gözlem defteri dikey duruyor')).toBeVisible()
})
test('Takip ve kapsam değişikliği', async ({ page }) => {
  await page.goto('/')
  await page.getByText('Örnek kütüphaneyi dene').click()
  await expect(page.getByText(/3\/3 sayfa hazır/)).toBeVisible({ timeout: 15000 })
  await page.getByText('Notlarıma sor').click()
  const input = page.getByLabel('Arama', { exact: true })
  await input.fill('Merkez halka')
  await input.press('Enter')
  await page.getByText('Takip sorusu sor').click()
  await input.fill('Hangi renkte')
  await input.press('Enter')
  await expect(page.getByTestId('crop').first()).toHaveAttribute('data-page', '3')
  await page.getByText('Tüm kütüphane', { exact: true }).click()
  await page.getByText('Belge grubu seç').click()
  await page
    .getByRole('dialog')
    .getByText(/Atolye/)
    .click()
  await page.getByText('Uygula').click()
  await expect(page.getByText('Önceki kanıtı kullan')).toHaveCount(0)
  await input.fill('Merkez halka')
  await input.press('Enter')
  await expect(page.getByText('Eşleşme bulunamadı')).toBeVisible()
})

test('Eksik şıktaki kaynak sözcükleri ve aday uyarısı geçmişte de korunur', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('/')
  await page.locator('#files').setInputFiles('public/samples/Atlas.pdf')
  await expect(page.getByText(/3\/3 sayfa hazır/).first()).toBeVisible({ timeout: 20000 })
  const input = page.getByLabel('Arama', { exact: true })
  const query = 'Kesintiszi çizginin sarı deseni üzerinde merkez halka bulunması'
  await input.fill(query)
  await input.press('Enter')
  for (const history of [false, true]) {
    if (history) {
      await page.reload()
      await page.getByRole('button', { name: 'Geçmiş', exact: true }).click()
      await page.locator('.record button').filter({ hasText: query }).click()
    }
    await expect(page.getByText('Aday kaynak', { exact: true })).toBeVisible()
    await expect(page.getByTestId('crop').first()).toHaveAttribute('data-page', '3')
    const match = page.locator('.matchNote')
    await expect(match).toContainText('Kısmi eşleşme')
    await expect(match).toContainText('kesintisiz')
    await expect(match).not.toContainText('sarı')
    expect(await match.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  }
})

test('Geçmiş, üç arama türünü ve ilgili kaynak sayfasını geri getirir', async ({ page }) => {
  await page.goto('/')
  await page.locator('#files').setInputFiles('public/samples/Atlas.pdf')
  await expect(page.getByText(/3\/3 sayfa hazır/)).toBeVisible({ timeout: 20000 })
  const input = page.getByLabel('Arama', { exact: true })
  const modes = [claudeEnabled ? 'Şıkkı açıkla' : 'Şıkkı ara', 'Notlarımda bul', 'Notlarıma sor']
  const query = 'Merkez halka petrol yeşilidir'
  for (const mode of modes) {
    await page.getByRole('button', { name: mode, exact: true }).click()
    await input.fill('  ' + query + '  ')
    await input.press('Enter')
    await expect(page.getByTestId('crop').first()).toHaveAttribute('data-page', '3')
    if (mode === modes[0]) {
      await page.getByRole('button', { name: 'Yanlışlarıma ekle' }).click()
      await expect(page.getByRole('button', { name: 'Kaydedildi', exact: true })).toBeDisabled()
    }
  }
  await page.reload()
  for (const mode of modes.toReversed()) {
    await page.getByRole('button', { name: 'Geçmiş', exact: true }).click()
    await page.locator('.record button').filter({ hasText: mode }).click()
    await expect(input).toHaveValue(query)
    await expect(page.getByRole('button', { name: mode, exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await expect(page.getByTestId('crop').first()).toHaveAttribute('data-page', '3')
  }
})
