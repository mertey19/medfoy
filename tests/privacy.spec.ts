import { test, expect } from '@playwright/test'
import { claudeEnabled } from '../lib/features'
test('Yerel ağ sınırı, iptal ve seçili metin', async ({ page, context }) => {
  const calls: { path: string; body: string }[] = []
  const other: string[] = []
  context.on('request', (r) => {
    const u = new URL(r.url())
    if (!['127.0.0.1', 'localhost'].includes(u.hostname) && u.protocol.startsWith('http'))
      other.push(u.origin)
    if (r.method() !== 'GET' || u.search.includes('Atlas') || r.url().includes('Merkez'))
      calls.push({ path: u.pathname, body: r.postData() ?? '' })
  })
  await page.goto('/')
  await page.locator('#files').setInputFiles('public/samples/Atlas.pdf')
  await expect(page.getByText(/3\/3 sayfa hazır/)).toBeVisible({ timeout: 15000 })
  await page.getByLabel('Arama', { exact: true }).fill('Merkez halka')
  await page.getByRole('button', { name: 'Kaynağı bul', exact: true }).click()
  await expect(page.getByTestId('crop').first().locator('canvas')).toBeVisible()
  if (!claudeEnabled) {
    await expect(page.getByText(/Claude|Gönderilecek içeriği gör/)).toHaveCount(0)
    await page.getByText('Notlarıma sor').click()
    await expect(page.getByText(/Claude/)).toHaveCount(0)
    expect(calls).toEqual([])
    expect(other).toEqual([])
    return
  }
  await page.getByText('Claude ile açıkla').click()
  await page.getByText('Görsel kesitini ekle').click()
  const img = page.getByAltText('Gönderilecek kesit')
  await expect(img).toBeVisible()
  await page.getByRole('button', { name: 'İptal' }).click()
  expect(calls).toEqual([])
  expect(other).toEqual([])
  await page.getByText('Claude ile açıkla').click()
  await page.getByText('Görsel kesitini ekle').click()
  await expect(img).toBeVisible()
  const shown = (await img.getAttribute('src'))!.split(',')[1]
  const req = page.waitForRequest('**/api/explain')
  await page.getByText('Onayla ve gönder').click()
  const data = (await req).postDataJSON()
  expect(data).toEqual({
    question: 'Merkez halka',
    stem: '',
    hint: false,
    mode: 'option',
    evidence: [{ id: 'e_1', text: 'Atlas kesitinde merkez halka petrol yeşilidir.', image: shown }],
  })
  await expect(page.getByText(/yapılandırılmamış/)).toBeVisible({ timeout: 15000 })
  expect(calls).toHaveLength(1)
  await page.getByRole('button', { name: 'İptal' }).click()
  await expect(page.getByTestId('crop').locator('canvas')).toBeVisible()
})
test('Üretim kabuğu çevrimdışı açılır, kaynak arar ve OCR yapar', async ({ context, page }) => {
  test.skip(!process.env.PROD, 'Üretim sunucusunda çalıştırın')
  await page.goto('/')
  await page.locator('#files').setInputFiles('public/samples/Atlas.pdf')
  await expect(page.getByText(/3\/3 sayfa hazır/)).toBeVisible({ timeout: 15000 })
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, {
    timeout: 20000,
  })
  const cached = await page.evaluate(async () => {
    const c = await caches.open((await caches.keys()).find((k) => k.startsWith('medfoy-shell'))!)
    return (await c.keys()).map((r) => r.url)
  })
  expect(cached.some((x) => new URL(x).pathname.startsWith('/api/'))).toBeFalsy()
  const url = page.url()
  await page.close()
  await context.setOffline(true)
  const next = await context.newPage()
  await next.goto(url)
  await expect(next.getByText(/3\/3 sayfa hazır/)).toBeVisible()
  const chunk = cached.find((file) => file.includes('/_next/static/chunks/app/page-'))
  expect(chunk).toBeDefined()
  const offline = await next.evaluate(async (file) => {
    const path = new URL(file).pathname
    const deploy = document.documentElement.dataset.dplId ?? 'dpl_medfoy_test'
    const canLoad = async (query: string) =>
      fetch(path + query, { cache: 'no-store' }).then(
        (r) => r.ok,
        () => false,
      )
    return [await canLoad('?dpl=' + deploy), await canLoad('?dpl=' + deploy + '&extra=1')]
  }, chunk!)
  expect(offline).toEqual([true, false])
  await next.getByText('Notlarımda bul').click()
  await next.getByLabel('Arama', { exact: true }).fill('petrol yeşilidir')
  await next.getByRole('button', { name: 'Kaynağı bul', exact: true }).click()
  await expect(next.getByTestId('crop').locator('canvas')).toBeVisible()
  await next.getByText('Sayfada göster').click()
  await expect(next.getByTestId('full').locator('canvas')).toBeVisible()
  await next.getByLabel('Okuyucuyu kapat').click()
  await next.getByText(claudeEnabled ? 'Şıkkı açıkla' : 'Şıkkı ara').click()
  await next.locator('#files').setInputFiles('tmp/pdfs/scan.jpg')
  await expect(next.getByText(/1\/1 sayfa hazır/)).toBeVisible({ timeout: 20000 })
})
