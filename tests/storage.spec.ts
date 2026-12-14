import { test, expect, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

async function add(page: Page, file = 'public/samples/Atlas.pdf') {
  await page.goto('/')
  await page.locator('#files').setInputFiles(file)
  await expect(page.getByText(/3\/3 sayfa hazır/).first()).toBeVisible({ timeout: 20000 })
}
async function search(page: Page) {
  await page.getByLabel('Arama', { exact: true }).fill('Merkez halka petrol yeşilidir')
  await page.getByRole('button', { name: 'Kaynağı bul', exact: true }).click()
}
test('Kota reddi var olan veriyi korur', async ({ page }) => {
  await add(page)
  await page.evaluate(() =>
    Object.defineProperty(navigator.storage, 'estimate', {
      value: async () => ({ quota: 2000, usage: 1950 }),
    }),
  )
  await page.locator('#files').setInputFiles('public/samples/Atolye.pdf')
  await expect(page.getByText(/Yeterli alan yok/)).toBeVisible()
  await search(page)
  await expect(page.getByTestId('crop').locator('canvas')).toBeVisible()
})
test('Parçalı Blob yedeği', async ({ page }) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator.storage, 'getDirectory', { value: undefined }),
  )
  await add(page)
  await page.reload()
  await expect(page.getByText(/3\/3 sayfa hazır/)).toBeVisible()
  await search(page)
  await expect(page.getByTestId('crop').locator('canvas')).toBeVisible()
})
test('Durdur, sekmeyi yeniden aç, devam et, yarım dizini kurtar', async ({ page }) => {
  await page.goto('/')
  await page.locator('#files').setInputFiles('tmp/pdfs/many.pdf')
  await page.getByTitle('Duraklat').click({ timeout: 10000 })
  await expect(page.getByText(/Duraklatıldı/)).toBeVisible()
  await page.reload()
  await page.getByTitle('Devam et').click()
  await expect(page.getByText(/[1-9]\d*\/500 sayfa hazır/)).toBeVisible()
  await page.reload()
  await expect(page.getByText(/500\/500 sayfa hazır/)).toBeVisible({ timeout: 40000 })
})
test('Toplu eklemede bir belgeyi duraklatmak diğerlerini engellemez', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('Kütüphaneni oluştur')).toBeVisible()
  await page
    .locator('#files')
    .setInputFiles(['tmp/pdfs/many.pdf', 'tmp/pdfs/edition0.pdf', 'tmp/pdfs/edition1.pdf'])
  const rows = page.locator('.noteList .file')
  const first = rows.filter({ hasText: 'many.pdf' })
  await expect(first.locator('.progress')).toHaveText(/^[1-9]\d*\/500 sayfa hazır$/)
  await first.getByTitle('Duraklat').click()
  await expect(first.getByTitle('Devam et')).toBeVisible()
  const paused = await first.locator('.progress').innerText()
  await expect(rows.locator('strong')).toHaveText(['edition1.pdf', 'edition0.pdf', 'many.pdf'])
  await expect(rows.filter({ hasText: 'edition1.pdf' })).toContainText('401/401 sayfa hazır', {
    timeout: 40000,
  })
  await expect(rows.filter({ hasText: 'edition0.pdf' })).toContainText('400/400 sayfa hazır', {
    timeout: 40000,
  })
  await expect(first.locator('.progress')).toHaveText(paused)
  await page.reload()
  await expect(first.locator('.progress')).toHaveText(paused)
  await first.getByTitle('Devam et').click()
  await expect(first.locator('.progress')).toHaveText('500/500 sayfa hazır', { timeout: 40000 })
  await expect(page.locator('.importStatus')).toHaveCount(0)
})

