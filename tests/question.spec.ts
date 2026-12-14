import { test, expect, type Page } from '@playwright/test'
import { garden, btn, raw } from './flows'
import { claudeEnabled } from '../lib/features'
async function save(p: Page, year: string) {
  await p.locator('.v2:visible').getByLabel('Sınav yılı').fill(year)
  await p.locator('.v2:visible').getByLabel('Sınav kimliği').fill('Ortak 1')
  await p.locator('.v2:visible').getByLabel('Soru numarası').fill('5')
  await btn(p, 'Kaydet ve incele').click()
  await expect(btn(p, 'Yanıtı kaydet')).toBeVisible()
}
test('İki sütun, üç şık, OCR düzeltme, kanıt, ret, harita, geri dönüş', async ({ page: p }) => {
  await garden(p)
  // Reproduce tapping as soon as the dialog opens on a slow phone.
  await p.evaluate(() => {
    const decode = window.createImageBitmap.bind(window)
    const ready = new Promise<void>((resolve) =>
      window.addEventListener('finish-decode', () => resolve(), { once: true }),
    )
    window.createImageBitmap = new Proxy(decode, {
      async apply(target, receiver, args) {
        window.createImageBitmap = decode
        await ready
        return Reflect.apply(target, receiver, args)
      },
    })
  })
  await p.getByLabel('Soru fotoğrafı').setInputFiles('tmp/pdfs/exam.png')
  await expect(btn(p, 'Tüm soruyu oku')).toBeDisabled()
  await p.evaluate(() => window.dispatchEvent(new Event('finish-decode')))
  await btn(p, 'Tüm soruyu oku').click()
  await expect(p.getByLabel('C seçeneği', { exact: true })).toBeVisible({ timeout: 20000 })
  await expect(p.getByLabel('A seçeneği', { exact: true })).toHaveValue(/Bahçede/i)
  await expect(p.getByLabel('B seçeneği', { exact: true })).toHaveValue(/turuncu/i)
  await p.locator('.v2:visible').getByLabel('Soru metnini yapıştır').fill(raw)
  await p.locator('.v2:visible').getByLabel('Çıkmış soru', { exact: true }).check()
  await save(p, '2025')
  await p.locator('.vList').first().click()
  await btn(p, 'Biliyordum').click()
  await p.getByRole('checkbox', { name: 'Yalnız ipucu' }).check()
  await btn(p, 'Yanıtı kaydet').click()
  await expect(p.locator('.v2:visible .proof,.v2:visible .citation')).toHaveCount(0)
  await btn(p, 'İncelemeyi aç').click()
  await expect(p.locator('.proof .citation')).toHaveCount(3)
  await expect(p.getByText(/Notlara göre C/)).toBeVisible()
  await expect(p.locator('.proof').first().locator('p strong')).toHaveCount(0)
  await expect(p.locator('.proof').last()).toContainText(
    'Şıkta “görülmez”, notta “görülür” yazıyor.',
  )
  await btn(p, 'Hangi durumda doğru olurdu?').click()
  await expect(p.locator('ins')).toHaveText('görülür')
  await p
    .locator('.proof')
    .first()
    .getByText(/Kanıtları incele/)
    .click()
  await expect(btn(p, 'Bu şıkkı Claude ile incele')).toHaveCount(Number(claudeEnabled))
  await btn(p, 'Reddet').first().click()
  await p.locator('.proof').last().locator('.citation').first().click()
  await expect(p.locator('.reader canvas')).toBeVisible()
  await p.locator('.reader').getByText('Sınav haritası').click()
  await btn(p, 'Aday').click()
  await btn(p, 'Sayfadakileri onayla').click()
  await btn(p, 'Onaylandı').click()
  await expect(p.getByTestId('eventCount')).toHaveText('1 benzersiz soru')
  await btn(p, 'Geri').click()
  await expect(p.locator('.reader .paper')).toHaveAttribute('data-page', '1')
  await btn(p, 'Okuyucuyu kapat').click()
  await expect(p.getByText(/Yanıtın A/)).toBeVisible()
})
test('PDF arşivi, iki tarama, farklı yıl, canlı filtre ve toplu ret', async ({ page: p }) => {
  await garden(p)
  await btn(p, 'Çıkmış sorular').click()
  await p.getByLabel('Sınav dosyası').setInputFiles('tmp/pdfs/exam.pdf')
  await p.getByRole('button', { name: /Soruyu ayır/ }).click({ timeout: 15000 })
  await expect(p.getByLabel('C seçeneği', { exact: true })).toBeVisible()
  await save(p, '2024')
  for (const year of ['2024', '2025']) {
    await btn(p, 'Soru arşivi').click()
    await btn(p, 'Metinle başla').click()
    await p.locator('.v2:visible').getByLabel('Soru metnini yapıştır').fill(raw)
    await p.locator('.v2:visible').getByLabel('Çıkmış soru', { exact: true }).check()
    await save(p, year)
  }
  await btn(p, 'Puanlamadan kanıtları aç').click()
  await btn(p, 'Sınav haritasına git').click()
  await btn(p, 'Aday').click()
  await btn(p, 'Sayfadakileri onayla').click()
  await btn(p, 'Onaylandı').click()
  await expect(p.getByTestId('eventCount')).toHaveText('2 benzersiz soru')
  await p.getByRole('combobox', { name: 'Yıl', exact: true }).selectOption('2024')
  await expect(p.getByTestId('eventCount')).toHaveText('1 benzersiz soru')
  await btn(p, 'Bu eşleşmeyi reddet').click()
  await expect(p.getByTestId('eventCount')).toHaveText('0 benzersiz soru')
  await p.getByRole('combobox', { name: 'Yıl', exact: true }).selectOption('')
  await expect(p.getByTestId('eventCount')).toHaveText('1 benzersiz soru')
})
