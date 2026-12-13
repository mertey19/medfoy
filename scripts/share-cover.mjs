import { chromium } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' })
try {
  const page = await browser.newPage({
    viewport: { width: 1200, height: 627 },
    deviceScaleFactor: 2,
  })
  await page.goto(new URL('./share-cover.html', import.meta.url).href)
  await page.evaluate(async () => {
    await Promise.all(Array.from(document.images, (image) => image.decode()))
    await document.fonts.ready
    if (!Array.from(document.fonts).some((font) => font.status === 'loaded'))
      throw new Error('DM Sans yüklenemedi.')
  })
  const cover = await page.screenshot()
  await sharp(cover)
    .resize(1200, 627)
    .png()
    .toFile(fileURLToPath(new URL('../public/medfoy-linkedin.png', import.meta.url)))
} finally {
  await browser.close()
}
