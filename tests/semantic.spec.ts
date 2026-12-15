import { test, expect, type Page } from '@playwright/test'
import { btn } from './flows'

async function search(page: Page, text: string) {
  const input = page.getByLabel('Arama', { exact: true })
  await input.fill(text)
  await input.press('Enter')
  await expect(btn(page, 'Kaynağı bul')).toBeEnabled({ timeout: 25000 })
}

test('Soru ve konu anlatımı ayrı açılır, ipucu modunda kesit gizlenir', async ({ page }) => {
  await page.goto('/')
  await page.locator('#files').setInputFiles('tmp/pdfs/meaning.pdf')
  await expect(page.getByText(/3\/3 sayfa hazır/)).toBeVisible({ timeout: 20000 })
  await page.getByText('Yalnız ipucu').click()
  await search(page, 'Yıldız haritasındaki mavi çizgiler pusulayı gösterir')
  await expect(page.locator('.sourceChoices')).toHaveCount(0)
  await expect(page.locator('.questionNotice')).toHaveCount(0)
  await btn(page, 'Kaynak kesitini göster').click()
  const crop = page.getByTestId('crop').first()
  for (const width of [1440, 820, 390, 320]) {
    await page.setViewportSize({ width, height: 820 })
    await expect(crop).toHaveAttribute('data-page', '3')
    await expect(page.locator('.questionNotice')).toBeVisible()
    await page.getByRole('button', { name: /Konu anlatımı.*2/ }).click()
    await expect(crop).toHaveAttribute('data-page', '2')
    await expect(page.locator('.questionNotice')).toHaveCount(0)
    expect(
      await page
        .locator('.results,.sourceChoices,.semanticControl,.composeHelp')
        .evaluateAll((elements) =>
          elements.filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.className),
        ),
    ).toEqual([])
    await page.getByRole('button', { name: /Soru sayfası.*3/ }).click()
  }
})

test('İndirme engellenirse notlar için metin araması çalışır', async ({ page, context }) => {
  const attempts: string[] = []
  await context.route('https://huggingface.co/**', (route) => {
    attempts.push(route.request().method())
    return route.abort()
  })
  await page.goto('/')
  await page.locator('#files').setInputFiles('tmp/pdfs/meaning.pdf')
  await expect(page.getByText(/3\/3 sayfa hazır/)).toBeVisible({ timeout: 20000 })
  await btn(page, 'Anlam araması').click()
  expect(attempts).toHaveLength(0)
  await btn(page, 'İndir ve etkinleştir').click()
  await expect(btn(page, 'Yeniden dene')).toBeVisible({ timeout: 25000 })
  expect(attempts.length).toBeGreaterThan(0)
  expect(attempts.every((m) => m === 'GET')).toBe(true)
  await btn(page, 'Kapat').click()
  await search(page, 'Tren istasyonu')
  await expect(page.getByTestId('crop').first()).toHaveAttribute('data-page', '1')
})

