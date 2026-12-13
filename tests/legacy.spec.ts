import { test, expect } from '@playwright/test'
import { existsSync } from 'node:fs'
import { btn } from './flows'
test('V1 gerçek tarayıcı profili ve yedek üret', async ({ page: p }) => {
  test.skip(!process.env.LEGACY)
  await p.route('**/runtime/search.js*', (route) =>
    route.fulfill({ path: 'tmp/oldsearch.js', contentType: 'application/javascript' }),
  )
  await p.addInitScript(() =>
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined }),
  )
  await p.goto('/')
  await expect(p.getByRole('button', { name: 'Çalışma alanı' })).toBeVisible()
  await p.locator('#files').setInputFiles('public/samples/Atlas.pdf')
  await expect(p.getByText(/3\/3 sayfa hazır/).first()).toBeVisible({ timeout: 20000 })
  await p.getByLabel('Arama', { exact: true }).fill('Merkez halka petrol yeşilidir')
  await btn(p, 'Kaynağı bul').click()
  await btn(p, 'Yanlışlarıma ekle').click()
  await p.getByText('Ayarlar ve yedekleme').click()
  const load = p.waitForEvent('download')
  await p.getByText('Tam yedek', { exact: true }).click()
  await (await load).saveAs('tmp/v1.mfy')
  await p.context().storageState({ path: 'tmp/profile.json', indexedDB: true })
})
for (const profile of [false, true])
  test(
    'Eski sürümden ' + (profile ? 'profil geçişi' : 'tam yedek dönüşü'),
    async ({ browser, baseURL }) => {
      test.skip(!!process.env.LEGACY || !existsSync('tests/v1-profile.json'))
      const storageState = profile
        ? JSON.parse((await import('node:fs')).readFileSync('tests/v1-profile.json', 'utf8'))
        : undefined
      if (profile) {
        storageState.origins[0].origin = new URL(baseURL!).origin
        expect(storageState.origins[0].indexedDB[0].version).toBe(10)
      }
      const ctx = await browser.newContext({ storageState })
      const p = await ctx.newPage()
      await p.goto(baseURL!)
      if (!profile) {
        await p.getByText('Ayarlar ve yedekleme').click()
        await p.getByLabel('Yedek dosyası').setInputFiles('tests/v1.mfy')
        await expect(p.getByText(/geri yüklendi/)).toBeVisible({ timeout: 15000 })
        await btn(p, 'Kapat').click()
      }
      await expect(p.getByText(/3\/3 sayfa hazır/).first()).toBeVisible()
      await expect
        .poll(() =>
          p.evaluate(
            async () => (await indexedDB.databases()).find((t) => t.name === 'medfoy-1')?.version,
          ),
        )
        .toBe(20)
      await btn(p, 'Tekrar · Yanlışlarım').click()
      await expect(p.getByText('Merkez halka petrol yeşilidir')).toBeVisible()
      await ctx.close()
    },
  )
