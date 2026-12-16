import { expect, test, type Page } from '@playwright/test'
import { btn } from './flows'

async function find(page: Page, text = 'Güneş saati') {
  const query = page.getByLabel('Arama', { exact: true })
  await query.fill(text)
  await query.press('Enter')
  await expect(btn(page, 'Kaynağı bul')).toBeEnabled({ timeout: 20000 })
}

test('Kısa kod önce anlatımı gösterir, farklı son harf için sonuç üretmez', async ({ page }) => {
  await page.goto('/')
  await page.locator('#files').setInputFiles('tmp/pdfs/kodlar.pdf')
  await expect(page.getByText(/3\/3 sayfa hazır/).first()).toBeVisible({ timeout: 25000 })
  const crop = page.getByTestId('crop').first()
  const ranges = page.getByRole('region', { name: 'Konu aralıkları' })
  for (const [width, query] of [
    [390, 'HNF'],
    [820, 'h.n.f.'],
    [1440, 'HNF-1A'],
  ] as const) {
    await page.setViewportSize({ width, height: 844 })
    await find(page, query)
    await expect(crop).toHaveAttribute('data-page', '2')
    await expect(ranges.getByRole('button', { name: /aralığını aç/ })).toHaveCount(1)
    await expect(btn(page, 'kodlar.pdf, s. 2 aralığını aç')).toBeVisible()
    if (query !== 'HNF-1A') {
      await expect(page.locator('.matchNote strong')).toHaveText('Kısaltma eşleşmesi')
      await expect(page.locator('.matchNote span')).toHaveText('HNF1a')
    }
    await expect(page.locator('.questionNotice')).toHaveCount(0)
    await page.getByRole('button', { name: /Soru sayfası.*3/ }).click()
    await expect(crop).toHaveAttribute('data-page', '3')
    await expect(page.locator('.questionNotice')).toBeVisible()
    await find(page, 'HNF1B')
    await expect(page.getByText('Eşleşme bulunamadı')).toBeVisible()
    await expect(crop).toHaveCount(0)
    await expect(ranges).toHaveCount(0)
  }
})

test('Tüm notlarda konu aralıkları, devam sayfası, okuyucu ve arama kapsamı', async ({ page }) => {
  await page.goto('/')
  await page.locator('#files').setInputFiles(['tmp/pdfs/takvim.pdf', 'tmp/pdfs/bahce.pdf'])
  for (const count of [4, 2])
    await expect(
      page.getByText(count + '/' + count + ' sayfa hazır', { exact: false }).first(),
    ).toBeVisible({ timeout: 25000 })
  await btn(page, 'Notlarımda bul').click()
  await find(page)
  const panel = page.getByRole('region', { name: 'Konu aralıkları' })
  await expect(panel).toBeVisible()
  await expect(panel.getByRole('button', { name: /aralığını aç/ })).toHaveCount(3)
  await expect(btn(page, 'takvim.pdf, s. 1–2 aralığını aç')).toBeVisible()
  await expect(btn(page, 'takvim.pdf, s. 4 aralığını aç')).toBeVisible()
  await expect(btn(page, 'bahce.pdf, s. 1 aralığını aç')).toBeVisible()
  await btn(page, 'takvim.pdf sayfalarını göster').click()
  for (const width of [1440, 820, 390, 320]) {
    await page.setViewportSize({ width, height: 820 })
    const overflow = await panel.evaluate((el) =>
      [el, ...el.querySelectorAll('button,div')].some((x) => x.scrollWidth > x.clientWidth + 1),
    )
    expect(overflow).toBe(false)
    await btn(page, 's. 2 Olası devam').click()
    await expect(
      page
        .getByRole('complementary')
        .or(page.getByRole('dialog'))
        .filter({ hasText: 'takvim.pdf' })
        .locator('input[aria-label="Sayfa"]'),
    ).toHaveValue('2')
    await btn(page, 'Okuyucuyu kapat').click()
  }
  await btn(page, 'takvim.pdf, s. 4 aralığını aç').click()
  await expect(page.locator('.reader input[aria-label="Sayfa"]')).toHaveValue('4')
  await btn(page, 'Okuyucuyu kapat').click()
  await page.locator('button.scope').click()
  await btn(page, 'Belge grubu seç').click()
  await page.getByRole('checkbox', { name: /bahce.pdf/ }).check()
  await btn(page, 'Uygula').click()
  await expect(panel).toHaveCount(0)
  await find(page)
  await expect(panel).toContainText('bahce.pdf')
  await expect(panel).not.toContainText('takvim.pdf')
  await find(page, 'Karanfil saksısının rengi')
  await expect(panel).toHaveCount(0)
  await expect(page.getByText('Eşleşme bulunamadı')).toBeVisible()
})

test('İpucu ve yeni sorgu konu aralıklarını gizler', async ({ page }) => {
  await page.goto('/')
  await page.locator('#files').setInputFiles('tmp/pdfs/takvim.pdf')
  await expect(page.getByText(/4\/4 sayfa hazır/).first()).toBeVisible({ timeout: 20000 })
  await page.getByText('Yalnız ipucu').click()
  await find(page)
  const panel = page.getByRole('region', { name: 'Konu aralıkları' })
  await expect(panel).toHaveCount(0)
  await btn(page, 'Kaynak kesitini göster').click()
  await expect(panel).toBeVisible()
  await page.getByLabel('Arama', { exact: true }).fill('Rota')
  await expect(panel).toHaveCount(0)
})

test('500 sayfalık tek konu, 12 kesit ve okuma paketleriyle sınırlanmaz', async ({ page }) => {
  await page.goto('/')
  await page.locator('#files').setInputFiles('tmp/pdfs/many.pdf')
  await expect(page.getByText(/500\/500 sayfa hazır/).first()).toBeVisible({ timeout: 45000 })
  await btn(page, 'Notlarımda bul').click()
  await find(page, 'Numune seti')
  await expect(btn(page, 'many.pdf, s. 1–500 aralığını aç')).toBeVisible()
  await btn(page, 'many.pdf sayfalarını göster').click()
  await btn(page, 's. 500 Kavram eşleşmesi').click()
  await expect(page.locator('.reader canvas[aria-label="Orijinal sayfa 500"]')).toBeVisible()
})
