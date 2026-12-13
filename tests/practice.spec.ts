import { expect, test } from '@playwright/test'
import { btn, garden } from './flows'
test('Üç maske, dönüş, süre, tek açma, aynı yanıtı iki kez yazmama', async ({ page: p }) => {
  await garden(p)
  await btn(p, 'Tekrar · Yanlışlarım').click()
  await btn(p, 'Pratik sınav').click()
  await btn(p, 'İstasyon oluştur').click()
  await p.getByRole('spinbutton', { name: 'Sayfa' }).fill('4')
  await btn(p, 'Etiketleri bul').click()
  const checks = p.getByRole('checkbox', { name: 'Kaynaktan onayladım' })
  await expect(checks).toHaveCount(3)
  await p.getByLabel('Alternatifler 1').fill('Deneme')
  for (const box of await checks.all()) await box.check()
  await p.getByLabel('Tur süresi', { exact: false }).fill('100')
  await btn(p, 'Turu başlat').click()
  await expect(p.locator('.mask')).toHaveCount(3)
  await expect(p.locator('.v2:visible')).not.toContainText('Mor halka')
  await p.setViewportSize({ width: 820, height: 1180 })
  await btn(p, 'Yakınlaştır').click()
  await p.setViewportSize({ width: 1180, height: 820 })
  await expect(p.locator('.surface canvas')).toBeVisible()
  const diff = await p
    .locator('.mask')
    .first()
    .evaluate((e) =>
      Math.abs(
        e.getBoundingClientRect().width / e.parentElement!.getBoundingClientRect().width -
          parseFloat((e as HTMLElement).style.width) / 100,
      ),
    )
  expect(diff).toBeLessThan(0.002)
  await p.getByRole('textbox', { name: 'Yanıt', exact: true }).fill('Deneme')
  await btn(p, 'Biliyordum').click()
  await btn(p, 'Yanıtı gönder').click()
  await btn(p, '1. etiketi aç').click()
  await expect(p.locator('.mask')).toHaveCount(2)
  await p.waitForTimeout(1200)
  await p.reload()
  await expect(p.locator('.mask')).toHaveCount(2)
  await expect(p.getByText(/2 \/ 3 · [1-9]\d sn/)).toBeVisible()
  for (const value of ['Yanlış', 'Beyaz yıldız']) {
    await p.getByRole('textbox', { name: 'Yanıt', exact: true }).fill(value)
    await btn(p, 'Biliyordum').click()
    await btn(p, 'Yanıtı gönder').click()
    await expect(p.locator('.confidence button[aria-pressed=true]')).toHaveCount(0)
  }
  await expect(p.getByText('Tur özeti')).toBeVisible()
  await expect(p.getByText(/Deneme \/ Doğru/)).toBeVisible()
  await expect(p.locator('.mask')).toHaveCount(0)
  await btn(p, 'Düzenle ve yeniden çöz').click()
  await p.getByRole('combobox', { name: 'Yanıt biçimi' }).selectOption('point')
  await btn(p, 'Turu başlat').click()
  await expect(p.locator('.mask')).toHaveCount(3)
  // The masks mount before the PDF finishes painting. Aim at the actual rendered target.
  await expect(p.locator('.surface canvas')).toBeVisible()
  const first = p.locator('.mask').first()
  await expect(first).toBeVisible()
  await first.scrollIntoViewIfNeeded()
  const zone = (await first.boundingBox())!
  await p.mouse.click(zone.x + zone.width / 2, zone.y + zone.height / 2)
  await expect(btn(p, '1. alan')).toHaveAttribute('aria-pressed', 'true')
  await btn(p, 'Atla').click()
  await btn(p, 'Yanıtı gönder').click()
  await expect(btn(p, '1. etiketi aç')).toBeVisible()
  await btn(p, '2. alan').click()
  await expect(btn(p, '2. alan')).toHaveAttribute('aria-pressed', 'true')
})
