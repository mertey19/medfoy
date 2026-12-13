import { expect, test } from '@playwright/test'
import { writeFileSync, mkdirSync } from 'node:fs'
type Box = { x: number; y: number; width: number; height: number }
function rotate({ x, y, width, height }: Box): Box {
  return { x: 1 - y - height, y: x, width: height, height: width }
}
function iou(a: Box, b: Box) {
  const intersection =
    Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) *
    Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y))
  return intersection / (a.width * a.height + b.width * b.height - intersection)
}
test.use({ viewport: { width: 1366, height: 902 }, deviceScaleFactor: 1.5 })
test('5 konum × özgün / dönük / CropBox × 3 görünüm', async ({ page }) => {
  const points: [string, number, number, number][] = [
    ['Alfa', 69, 72, 45.59],
    ['Beta', 643, 72, 52.27],
    ['Gama', 69, 438, 65.59],
    ['Delta', 643, 438, 57.81],
    ['Sigma', 367, 251, 67.81],
  ]
  const scores: number[] = []
  await page.goto('/')
  await page.locator('#files').setInputFiles('tmp/pdfs/corners.pdf')
  await expect(page.getByText(/3\/3 sayfa hazır/).first()).toBeVisible({ timeout: 20000 })
  for (const num of [1, 2, 3])
    for (const [word, x, y, width] of points) {
      const cut = num === 3
      // Registered Arial font ascent/descent from ReportLab, independent of PDF.js.
      let box = {
        x: (x - (cut ? 40 : 0)) / (cut ? 720 : 800),
        y: (y - 14.56 - (cut ? 30 : 0)) / (cut ? 440 : 500),
        width: width / (cut ? 720 : 800),
        height: 18.77 / (cut ? 440 : 500),
      }
      if (num === 2) box = rotate(box)
      await page.getByLabel('Arama', { exact: true }).fill(word + num)
      await page.getByRole('button', { name: 'Kaynağı bul', exact: true }).click()
      await page.getByRole('button', { name: 'Sayfada göster' }).click()
      const full = page.getByTestId('full')
      await expect(full).toHaveAttribute('data-page', String(num))
      for (let state = 0; state < 3; state++) {
        if (state === 1) await page.getByLabel('Yakınlaştır', { exact: true }).click()
        if (state === 2) {
          await page.getByLabel('Döndür', { exact: true }).click()
          box = rotate(box)
        }
        await expect(full.locator('canvas')).toBeVisible()
        await expect(full.locator('.highlight').first()).toBeVisible()
        const actual = await full.evaluate((el) => {
          const p = el.querySelector('canvas')!.getBoundingClientRect(),
            r = el.querySelector('.highlight')!.getBoundingClientRect()
          return {
            x: (r.x - p.x) / p.width,
            y: (r.y - p.y) / p.height,
            width: r.width / p.width,
            height: r.height / p.height,
          }
        })
        const ratio = iou(actual, box)
        scores.push(ratio)
        if (ratio < 0.65) console.log(word, num, state, actual, box)
      }
      await page.getByLabel('Okuyucuyu kapat').click()
    }
  const data = {
    count: scores.length,
    min: Math.min(...scores),
    mean: scores.reduce((s, n) => s + n) / scores.length,
  }
  console.log(data)
  mkdirSync('tmp/metrics', { recursive: true })
  writeFileSync('tmp/metrics/iou.json', JSON.stringify(data))
  expect(data.min).toBeGreaterThan(0.85)
})
