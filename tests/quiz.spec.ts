import { test, expect, type Page } from '@playwright/test'
import { btn } from './flows'
import type { QuizSession } from '../lib/quiz-session'

const file = 'tmp/pdfs/ders-slaytlari.pdf'
const options = (p: Page) => p.getByRole('group', { name: 'Seçenekler' }).getByRole('button')
async function setup(page: Page) {
  await page.goto('/')
  await btn(page, 'Sınav oluştur').click()
  await expect(page.locator('footer.designCredit')).toContainText('Mert Erdoğan Yıldırım')
  await expect(page.locator('footer.designCredit')).toContainText('Hacettepe University')
}
async function session(page: Page) {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const request = indexedDB.open('medfoy-1')
      request.onsuccess = () => resolve(request.result)
    })
    const result = await new Promise<QuizSession>((resolve) => {
      const request = db.transaction('jobs').objectStore('jobs').getAll()
      request.onsuccess = () => resolve(request.result.find((r) => r.id.startsWith('quiz:'))?.value)
    })
    db.close()
    return result
  })
}

test('Yetersiz kaynak, sayı sınırları ve model indirilemediğinde yerel notu koruma', async ({
  page,
  context,
}) => {
  const network: string[] = []
  await context.route('https://huggingface.co/**', (route) => {
    network.push(route.request().method())
    return route.abort()
  })
  await setup(page)
  const count = page.getByLabel('Soru sayısı')
  const upload = page.getByLabel('Sınav için slayt')
  for (const n of ['0', '1.5', '51', '']) {
    await count.fill(n)
    await expect(btn(page, 'Yeni slayt yükle ve başlat')).toBeDisabled()
  }
  await count.fill('5')
  await upload.setInputFiles('tmp/pdfs/bahce.pdf')
  await expect(page.locator('.v2 [role="alert"]')).toContainText('okunaklı', { timeout: 30000 })
  expect(network).toEqual([])
  await upload.setInputFiles(file)
  await expect(page.locator('.v2 [role="alert"]')).toContainText('Model açılamadı', {
    timeout: 45000,
  })
  expect(network.length).toBeGreaterThan(0)
  expect(network.every((method) => method === 'GET')).toBe(true)
  await expect(options(page)).toHaveCount(0)
  await btn(page, 'Geri').click()
  await expect(page.getByText(/13\/13 sayfa hazır/).first()).toBeVisible()
})

test('İlk çevrimdışı kurulum yarıda kesilirse bağlantı dönünce tamamlanır', async ({
  page,
  context,
}) => {
  test.skip(!process.env.PROD, 'Üretim paketi gerekli')
  let manifests = 0,
    workers = 0
  await context.route('**/manifest.webmanifest', (route) => {
    if (route.request().serviceWorker()) manifests++
    return route.continue()
  })
  await context.route('**/runtime/vectors.js', (route) => {
    if (route.request().serviceWorker() && ++workers === 1)
      return route.abort('internetdisconnected')
    return route.continue()
  })
  await setup(page)
  await expect.poll(() => workers, { timeout: 30000 }).toBe(1)
  await context.setOffline(true)
  await page.waitForFunction(
    async () => !(await navigator.serviceWorker.getRegistration())?.installing,
  )
  expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(false)
  await context.setOffline(false)
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, undefined, {
    timeout: 55000,
  })
  expect(workers).toBe(2)
  expect(manifests).toBe(1)
  await context.setOffline(true)
  await page.reload()
  await expect(btn(page, 'Sınav oluştur')).toBeVisible()
})

