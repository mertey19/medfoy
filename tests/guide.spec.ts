import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { btn } from './flows'

const file = 'MedFoy-Kullanim-Kilavuzu.pdf'
const guide = (page: Page) => page.getByRole('dialog', { name: 'Kullanım kılavuzu' })
const view = (page: Page) => page.getByRole('region', { name: 'Kılavuz sayfası' })
const picker = (page: Page) => page.getByRole('combobox', { name: 'Sayfaya git' })

async function openGuide(page: Page) {
  await btn(page, 'Yardım').click()
  await expect(guide(page)).toBeVisible()
  await expect(view(page).locator('canvas')).toBeVisible({ timeout: 15000 })
}

async function checkDownload(page: Page) {
  const received = page.waitForEvent('download')
  await page.getByRole('link', { name: 'PDF indir' }).click()
  const download = await received
  expect(download.suggestedFilename()).toBe(file)
  expect(readFileSync(await download.path()).equals(readFileSync('public/' + file))).toBe(true)
}

test.describe('Kullanım kılavuzu', () => {
  test.use({ serviceWorkers: 'block' })

  test('İçindekilerden sınava geçilir, kısa yardım ve PDF açılır, arama korunur', async ({
    page,
  }) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto('/')
    const search = page.getByLabel('Arama', { exact: true })
    await search.fill('ders notları')
    await openGuide(page)
    await expect(btn(page, 'Önceki sayfa')).toBeDisabled()
    await expect(picker(page).locator('option')).toHaveCount(15)
    await btn(page, 'Slayttan sınav oluştur, sayfa 7').click()
    await expect(picker(page)).toHaveValue('7')
    await expect(view(page)).toContainText('Slayttan sınav oluştur')
    await btn(page, 'Sonraki sayfa').click()
    await expect(picker(page)).toHaveValue('8')
    await expect(view(page)).toContainText('Hemen göster')
    await expect(view(page)).toContainText('Sınav sonunda')
    await page.keyboard.press('ArrowLeft')
    await expect(picker(page)).toHaveValue('7')
    await btn(page, 'Kısa yardım').click()
    await expect(page.getByRole('dialog', { name: 'Kısa yardım' })).toContainText('Ctrl + K')
    await btn(page, 'Kılavuza dön').click()
    await expect(picker(page)).toHaveValue('7')
    await btn(page, 'İçindekiler, sayfa 1').click()
    await expect(picker(page)).toHaveValue('1')
    await checkDownload(page)
    await btn(page, 'MedFöy’e dön').last().click()
    await expect(guide(page)).toHaveCount(0)
    await expect(search).toHaveValue('ders notları')
    await openGuide(page)
    await page.keyboard.press('Escape')
    await expect(guide(page)).toHaveCount(0)
    await expect(search).toHaveValue('ders notları')
    expect(errors).toEqual([])
  })

  test('Her sayfa okunur, telefon, tablet ve masaüstünde gezinme çubuğu sığar', async ({
    page,
  }) => {
    await page.goto('/')
    await openGuide(page)
    for (const [width, height] of [
      [1440, 920],
      [820, 1180],
      [390, 844],
      [320, 568],
    ]) {
      await page.setViewportSize({ width, height })
      await expect(btn(page, 'Kapat')).toBeInViewport({ ratio: 1 })
      await expect(btn(page, 'Yakınlaştır')).toBeInViewport({ ratio: 1 })
      await expect(btn(page, 'Kısa yardım')).toBeInViewport({ ratio: 1 })
      for (const area of [guide(page), view(page)]) {
        expect(await area.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
      }
    }
    await btn(page, 'Yakınlaştır').click()
    expect(await view(page).evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true)
    await btn(page, 'Sayfayı sığdır').click()
    let links = 0
    for (let i = 1; i <= 15; i++) {
      await picker(page).selectOption(String(i))
      await expect(view(page).locator('canvas')).toBeVisible()
      await expect(view(page)).toContainText(/\S{4}/)
      if (i > 1) await expect(view(page)).toContainText('www.medföy.com.tr')
      await expect(view(page)).not.toContainText('medfoy.vercel.app')
      links += await view(page).getByRole('button').count()
    }
    expect(links).toBe(71)
    await expect(btn(page, 'Sonraki sayfa')).toBeDisabled()
    await btn(page, 'Kapat').click()
    await expect(guide(page)).toHaveCount(0)
  })

  test('İndirme kesilirse kısa yardım çalışır ve kılavuz yeniden denenir', async ({ page }) => {
    const route = '**/runtime/guide.data'
    await page.route(route, (r) => r.abort('failed'))
    await page.goto('/')
    await btn(page, 'Yardım').click()
    await expect(guide(page).getByRole('alert')).toContainText('Kılavuz açılamadı')
    await btn(page, 'Kısa yardım').click()
    await btn(page, 'Kılavuza dön').click()
    await page.unroute(route)
    await btn(page, 'Tekrar dene').click()
    await expect(view(page).locator('canvas')).toBeVisible()
  })
})

test('Kurulumdan sonra ilk kez çevrimdışı açılan kılavuzda gezinilir', async ({
  context,
  page,
}) => {
  test.skip(!process.env.PROD, 'Çevrimdışı kullanım üretim derlemesini gerektirir.')
  await page.goto('/')
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 60000 })
  await context.setOffline(true)
  await page.reload()
  await openGuide(page)
  await checkDownload(page)
  await btn(page, 'Slayttan sınav oluştur, sayfa 7').click()
  await expect(view(page)).toContainText('Slayttan sınav oluştur')
})