test('İki sekmede tek kopya saklanır, işlem devralınır ve özgün kaynak açılır', async ({
  page,
  context,
}) => {
  await page.goto('/')
  await expect(page.getByText('Kütüphaneni oluştur')).toBeVisible()
  await page
    .locator('#files')
    .setInputFiles(['tmp/pdfs/many.pdf', 'tmp/pdfs/many.pdf', 'public/samples/Atlas.pdf'])
  await expect(page.getByText(/zaten ekli/)).toBeVisible()
  await expect(page.locator('.noteList .file')).toHaveCount(2)
  const next = await context.newPage()
  await next.goto(page.url())
  await expect(next.getByText(/\/500 sayfa hazır/)).toBeVisible()
  await page.close()
  await expect(next.getByText(/500\/500 sayfa hazır/)).toBeVisible({ timeout: 40000 })
  await expect(next.getByText(/3\/3 sayfa hazır/)).toBeVisible({ timeout: 20000 })
  await expect(next.locator('.noteList .file')).toHaveCount(2)
  await search(next)
  await expect(next.getByTestId('crop').first()).toHaveAttribute('data-page', '3')
  await expect(next.getByTestId('crop').first().locator('canvas')).toBeVisible()
})
test('Aynı içerik, yeni sürüm, silme ve kopan bağlantı', async ({ page }) => {
  await add(page)
  await page.locator('#files').setInputFiles({
    name: 'yeni.pdf',
    mimeType: 'application/pdf',
    buffer: readFileSync('public/samples/Atlas.pdf'),
  })
  await expect(page.getByText(/zaten ekli/)).toBeVisible()
  await search(page)
  await page.getByRole('button', { name: 'Yanlışlarıma ekle' }).click()
  await page.getByLabel('Atlas.pdf işlemleri').click()
  await page.getByText('Yeni sürüm ekle').click()
  await page.locator('#files').setInputFiles({
    name: 'Atlas.pdf',
    mimeType: 'application/pdf',
    buffer: readFileSync('public/samples/Atolye.pdf'),
  })
  await expect(page.getByLabel('Atlas.pdf işlemleri')).toHaveCount(2)
  await page.getByLabel('Atlas.pdf işlemleri').last().click()
  await page.getByRole('button', { name: 'Sil', exact: true }).click()
  await page.getByText('Kalıcı olarak sil').click()
  await expect(page.getByLabel('Atlas.pdf işlemleri')).toHaveCount(1)
  await page
    .getByRole('button', { name: /Yanlışlarım/ })
    .first()
    .click()
  await page.getByText('Merkez halka petrol yeşilidir').click()
  await page.getByLabel('Yanıtım').fill('deneme')
  await page.getByText('Kaynağı aç').click()
  await expect(page.getByText(/özgün sürümü/)).toBeAttached()
  await expect(page.getByTestId('full')).toHaveCount(0)
})
for (const full of [true, false])
  test((full ? 'Tam' : 'Küçük') + ' yedek → boş profil', async ({ page, browser }, testInfo) => {
    await page.addInitScript(() =>
      Object.defineProperty(window, 'showSaveFilePicker', { value: undefined }),
    )
    await add(page)
    await search(page)
    await page.getByRole('button', { name: 'Yanlışlarıma ekle' }).click()
    await page.getByText('Ayarlar ve yedekleme').click()
    const download = page.waitForEvent('download', { timeout: 12000 })
    await page.getByText(full ? 'Tam yedek' : 'Dizin ve geçmiş', { exact: true }).click()
    const path = join(testInfo.outputDir, 'test.mfy')
    await (await download).saveAs(path)
    const clean = await browser.newContext()
    const other = await clean.newPage()
    await other.goto(page.url())
    await other.getByText('Ayarlar ve yedekleme').click()
    await other.getByLabel('Yedek dosyası').setInputFiles(path)
    await expect(other.getByText(/geri yüklendi/)).toBeVisible({ timeout: 20000 })
    await other.getByRole('button', { name: 'Kapat', exact: true }).click()
    if (!full) {
      await expect(other.getByText('Orijinali seç')).toBeVisible()
      await other.locator('#files').setInputFiles('public/samples/Atlas.pdf')
    }
    await expect(other.getByText(/3\/3 sayfa hazır/)).toBeVisible()
    await other
      .getByRole('button', { name: /Yanlışlarım/ })
      .first()
      .click()
    await other.getByText('Merkez halka petrol yeşilidir').click()
    await other.getByLabel('Yanıtım').fill('Çalışma')
    await other.getByText('Kaynağı aç').click()
    await expect(other.getByTestId('crop').locator('canvas')).toBeVisible()
    await clean.close()
  })
test('Dönem / kurul / ders filtresi, başka kapsamda cevabı gizler', async ({ page }) => {
  await add(page)
  await page.locator('#files').setInputFiles('public/samples/Atolye.pdf')
  await expect(page.getByText(/1\/1 sayfa hazır/)).toBeVisible()
  await page.getByLabel('Atolye.pdf işlemleri').click()
  await page.getByLabel('Dosya adı').fill('Çalışma.pdf')
  for (const [i, value] of ['3', 'Kurul 1', 'Doku'].entries())
    await page.locator('dialog .fields input').nth(i).fill(value)
  await page.getByText('Kaydet ve taşı').click()
  await page.getByText('Tüm kütüphane', { exact: true }).click()
  await page.getByText('3 / Kurul 1 / Doku', { exact: true }).click()
  await search(page)
  await expect(page.getByText('Eşleşme bulunamadı')).toBeVisible()
})
test('Görüntü bütçesi aşılırsa sayfa hata ve yeniden deneme sunar', async ({ page }) => {
  await page.goto('/')
  await page.locator('#files').setInputFiles('tmp/pdfs/large-5200.pdf')
  await expect(page.getByText(/0\/1 sayfa hazır · Hata/)).toBeVisible({ timeout: 15000 })
  await page.getByLabel('large-5200.pdf işlemleri').click()
  await expect(page.getByText(/22 megapiksel/)).toBeVisible()
  await page.getByText('Tekrar dene').click()
  await expect(page.getByText(/0\/1 sayfa hazır · Hata/).last()).toBeVisible()
})
