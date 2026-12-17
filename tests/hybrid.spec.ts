import { expect, test, type Page } from '@playwright/test'
import { scanService } from '../lib/features'
import { isScanOrigin } from '../supabase/functions/_shared/origins'

async function openScan(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Bulutta tara', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('Supabase')
  await expect(dialog).toContainText('200 MB')
  await expect(dialog).toContainText('100 görsel sayfa')
  await expect(dialog).toContainText('32 MB')
  await expect(dialog).toContainText('6 saat')
}

async function choose(page: Page, path: string) {
  const picker = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'PDF seç ve gönder' }).click()
  await (await picker).setFiles(path)
}

test.describe('Hibrit tarama', () => {
  test.skip(
    !isScanOrigin(new URL(process.env.MEDFOY_URL ?? 'http://127.0.0.1:3100').origin),
    'Yetkili tarama kökeni gerekli',
  )

  test('Yalnızca cihazda tara seçimi dışarıya istek göndermez', async ({ page }) => {
    const requests: string[] = []
    page.context().on('request', (req) => {
      if (req.url().startsWith(scanService)) requests.push(req.url())
    })
    await openScan(page)
    const picker = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: 'Yalnızca cihazda tara' }).click()
    await (await picker).setFiles('public/samples/Atlas.pdf')
    await expect(page.getByText(/PDF’nin tamamı cihazda/)).toBeVisible()
    expect(requests).toEqual([])
  })

  test('Kota sunucusuna erişilemiyorsa ilk ve son sayfa cihazda aranır', async ({ page }) => {
    const remote: string[] = []
    await page.context().route(scanService + '/**', async (route) => {
      remote.push(new URL(route.request().url()).pathname.split('/').at(-1)!)
      await route.abort('internetdisconnected')
    })
    await openScan(page)
    await choose(page, 'tmp/pdfs/many.pdf')
    await expect(page.getByText(/500\/500 sayfa hazır/)).toBeVisible({ timeout: 40000 })
    await expect(page.locator('.file').filter({ hasText: 'many.pdf' })).toContainText('Cihazda')
    expect(remote).toEqual(['reserve'])
    for (const id of [1, 500]) {
      await page
        .getByLabel('Arama', { exact: true })
        .fill('Numune seti ' + String(id).padStart(4, '0'))
      await page.getByRole('button', { name: 'Kaynağı bul', exact: true }).click()
      await expect(
        page.locator('[data-testid="crop"][data-page="' + id + '"] canvas').first(),
      ).toBeVisible()
    }
  })
  test('Telefon, tablet ve masaüstünde aktarım onayı taşmaz', async ({ page }) => {
    await openScan(page)
    for (const [width, height] of [
      [320, 568],
      [390, 844],
      [820, 1180],
      [1440, 900],
    ]) {
      await page.setViewportSize({ width, height })
      expect(
        await page.getByRole('dialog').evaluate((el) => el.scrollWidth - el.clientWidth),
      ).toBeLessThanOrEqual(1)
      const choose = page.getByRole('button', { name: 'PDF seç ve gönder' })
      await choose.scrollIntoViewIfNeeded()
      await expect(choose).toBeInViewport({ ratio: 1 })
    }
  })
  test('Büyük PDF için kota denetimi yapılamazsa içerik göndermeden cihazda bitirir', async ({
    page,
  }) => {
    test.skip(process.env.MEDFOY_BIG_SCAN !== '1', 'python scripts/hybrid_fixture.py gerekli')
    const requests: string[] = []
    await page.context().route(scanService + '/**', async (route) => {
      requests.push(route.request().url())
      await route.abort('internetdisconnected')
    })
    await openScan(page)
    await choose(page, 'tmp/pdfs/hybrid-175.pdf')
    await expect(page.getByText('10/10 sayfa hazır').first()).toBeVisible({ timeout: 75000 })
    await expect(page.locator('.file').filter({ hasText: 'hybrid-175.pdf' })).toContainText(
      'Cihazda',
    )
    expect(requests).toEqual([scanService + '/reserve'])
    await page.getByLabel('Arama', { exact: true }).fill('KOBALT 110')
    await page.getByRole('button', { name: 'Kaynağı bul', exact: true }).click()
    await expect(page.locator('[data-testid="crop"][data-page="10"] canvas').first()).toBeVisible({
      timeout: 10000,
    })
  })
  test.describe('Gerçek Supabase projesi', () => {
    test.skip(
      process.env.MEDFOY_REAL_SCAN !== '1',
      'Yalnızca açıkça seçildiğinde ücretsiz bulut bütçesini kullanır',
    )
    for (const fixture of [
      {
        name: '175 MB PDF',
        file: 'hybrid-175',
        enabled: process.env.MEDFOY_BIG_SCAN,
        total: 10,
        groups: 1,
        offset: 100,
      },
      {
        name: '100 sayfalık büyük PDF',
        file: 'hybrid-100',
        enabled: process.env.MEDFOY_100_LARGE,
        total: 100,
        groups: 5,
        offset: 100,
      },
      {
        name: '100 görsel sayfa',
        file: 'scan-100',
        enabled: process.env.MEDFOY_100_SCAN,
        total: 100,
        groups: 5,
        offset: 300,
      },
    ])
      test(
        fixture.name + ' sekme kapalıyken taranır ve son sayfadaki resimden aranır',
        async ({ page, context, request, baseURL }) => {
          test.skip(fixture.enabled !== '1', 'Büyük PDF ile canlı OCR testi ayrıca etkinleştirilir')
          test.setTimeout(200_000)
          const uploads: number[] = []
          let token = ''
          let starts = 0
          let reservations = 0
          const partNumbers: number[] = []
          context.on('request', (req) => {
            if (req.method() !== 'POST') return
            if (req.url() === scanService + '/reserve') reservations++
            if (req.url() === scanService + '/start') starts++
            if (req.url() === scanService + '/frames') {
              partNumbers.push(Number(req.headers()['x-part'] ?? 1))
              uploads.push(Number(req.headers()['x-size']))
              token = req.headers()['x-scan']
            }
          })
          await page.setViewportSize({ width: 390, height: 844 })
          await openScan(page)
          await page.route(scanService + '/status', async (route) => {
            await page.waitForEvent('close').catch(() => {})
            await route.abort().catch(() => {})
          })
          const begin = Date.now()
          await choose(page, 'tmp/pdfs/' + fixture.file + '.pdf')
          await expect(page.getByText(/Aktarım tamamlandı/).first()).toBeVisible({
            timeout: 60_000,
          })
          await page.close()
          const closed = Date.now()
          expect(uploads).toHaveLength(fixture.groups)
          expect(reservations).toBe(1)
          expect(partNumbers).toEqual(Array.from({ length: fixture.groups }, (_, i) => i + 1))
          const sent = uploads.reduce((sum, size) => sum + size, 0)
          expect(sent).toBeGreaterThan(0)
          expect(sent).toBeLessThanOrEqual(32_000_000)
          expect(Boolean(token)).toBeTruthy()
          // While there are no tabs, read the encrypted result once using the job
          // capability. The second allowed read belongs to the returning browser.
          const headers = { Origin: new URL(baseURL!).origin, 'x-scan': token }
          try {
            await expect
              .poll(
                async () => {
                  const res = await request.post(scanService + '/status', { headers })
                  const code = res.status()
                  await res.dispose()
                  return code
                },
                { timeout: 110_000, intervals: [1500, 2500, 4000] },
              )
              .toBe(200)
            const ready = Date.now()
            const next = await context.newPage()
            await next.setViewportSize({ width: 390, height: 844 })
            await next.goto('/')
            await expect(next.getByText(/Görseller bulutta tarandı/).first()).toBeVisible({
              timeout: 25_000,
            })
            await expect(
              next.getByText(fixture.total + '/' + fixture.total + ' sayfa hazır').first(),
            ).toBeVisible()
            const report = await next.evaluate(async (offset) => {
              const db = await new Promise<IDBDatabase>((resolve, reject) => {
                const req = indexedDB.open('medfoy-1')
                req.onsuccess = () => resolve(req.result)
                req.onerror = () => reject(req.error)
              })
              try {
                const read = (table: string) =>
                  new Promise<unknown[]>((resolve, reject) => {
                    const req = db.transaction(table).objectStore(table).getAll()
                    req.onsuccess = () => resolve(req.result)
                    req.onerror = () => reject(req.error)
                  })
                const notes = (await read('notes')) as { size: number }[]
                const pages = (await read('pages')) as {
                  pageNumber: number
                  blocks: { original: string; confidence: number | null }[]
                }[]
                return {
                  size: notes[0].size,
                  pages: pages.length,
                  marked: pages.filter((p) =>
                    p.blocks.some(
                      (b) =>
                        b.confidence !== null &&
                        b.original.includes('KOBALT ' + (offset + p.pageNumber)),
                    ),
                  ).length,
                  native: pages.filter((p) =>
                    p.blocks.some((b) => b.confidence === null && b.original.includes('Sentetik')),
                  ).length,
                }
              } finally {
                db.close()
              }
            }, fixture.offset)
            console.log({
              ...report,
              sent,
              prepareMs: closed - begin,
              closedMs: ready - closed,
              restoreMs: Date.now() - ready,
            })
            if (fixture.file !== 'scan-100') expect(report.size).toBeGreaterThan(175_000_000)
            else expect(report.size).toBeLessThan(32_000_000)
            expect(report).toMatchObject({
              pages: fixture.total,
              marked: fixture.total,
              native: fixture.file === 'scan-100' ? 0 : fixture.total,
            })
            await next
              .getByLabel('Arama', { exact: true })
              .fill('KOBALT ' + (fixture.offset + fixture.total))
            await next.getByRole('button', { name: 'Kaynağı bul', exact: true }).click()
            await expect(
              next
                .locator('[data-testid="crop"][data-page="' + fixture.total + '"] canvas')
                .first(),
            ).toBeVisible({ timeout: 15000 })
            expect(starts).toBe(0)
            expect(reservations).toBe(1)
            expect(uploads).toHaveLength(fixture.groups)
          } finally {
            await request.post(scanService + '/cancel', { headers })
          }
        },
      )
    test('Ekran kilidinde kesilen sorguyu uyanınca tekrarlar, büyük PDF’yi yeniden göndermez', async ({
      page,
    }) => {
      test.skip(
        process.env.MEDFOY_BIG_SCAN !== '1',
        'Büyük PDF ile canlı OCR testi ayrıca etkinleştirilir',
      )
      await page.setViewportSize({ width: 390, height: 844 })
      await openScan(page)
      const session = await page.context().newCDPSession(page)
      let uploads = 0
      let checks = 0
      page.context().on('request', (req) => {
        if (req.method() === 'POST' && req.url() === scanService + '/frames') uploads++
      })
      await page.route(scanService + '/status', async (route) => {
        if (++checks > 1) return route.continue()
        // Sleep across the old 150 s client timeout, and lose the in-flight poll.
        // Keep server time and actual OCR unmodified.
        await page.clock.setFixedTime(Date.now() + 10 * 60_000)
        await session.send('Page.setWebLifecycleState', { state: 'frozen' })
        try {
          await route.abort('internetdisconnected')
          await new Promise((resolve) => setTimeout(resolve, 5000))
        } finally {
          await session.send('Page.setWebLifecycleState', { state: 'active' })
        }
      })
      await choose(page, 'tmp/pdfs/hybrid-175.pdf')
      await expect(page.getByText(/Görseller bulutta tarandı/).first()).toBeVisible({
        timeout: 75_000,
      })
      await expect(page.getByText('10/10 sayfa hazır').first()).toBeVisible()
      expect(uploads).toBe(1)
      expect(checks).toBeGreaterThan(1)
      await session.detach()
    })
    test('Sekme kapandıktan sonra 500 sayfayı geri alır, PDF’yi tekrar göndermez', async ({
      page,
      context,
    }) => {
      const posts: string[] = []
      context.on('request', (r) => {
        if (r.method() === 'POST' && r.url().startsWith(scanService))
          posts.push(new URL(r.url()).pathname.split('/').at(-1)!)
      })
      await page.setViewportSize({ width: 390, height: 844 })
      await openScan(page)
      // Keep the first tab from reading the result even if the job completes immediately.
      await page.route(scanService + '/status', async (route) => {
        await page.waitForEvent('close').catch(() => {})
        await route.abort().catch(() => {})
      })
      await choose(page, 'tmp/pdfs/many.pdf')
      await expect(page.getByText(/Bulutta taranıyor/).last()).toBeVisible({ timeout: 30000 })
      await page.close()
      const next = await context.newPage()
      await next.goto('/')
      await expect(next.getByText(/Bulutta tarandı, PDF cihazda/)).toBeVisible({ timeout: 40000 })
      await expect(next.getByText('500/500 sayfa hazır')).toBeVisible()
      await next.getByLabel('Arama', { exact: true }).fill('Numune seti 0500')
      await next.getByRole('button', { name: 'Kaynağı bul', exact: true }).click()
      await expect(
        next.locator('[data-testid="crop"][data-page="500"] canvas').first(),
      ).toBeVisible()
      expect(posts.filter((x) => x === 'start')).toHaveLength(1)
      expect(posts.filter((x) => x === 'reserve')).toHaveLength(1)
      await expect.poll(() => posts.includes('cancel')).toBeTruthy()
    })
    test('Karma PDF’de görseller cihazda taranır', async ({ page }) => {
      await openScan(page)
      await choose(page, 'tmp/pdfs/lab.pdf')
      await expect(page.getByText(/Metin bulutta, görseller cihazda tarandı/)).toBeVisible({
        timeout: 40000,
      })
      await expect(page.getByText('12/12 sayfa hazır')).toBeVisible()
    })
    test('Üç eşzamanlı rezervasyonun üstünde PDF aktarımı başlamaz', async ({
      page,
      request,
      baseURL,
    }) => {
      const headers = { Origin: new URL(baseURL!).origin, 'x-size': '1000' }
      const ids: string[] = []
      const sent: string[] = []
      try {
        const reservations = await Promise.all(
          Array.from({ length: 4 }, () => request.post(scanService + '/reserve', { headers })),
        )
        for (const response of reservations)
          if (response.status() === 201) ids.push((await response.json()).token)
        expect(reservations.map((x) => x.status()).sort()).toEqual([201, 201, 201, 429])
        page.context().on('request', (r) => {
          if (r.url().startsWith(scanService)) sent.push(r.url())
        })
        await openScan(page)
        await choose(page, 'public/samples/Atlas.pdf')
        await expect(page.getByText(/Cihazda tamamlandı/)).toBeVisible({ timeout: 30000 })
        await expect(page.getByText('3/3 sayfa hazır')).toBeVisible()
        expect(sent).toEqual([scanService + '/reserve'])
      } finally {
        await Promise.all(
          ids.map((token) =>
            request.post(scanService + '/cancel', { headers: { ...headers, 'x-scan': token } }),
          ),
        )
      }
    })
  })
})