test('Gerçek MiniLM, yeni not, çevrimdışı arama, geçmiş ve kaldırma', async ({
  page,
  context,
  baseURL,
}) => {
  test.skip(process.env.MEDFOY_TEXT_MODEL !== '1', 'Gerçek modeli indirmek için isteğe bağlı test')
  test.setTimeout(300000)
  const outbound: string[] = []
  context.on('request', (r) => {
    const url = new URL(r.url())
    if (
      r.method() !== 'GET' ||
      (url.protocol.startsWith('http') && url.origin !== new URL(baseURL!).origin)
    )
      outbound.push(url.hostname + ' ' + r.method())
  })
  await page.goto('/')
  await page.locator('#files').setInputFiles('public/samples/Atlas.pdf')
  await expect(page.getByText(/3\/3 sayfa hazır/)).toBeVisible({ timeout: 20000 })
  await btn(page, 'Anlam araması').click()
  expect(outbound).toEqual([])
  await btn(page, 'İndir ve etkinleştir').click()
  await expect(page.getByRole('dialog').getByRole('status')).toContainText('3 sayfa dizinde', {
    timeout: 185000,
  })
  expect(outbound.length).toBeGreaterThan(0)
  expect(outbound.every((item) => /(^|\.)(huggingface\.co|hf\.co) GET$/.test(item))).toBe(true)
  outbound.length = 0
  await btn(page, 'Aramaya dön').click()
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true))
  await context.setOffline(true)
  await page.reload()
  await page.locator('#files').setInputFiles('tmp/pdfs/meaning.pdf')
  await expect(page.getByText(/3\/3 sayfa hazır/)).toHaveCount(2, { timeout: 20000 })
  await expect
    .poll(
      async () =>
        page.evaluate(async () => {
          const db = await new Promise<IDBDatabase>((resolve) => {
            const req = indexedDB.open('medfoy-1')
            req.onsuccess = () => resolve(req.result)
          })
          const count = await new Promise<number>((resolve) => {
            const req = db.transaction('vectors').objectStore('vectors').count()
            req.onsuccess = () => resolve(req.result)
          })
          db.close()
          return count
        }),
      { timeout: 45000 },
    )
    .toBe(6)
  const query = 'The railway station is opposite the city hall.'
  await search(page, query)
  const crop = page.getByTestId('crop').first()
  await expect(crop).toHaveAttribute('data-page', '1')
  await expect(page.locator('.evidence')).toContainText('meaning.pdf')
  await expect(page.locator('.matchNote')).toContainText('Anlamca benzer')
  await btn(page, 'Geçmiş').click()
  await page.locator('.record button').filter({ hasText: query }).click()
  await expect(crop).toHaveAttribute('data-page', '1')
  await expect(page.locator('.matchNote')).toContainText('Anlamca benzer')
  await search(page, 'Denizaltıların nükleer reaktörleri')
  await expect(page.getByText('Eşleşme bulunamadı')).toBeVisible()
  await page.getByLabel('Arama', { exact: true }).fill('')
  await page.locator('#files').setInputFiles('tmp/pdfs/scan.jpg')
  await expect(page.getByText('1/1 sayfa hazır', { exact: false })).toBeVisible({ timeout: 30000 })
  await search(page, 'Kaktüs defteri')
  await page.getByTitle('Etiketle veya OCR metnini düzelt').click()
  await page
    .getByLabel(/OCR metnini düzelt/)
    .fill('Tren istasyonu belediye binasının karşısındadır.')
  await btn(page, 'Kaydet ve dizini güncelle').click()
  await expect(page.getByText('Dizin güncellendi.')).toBeVisible()
  await expect
    .poll(
      async () =>
        page.evaluate(async () => {
          const db = await new Promise<IDBDatabase>((resolve) => {
            const req = indexedDB.open('medfoy-1')
            req.onsuccess = () => resolve(req.result)
          })
          const note = await new Promise<{ id: string; textRevision?: number } | undefined>(
            (resolve) => {
              const req = db.transaction('notes').objectStore('notes').getAll()
              req.onsuccess = () => resolve(req.result.find((n) => n.name === 'scan.jpg'))
            },
          )
          const vector = await new Promise<unknown>((resolve) => {
            const req = db
              .transaction('vectors')
              .objectStore('vectors')
              .get('text:page:' + note?.id + '.1')
            req.onsuccess = () => resolve(req.result)
          })
          db.close()
          return !!note?.textRevision && !!vector
        }),
      { timeout: 20000 },
    )
    .toBe(true)
  await btn(page, 'Ayarlar ve yedekleme').click()
  await btn(page, 'Kaldır').click()
  await expect(page.getByText('Model kaldırıldı.')).toBeVisible()
  await btn(page, 'Kapat').click()
  await expect(btn(page, 'Anlam araması')).toBeVisible()
  await search(page, query)
  await expect(page.getByText('Eşleşme bulunamadı')).toBeVisible()
  expect(outbound).toEqual([])
})
