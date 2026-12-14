import { test, expect, type Page } from '@playwright/test'
import { writeFileSync, mkdirSync } from 'node:fs'
import os from 'node:os'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { Note } from '../lib/types'
test.skip(!process.env.BENCH, 'npm run bench')
test.setTimeout(400000)
async function monitor(page: Page) {
  const browser = page.context().browser()!
  const session = await browser.newBrowserCDPSession()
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
  return {
    async stats() {
      return {
        browser: browser.version(),
        cpu: os.cpus()[0].model,
        ram: os.totalmem(),
        baselineMiB: baseline || null,
        peakMiB: peak || null,
        ...(await page.evaluate(() => Reflect.get(window, 'stats'))),
      }
    },
    async stop() {
      clearInterval(timer)
      await session.detach()
    },
  }
}
async function readings(page: Page, file: string, total: number) {
  await page.goto('/')
  await page.getByLabel('Arama', { exact: true }).waitFor()
  await page.waitForTimeout(600)
  const sample = await monitor(page)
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
    const res = { file, searched, first, full, ...(await sample.stats()) }
    console.log(res)
    mkdirSync('tmp/metrics', { recursive: true })
    writeFileSync('tmp/metrics/' + file + '.json', JSON.stringify(res, null, 2))
  } finally {
    await sample.stop()
  }
}

for (const [group, files] of Object.entries({
  text: ['many', 'edition0', 'edition1'],
  mixed: ['stress', 'many', 'lab'],
})) {
  test('Üç PDF · ' + group, async ({ page }, info) => {
    await page.goto('/')
    await expect(page.getByText('Kütüphaneni oluştur')).toBeVisible()
    if (process.env.PROD) await page.waitForFunction(() => !!navigator.serviceWorker.controller)
    await page.waitForTimeout(500)
    const db = await page.evaluateHandle(
      () =>
        new Promise<IDBDatabase>((resolve, reject) => {
          const open = indexedDB.open('medfoy-1')
          open.onsuccess = () => resolve(open.result)
          open.onerror = () => reject(open.error)
        }),
    )
    const sample = await monitor(page)
    const timings: Record<string, { saved: number; first?: number; full?: number }> = {}
    const start = Date.now()
    try {
      await page.locator('#files').setInputFiles(files.map((file) => 'tmp/pdfs/' + file + '.pdf'))
      for (;;) {
        const notes = await db.evaluate(
          (connection) =>
            new Promise<Note[]>((resolve, reject) => {
              const request = connection.transaction('notes').objectStore('notes').getAll()
              request.onsuccess = () => resolve(request.result)
              request.onerror = () => reject(request.error)
            }),
        )
        const elapsed = Date.now() - start
        for (const note of notes) {
          if (note.state === 'error') throw Error(note.name + ' ' + JSON.stringify(note.failures))
          const times = (timings[note.name] ??= { saved: elapsed })
          if (note.ready) times.first ??= elapsed
          if (note.state === 'ready') times.full ??= elapsed
        }
        if (
          notes.length === files.length &&
          notes.every((n) => n.state === 'ready' && n.total === n.ready)
        )
          break
        await page.waitForTimeout(40)
      }
      const res = { group, full: Date.now() - start, timings, ...(await sample.stats()) }
      console.log(res)
      mkdirSync('tmp/metrics', { recursive: true })
      writeFileSync(
        'tmp/metrics/batch-' + group + '-' + info.repeatEachIndex + '.json',
        JSON.stringify(res, null, 2),
      )
    } finally {
      await sample.stop()
      await db.evaluate((connection) => connection.close())
    }
  })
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
