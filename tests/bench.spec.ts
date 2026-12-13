import { test, expect, type Page } from '@playwright/test'
import { writeFileSync, mkdirSync } from 'node:fs'
import os from 'node:os'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
test.skip(!process.env.BENCH, 'npm run bench')
test.setTimeout(400000)
async function readings(page: Page, file: string, total: number) {
  const browser = page.context().browser()!
  const session = await browser.newBrowserCDPSession()
  await page.goto('/')
  await page.getByLabel('Arama', { exact: true }).waitFor()
  await page.waitForTimeout(600)
  await page.evaluate(() => {
    const stats = { maxTask: 0, tasks: 0 }
    Object.assign(window, { stats })
    new PerformanceObserver((list) => {
      for (const item of list.getEntries()) {
        stats.maxTask = Math.max(stats.maxTask, item.duration)
        stats.tasks++
      }
    }).observe({ entryTypes: ['longtask'] })
  })
  let peak = 0,
    measuring = false
  async function memory() {
    if (measuring || process.platform !== 'win32') return
    measuring = true
    try {
      const pids = (await session.send('SystemInfo.getProcessInfo')).processInfo.map((p) => p.id)
      const out = await promisify(execFile)('python', ['scripts/memory.py', ...pids.map(String)], {
        windowsHide: true,
      })
      peak = Math.max(peak, +out.stdout)
    } catch {
    } finally {
      measuring = false
    }
  }
  await memory()
  const baseline = peak
  const timer = setInterval(memory, 220)
  const start = Date.now()
  try {
    await page.locator('#files').setInputFiles('tmp/pdfs/' + file + '.pdf')
    await expect(
      page.getByText(new RegExp('[1-9][0-9]*[ /]*/' + total + ' sayfa hazır')).first(),
    ).toBeVisible({ timeout: 210000 })
    const first = Date.now() - start
    let searched: number | undefined
    if (file === 'stress') {
      await page.getByLabel('Arama', { exact: true }).fill('Sentetik doku alanı Seri 001')
      await page.getByRole('button', { name: 'Kaynağı bul', exact: true }).click()
      await expect(page.locator('[data-testid="crop"][data-page="1"] canvas').first()).toBeVisible({
        timeout: 30000,
      })
      searched = Date.now() - start
      console.log('İlk indeksli sayfa / ekranda ilk kaynak (ms)', first, searched)
      // Search results replace the recent-files section. Keep watching the same
      // import through the library while the rest of the PDF is being indexed.
      await page.getByRole('button', { name: 'Kütüphane', exact: true }).click()
    }
    await expect(
      page.getByText(total + '/' + total + ' sayfa hazır', { exact: false }).first(),
    ).toBeVisible({ timeout: 220000 })
    const full = Date.now() - start
    await page.waitForTimeout(500)
    const frames = await page.evaluate(() => Reflect.get(window, 'stats'))
    const res = {
      file,
      browser: browser.version(),
      cpu: os.cpus()[0].model,
      ram: os.totalmem(),
      searched,
      baselineMiB: baseline,
      peakMiB: peak,
      first,
      full,
      ...frames,
    }
    console.log(res)
    mkdirSync('tmp/metrics', { recursive: true })
    writeFileSync('tmp/metrics/' + file + '.json', JSON.stringify(res, null, 2))
  } finally {
    clearInterval(timer)
    await session.detach()
  }
}
test('stress', async ({ page }) => readings(page, 'stress', 10))
test('compressed', async ({ page }) => readings(page, 'large-4500', 1))
test('500 pages', async ({ page }) => {
  await readings(page, 'many', 500)
  const timings: number[] = []
  for (let i = 0; i <= 30; i++) {
    const n = ((i * 137 + 116) % 500) + 1
    await page
      .getByLabel('Arama', { exact: true })
      .fill('Numune seti ' + String(n).padStart(4, '0'))
    await page.evaluate(() => {
      performance.clearMarks()
      performance.mark('bench-start')
    })
    await page.getByRole('button', { name: 'Kaynağı bul', exact: true }).click()
    await expect(
      page.locator('[data-testid="crop"][data-page="' + n + '"] canvas').first(),
    ).toBeVisible({ timeout: 10000 })
    const measured = await page.evaluate(async () => {
      for (let i = 0; i < 10 && !performance.getEntriesByName('medfoy:cut').length; i++)
        await new Promise((r) => requestAnimationFrame(r))
      return Math.round(
        performance.getEntriesByName('medfoy:cut')[0].startTime -
          performance.getEntriesByName('medfoy:search')[0].startTime,
      )
    })
    if (!i) console.log('cold', measured)
    timings.push(measured)
  }
  console.log(timings, 'p95', timings.slice(1).sort((a, b) => a - b)[28])
  writeFileSync('tmp/metrics/p95.json', JSON.stringify(timings))
})
