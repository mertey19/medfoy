import { expect, test, type Page } from '@playwright/test'
import { scanService } from '../lib/features'

async function openScan(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Bulutta tara', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('Supabase')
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
    !['https://medfoy.vercel.app', 'http://127.0.0.1:3110'].includes(
      new URL(process.env.MEDFOY_URL ?? 'http://127.0.0.1:3100').origin,
    ),
    'Yetkili tarama kökeni gerekli',
  )

  test('Yalnızca cihazda tara seçimi dışarıya istek göndermez', async ({ page }) => {
    const requests: string[] = []
    page.on('request', (req) => {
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
    await page.route(scanService + '/**', async (route) => {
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
  test.describe('Gerçek Supabase projesi', () => {
    test.skip(
      process.env.MEDFOY_REAL_SCAN !== '1',
      'Yalnızca açıkça seçildiğinde ücretsiz bulut bütçesini kullanır',
    )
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
        page.on('request', (r) => {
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