test('Gerçek MiniLM ile yüklemeden sınav sonucuna, çevrimdışı devam ve PDF kaynağı', async ({
  page,
  context,
  baseURL,
}) => {
  test.skip(process.env.MEDFOY_TEXT_MODEL !== '1', 'İsteğe bağlı gerçek model indirmesi')
  test.setTimeout(270000)
  const outside: string[] = []
  context.on('request', (r) => {
    const url = new URL(r.url())
    if (
      r.method() !== 'GET' ||
      (url.protocol.startsWith('http') && url.origin !== new URL(baseURL!).origin)
    )
      outside.push(url.hostname + ' ' + r.method())
  })
  await setup(page)
  await page.getByLabel('Soru sayısı').fill('7')
  await page.getByLabel('Sınav için slayt').setInputFiles(file)
  await expect(options(page)).toHaveCount(4, { timeout: 160000 })
  expect(outside.length).toBeGreaterThan(0)
  expect(outside.every((v) => /(^|\.)(huggingface\.co|hf\.co) GET$/.test(v))).toBe(true)
  const quiz = await session(page)
  expect(quiz.questions.length).toBe(7)
  const keys = new Set<string>()
  for (const q of quiz.questions) {
    expect(new Set(q.choices.map((c) => c.text)).size).toBe(4)
    for (const option of q.choices) {
      expect(option.page).toBeLessThan(13)
      expect(option.quote.slice(option.offset, option.offset + option.text.length)).toBe(
        option.text,
      )
    }
    keys.add(q.choices[q.correct].quote)
  }
  expect(keys.size).toBe(7)
  await expect(page.locator('[data-result="correct"]')).toHaveCount(0)
  await options(page).nth(quiz.questions[0].correct).click()
  await btn(page, 'Sonraki').click()
  await options(page)
    .nth((quiz.questions[1].correct + 1) % 4)
    .click()
  await btn(page, 'Sonraki').click()
  await page.reload()
  await btn(page, 'Sınav oluştur').click()
  await btn(page, 'Sınava devam et').click()
  await expect(page.getByText('Soru 3 / 7')).toBeVisible()
  for (const width of [1440, 820, 390, 320]) {
    await page.setViewportSize({ width, height: 820 })
    expect(
      await page.evaluate(() =>
        [...document.querySelectorAll('main,.v2:not([hidden]) button,footer.designCredit')]
          .filter((x) => x.scrollWidth > x.clientWidth + 1)
          .map((x) => x.className),
      ),
    ).toEqual([])
  }
  await btn(page, '7. soru').click()
  await btn(page, 'Sınavı bitir').click()
  await btn(page, 'Boşlarla bitir').click()
  await expect(page.getByRole('heading', { name: 'Sınav sonucu' })).toBeVisible()
  await expect(page.getByText('1 / 7', { exact: true })).toBeVisible()
  const q = quiz.questions[0],
    key = q.choices[q.correct]
  await expect(page.locator('mark').first()).toHaveText(key.text)
  await btn(page, 'Kaynağı aç · s. ' + key.page).click()
  await expect(
    page.locator('.reader canvas[aria-label="Orijinal sayfa ' + key.page + '"]'),
  ).toBeVisible()
  await btn(page, 'Okuyucuyu kapat').click()
  await btn(page, 'Yanlış ve boşları çöz').click()
  await expect(page.getByText('Soru 1 / 6')).toBeVisible()
  await btn(page, 'Sınavlarım').click()
  await context.setOffline(true)
  await btn(page, '20').click()
  await btn(page, 'Sınavı hazırla').click()
  await expect(options(page)).toHaveCount(4, { timeout: 35000 })
  await expect(page.getByText(/20 sorudan .* yeterli kaynak bulundu/)).toBeVisible()
  await context.setOffline(false)
  if (process.env.PROD) {
    await btn(page, 'Sınavlarım').click()
    await expect(page.getByText('Çevrimdışı bileşenler hazır.', { exact: true })).toBeVisible({
      timeout: 80000,
    })
    await context.setOffline(true)
    await page.reload()
    await btn(page, 'Sınav oluştur').click()
    await btn(page, '5').click()
    await btn(page, 'Sınavı hazırla').click()
    await expect(page.getByText('Soru 1 / 5')).toBeVisible({ timeout: 35000 })
  }
})
