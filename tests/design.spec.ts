import { expect, test, type Page } from '@playwright/test'
import sharp from 'sharp'
import { btn } from './flows'
import { classroomEnabled } from '../lib/features'

async function fits(page: Page) {
  await page.evaluate(() => document.fonts.ready)
  const clipped = await page
    .locator(
      'main, .composerHead, .tabs, .toolText, .workTitle, .readerTools button, .toolbar, .startActions, nav, .sideContent',
    )
    .evaluateAll((list) =>
      list
        .filter((el) => el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1)
        .map((el) => el.className + ' ' + el.textContent?.slice(0, 25)),
    )
  expect(clipped).toEqual([])
}

test('İlk açılış · arama, dosya ekleme ve örnek arşiv', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('Kütüphaneni oluştur')).toBeVisible()
  const desk = page.locator('.deskArt')
  const illustration = await desk.evaluate(async (el) => {
    const img = new Image()
    img.src = getComputedStyle(el).backgroundImage.split('"')[1]
    await img.decode()
    return img.naturalWidth
  })
  expect(illustration).toBeGreaterThan(600)
  for (const [width, height] of [
    [1440, 940],
    [1280, 720],
    [1024, 768],
    [820, 1180],
    [768, 1024],
    [390, 844],
    [375, 812],
    [375, 667],
    [360, 760],
    [360, 640],
    [360, 780],
    [320, 640],
    [320, 568],
  ]) {
    await page.setViewportSize({ width, height })
    await fits(page)
    await expect(page.getByLabel('Arama', { exact: true })).toBeInViewport({ ratio: 1 })
    await expect(page.locator('.startActions button').first()).toBeInViewport({ ratio: 1 })
    await expect(btn(page, 'Örnek kütüphaneyi dene')).toBeInViewport({ ratio: 1 })
    if (width <= 390) await expect(btn(page, 'Yedekleme ayarları')).toBeInViewport({ ratio: 1 })
  }
  await btn(page, 'Örnek kütüphaneyi dene').click()
  await expect(page.getByText(/3\/3 sayfa hazır/).first()).toBeVisible({ timeout: 20000 })
})
test('Gece teması · yeniden açma, araçlar ve özgün PDF', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('Kütüphaneni oluştur')).toBeVisible()
  await btn(page, 'Koyu tema').click()
  await page.reload()
  await expect(btn(page, 'Açık tema')).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'night')
  await btn(page, 'Örnek kütüphaneyi dene').click()
  await expect(page.getByText(/3\/3 sayfa hazır/).first()).toBeVisible({ timeout: 20000 })
  await btn(page, 'Kaynağı bul').click()
  await btn(page, 'Sayfada göster').click()
  const cut = page.locator('.reader .paper')
  await expect(cut.locator('canvas')).toBeVisible()
  async function capture() {
    const { data, info } = await sharp(await cut.screenshot())
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })
    const pixels = await cut.locator('canvas').evaluate(async (canvas: HTMLCanvasElement) => {
      const raw = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
      return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', raw.data)))
    })
    return {
      data,
      pixels,
      width: info.width,
      height: info.height,
      highlight: await cut.locator('.highlight').first().boundingBox(),
    }
  }
  const { data: night, ...nightPage } = await capture()
  await btn(page, 'Açık tema').click()
  const { data: day, ...dayPage } = await capture()
  expect(dayPage).toEqual(nightPage)
  // Edge can round a resampled colour channel by one step at fractional zoom.
  let delta = 0
  for (let i = 0; i < day.length; i++) delta = Math.max(delta, Math.abs(day[i] - night[i]))
  console.log('Temalar arası en büyük kanal farkı', delta)
  expect(delta).toBeLessThanOrEqual(1)
  await btn(page, 'Sonraki araçlar').click()
  await expect(page.locator('.reader').getByRole('button', { name: 'Ders kaydı' })).toBeInViewport({
    ratio: 0.99,
  })
  await btn(page, 'Önceki araçlar').click()
  await expect(btn(page, 'Önceki araçlar')).toBeDisabled()
  for (const width of [1440, 1366, 1280, 1221, 1100, 960, 820, 760, 430, 390, 380, 360, 320]) {
    await page.setViewportSize({ width, height: 900 })
    await fits(page)
  }
  await expect(btn(page, 'Okuyucuyu kapat')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.locator('.reader')).toHaveCount(0)
  await expect(page.getByLabel('Arama', { exact: true })).toHaveValue(/Merkez halka/)
})
test('Menü odağı, daraltma ve telefondaki alt menü', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('Kütüphaneni oluştur')).toBeVisible()
  const menu = btn(page, 'Kütüphane menüsü')
  await menu.click()
  await expect(menu).toHaveAttribute('aria-expanded', 'false')
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.locator('.dock button')).toHaveCount(classroomEnabled ? 4 : 3)
  await menu.click()
  await expect(btn(page, 'Menüyü kapat')).toBeFocused()
  await expect(page.locator('.body')).toHaveAttribute('inert', '')
  await page.keyboard.press('Escape')
  await expect(menu).toBeFocused()
  await btn(page, 'Kütüphane').click()
  await expect(page.getByRole('heading', { name: 'Tüm notlarım' })).toBeVisible()
  await fits(page)
  await btn(page, 'Tekrar · Yanlışlarım').click()
  await expect(btn(page, 'Final planı')).toBeVisible()
  await btn(page, 'Final planı').click()
  await expect(page.getByRole('heading', { name: 'Final kurtarma planı' })).toBeVisible()
  await fits(page)
  await btn(page, 'Geri').click()
  await btn(page, 'Soru çöz').click()
  await btn(page, 'Yedekleme ayarları').click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await btn(page, 'Kapat').click()
  await page.keyboard.press('Control+k')
  await expect(page.getByLabel('Arama', { exact: true })).toBeFocused()
})
