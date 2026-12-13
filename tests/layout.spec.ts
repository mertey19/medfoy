import { expect, test } from '@playwright/test'
for (const [name, width, height] of [
  ['desktop', 1440, 940],
  ['tablet', 1024, 768],
  ['phone', 390, 844],
] as const) {
  test(name + ' · Soru, şık, kesit, okuyucu, geri dönüş', async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.goto('/')
    page.on('pageerror', (e) => console.log(e.message.slice(0, 200)))
    await expect(page.getByText('Kütüphaneni oluştur')).toBeVisible()
    await page.screenshot({ path: 'tmp/' + name + '-empty.png' })
    await page.getByText('Örnek kütüphaneyi dene').click()
    await expect(page.getByText(/3\/3 sayfa hazır/).first()).toBeVisible({ timeout: 20000 })
    await page.getByLabel('Soru fotoğrafı').setInputFiles('tmp/pdfs/soru.png')
    const photo = page.locator('.cropper canvas')
    await expect(photo).toBeVisible({ timeout: 10000 })
    const area = (await photo.boundingBox())!
    await page.mouse.move(area.x + area.width * 0.015, area.y + area.height * 0.565)
    await page.mouse.down()
    await page.mouse.move(area.x + area.width * 0.83, area.y + area.height * 0.72, { steps: 8 })
    await page.mouse.up()
    await page.getByRole('button', { name: 'Şıkkı oku' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 20000 })
    const input = page.getByLabel('Arama', { exact: true })
    await expect(input).toHaveValue(/Merkez halka/i, { timeout: 20000 })
    const value = await input.inputValue()
    await page.getByRole('button', { name: 'Kaynağı bul', exact: true }).click()
    await expect(page.getByTestId('crop').first().locator('canvas')).toBeVisible()
    await expect(page.getByTestId('crop').first()).toHaveAttribute('data-page', '3')
    await page.getByText('Sayfada göster').click()
    await expect(page.getByTestId('full').locator('canvas')).toBeVisible()
    await page.screenshot({ path: 'tmp/' + name + '-reader.png' })
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    ).toBeTruthy()
    await page.getByRole('button', { name: 'Okuyucuyu kapat' }).click()
    await expect(input).toHaveValue(value)
    await expect(page.getByLabel('Soru kökü', { exact: true })).toHaveValue(/Atlas/)
    await expect(page.getByTestId('crop').first().locator('canvas')).toBeVisible()
  })
}
