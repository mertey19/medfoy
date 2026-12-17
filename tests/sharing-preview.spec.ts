import { expect, test } from '@playwright/test'
import sharp from 'sharp'
import { classroomEnabled, claudeEnabled } from '../lib/features'
import { btn } from './flows'

test('Google doğrulama dosyası kök adreste yönlendirmesiz açılır', async ({ request }) => {
  const filename = 'googlef1d5a46ab1e079ef.html'
  const response = await request.get('/' + filename, { maxRedirects: 0 })
  expect(response.status()).toBe(200)
  expect(await response.text()).toBe('google-site-verification: ' + filename)
})

test('Bağlantı önizlemesi JavaScript çalıştırmadan kapak görseline ulaşır', async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({
    baseURL,
    javaScriptEnabled: false,
    userAgent: 'LinkedInBot/1.0',
  })
  try {
    const page = await context.newPage()
    await page.goto('/')
    const og = (key: string) => page.locator('head meta[property="og:' + key + '"]')
    const site = /^https:\/\/www\.xn--medfy-mua\.com\.tr\/?$/
    await expect(page.locator('head link[rel=canonical]')).toHaveAttribute('href', site)
    await expect(og('url')).toHaveAttribute('content', site)
    await expect(og('title')).toHaveAttribute('content', /MedFöy/)
    await expect(og('description')).toHaveAttribute('content', /PDF/)
    await expect(og('image:alt')).toHaveAttribute('content', /MedFöy/)
    const cover = new URL('/medfoy-linkedin.png', 'https://www.medföy.com.tr').href
    await expect(og('image')).toHaveAttribute('content', cover)
    await expect(page.locator('head meta[name="twitter:image"]')).toHaveAttribute('content', cover)
    await expect(og('image:width')).toHaveAttribute('content', '1200')
    await expect(og('image:height')).toHaveAttribute('content', '627')
    const image = await context.request.get('/medfoy-linkedin.png')
    expect(image.ok()).toBe(true)
    expect(image.headers()['content-type']).toContain('image/png')
    const metadata = await sharp(await image.body()).metadata()
    expect(metadata).toMatchObject({ width: 1200, height: 627 })
  } finally {
    await context.close()
  }
})

test('Örnek notu açma, takip sorusu ve kartlar sunucuya belge göndermez', async ({ page }) => {
  const requests: string[] = []
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/api/')) requests.push(request.url())
  })
  await page.goto('/')
  await expect(btn(page, 'Sınıf')).toHaveCount(Number(classroomEnabled))
  await btn(page, 'Örnek kütüphaneyi dene').click()
  await expect(page.getByText(/3\/3 sayfa hazır/).first()).toBeVisible({ timeout: 20000 })
  await btn(page, 'Notlarıma sor').click()
  await page.getByLabel('Arama', { exact: true }).fill('Merkez halka')
  await btn(page, 'Kaynağı bul').click()
  await expect(btn(page, 'Takip sorusu sor')).toBeVisible()
  await expect(btn(page, 'Claude’a sor')).toHaveCount(Number(claudeEnabled))
  await btn(page, 'Sayfada göster').first().click()
  const reader = page.locator('.reader')
  await expect(reader.locator('canvas').first()).toBeVisible()
  await expect(reader.getByRole('button', { name: 'Sınıf', exact: true })).toHaveCount(
    Number(classroomEnabled),
  )
  await btn(page, 'Sonraki araçlar').click()
  await reader.getByRole('button', { name: 'Kaynak kartları' }).click()
  const note = page.getByLabel('Kendi notum')
  await expect(note).toBeVisible()
  await note.fill('Merkez halkayı tekrar incele')
  await btn(page, 'Kartı kaydet').click()
  await expect(btn(page, 'Plana sabitle')).toBeVisible()
  await expect(btn(page, 'Sınıf için önizle')).toHaveCount(Number(classroomEnabled))
  await expect(note).toHaveValue('')
  await note.fill('Halkaları karşılaştır')
  await btn(page, 'Kartı kaydet').click()
  await expect(page.locator('.v2 article > p')).toHaveText([
    'Halkaları karşılaştır',
    'Merkez halkayı tekrar incele',
  ])
  expect(requests).toEqual([])
})
