import { test, expect } from '@playwright/test'
import { gold } from './gold'
import type { Note, Hit } from '../lib/types'
import { mkdirSync, writeFileSync } from 'node:fs'
test('Arama kalitesi • bağımsız 40 sorgu', async ({ page }) => {
  await page.goto('/')
  await page.locator('#files').setInputFiles('tmp/pdfs/lab.pdf')
  await expect(page.getByText(/12\/12 sayfa hazır/).first()).toBeVisible({ timeout: 65000 })
  const report = await page.evaluate(async (gold) => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const o = indexedDB.open('medfoy-1')
      o.onsuccess = () => resolve(o.result)
    })
    const notes = await new Promise<Note[]>((resolve) => {
      const r = db.transaction('notes').objectStore('notes').getAll()
      r.onsuccess = () => resolve(r.result)
    })
    const worker = new Worker('/runtime/search.js', { type: 'module' })
    const rows = []
    for (const [query, number, x, y, visual] of gold) {
      const hits = await new Promise<Hit[]>((resolve, reject) => {
        worker.onmessage = (e) => (e.data.hits ? resolve(e.data.hits) : reject(Error(e.data.error)))
        worker.postMessage({ notes, query, stem: number === 4 ? 'Hangisi yanlıştır?' : '' })
      })
      const top = hits.slice(0, 3).map((h) => h.block),
        right = top.find((b) => b.pageNumber === number),
        r = right?.rects[0]
      rows.push({
        query,
        number,
        page: number ? !!right : !top.length,
        region: !!r && Math.abs(r.x - x) < 0.05 && Math.abs(r.y - y) < 0.057,
        visual: !!visual,
        top: top.map((b) => [b.pageNumber, b.text, b.rects[0]]),
      })
    }
    worker.terminate()
    return rows
  }, gold)
  const positives = report.filter((r) => r.number),
    visual = report.filter((r) => r.visual)
  const score = {
    all: positives.length,
    pages: positives.filter((r) => r.page).length,
    regions: positives.filter((r) => r.region).length,
    visual: visual.length,
    visualPages: visual.filter((r) => r.page).length,
    visualRegions: visual.filter((r) => r.region).length,
    absent: report.length - positives.length,
    falseSource: report.filter((r) => !r.number && !r.page).length,
  }
  console.log(
    score,
    JSON.stringify(report.filter((r) => !r.page || (r.number && !r.region))).slice(0, 1800),
  )
  mkdirSync('tmp/metrics', { recursive: true })
  writeFileSync('tmp/metrics/quality.json', JSON.stringify({ score, report }, null, 2))
  expect(score.pages / score.all).toBeGreaterThanOrEqual(0.9)
  expect(score.falseSource).toBe(0)
})
