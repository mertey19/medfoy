import { test, expect } from '@playwright/test'

test.use({
  serviceWorkers: 'block',
  viewport: { width: 360, height: 800 },
  isMobile: true,
  hasTouch: true,
})

// Exercise both JavaScript realms. A current browser alone would hide an
// unsupported API in the dedicated reader worker on older Android devices.
test('Eksik tarayıcı API’leri PDF açmayı ve ilk sayfada aramayı engellemez', async ({ page }) => {
  const olderRuntime = `
    delete Promise.withResolvers
    delete Promise.try
    delete Map.prototype.getOrInsertComputed
    delete WeakMap.prototype.getOrInsertComputed
    delete Uint8Array.fromBase64
  `
  let loaded = false
  await page.route('**/runtime/pdf.worker.min.mjs', async (route) => {
    const response = await route.fetch()
    loaded = true
    await route.fulfill({
      status: 200,
      contentType: 'application/javascript',
      body: olderRuntime + '\n;' + (await response.text()),
    })
  })
  await page.goto('/')
  await page.getByLabel('Arama', { exact: true }).waitFor()
  await page.evaluate(olderRuntime)
  await page.locator('#files').setInputFiles('public/samples/Atlas.pdf')
  await expect(page.getByText('3/3 sayfa hazır').first()).toBeVisible({ timeout: 20000 })
  expect(loaded).toBeTruthy()
  await page.getByLabel('Arama', { exact: true }).fill('Merkez halka petrol')
  await page.getByRole('button', { name: 'Kaynağı bul', exact: true }).click()
  await expect(page.locator('[data-testid="crop"] canvas').first()).toBeVisible()
})

test('Kayıtlı PDF geçici okuma hatasından sonra silinmeden cihazda yeniden açılır', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByLabel('Arama', { exact: true }).waitFor()
  await page.evaluate(() => {
    const storage = navigator.storage
    const getDirectory = storage.getDirectory.bind(storage)
    let calls = 0
    Object.defineProperty(storage, 'getDirectory', {
      value: async () => {
        if (++calls === 2) throw new DOMException('Temporary read failure', 'NotReadableError')
        return getDirectory()
      },
    })
  })
  await page.locator('#files').setInputFiles('public/samples/Atlas.pdf')
  await expect(page.getByText('Açılamadı').first()).toBeVisible({ timeout: 15000 })
  await page.getByTitle('Cihazda tekrar dene').click()
  await expect(page.getByText('3/3 sayfa hazır').first()).toBeVisible({ timeout: 20000 })
  await expect(page.locator('.file').filter({ hasText: 'Atlas.pdf' })).toHaveCount(1)
})
