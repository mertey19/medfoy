import { test, expect } from '@playwright/test'
import { btn, garden } from './flows'
import { mkdirSync } from 'node:fs'
import { classroomEnabled } from '../lib/features'
test('Sentetik demo · sınav, onaylı bağlantı, dosya, şık ve çift yönlü dönüş', async ({
  page: p,
  browser,
  baseURL,
}) => {
  await p.addInitScript(() =>
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined }),
  )
  await garden(p)
  await btn(p, 'Çıkmış sorular').click()
  await p.getByLabel('Sınav dosyası').setInputFiles('tmp/pdfs/exam.pdf')
  await btn(p, 'Soruyu ayır').click()
  await p.getByLabel('Sınav yılı').fill('2025')
  await p.getByLabel('Sınav kimliği').fill('Sentetik prova')
  await p.getByLabel('Soru numarası').fill('1')
  await btn(p, 'Kaydet ve incele').click()
  await btn(p, 'Puanlamadan kanıtları aç').click()
  await btn(p, 'Sınav haritasına git').click()
  await btn(p, 'Aday').click()
  await btn(p, 'Sayfadakileri onayla').click()
  await btn(p, 'Onaylandı').click()
  await expect(p.getByTestId('eventCount')).toHaveText('1 benzersiz soru')
  await p.getByText('Ayarlar ve yedekleme').click()
  const downloading = p.waitForEvent('download', { timeout: 10000 })
  await p.getByText('Tam yedek', { exact: true }).click()
  mkdirSync('delivery', { recursive: true })
  const file = 'delivery/MedFoy-Sentetik-Prova.mfy'
  await (await downloading).saveAs(file)
  const clean = await browser.newContext()
  const u = await clean.newPage()
  await u.goto(baseURL!)
  await u.getByText('Ayarlar ve yedekleme').click()
  await u.getByLabel('Yedek dosyası').setInputFiles(file)
  await expect(u.getByText(/geri yüklendi/)).toBeVisible()
  await btn(u, 'Kapat').click()
  const start = Date.now()
  await btn(u, 'Çıkmış sorular').click()
  await u.locator('.vList').first().click()
  await u.getByRole('button', { name: /C Koruda/ }).click()
  await btn(u, 'Emin değildim').click()
  await btn(u, 'Yanıtı kaydet').click()
  await u.locator('.proof').nth(2).locator('.citation').click()
  await expect(u.locator('.reader .highlight')).toBeVisible()
  await u.locator('.reader').getByText('Sınav haritası').click()
  await expect(u.getByTestId('eventCount')).toHaveText('1 benzersiz soru')
  await btn(u, 'Soruyu aç').click()
  await expect(u.getByRole('button', { name: /C Koruda/ })).toBeVisible()
  console.log('Demo ms', Date.now() - start)
  await btn(u, 'Puanlamadan kanıtları aç').click()
  if (!classroomEnabled) {
    await expect(u.locator('.v2:visible .proof')).toHaveCount(3)
    await expect(btn(u, 'Soru bağlantısını sınıf için önizle')).toHaveCount(0)
    await clean.close()
    return
  }
  await btn(u, 'Soru bağlantısını sınıf için önizle').click()
  await u.getByLabel('Görünen ad').fill('Prova')
  await btn(u, 'Sınıf oturumu aç').click()
  await u.getByLabel('Yeni sınıf adı').fill('Deneme')
  await btn(u, 'Sınıf kur').click()
  await btn(u, 'Paylaşımı önizle').click()
  const outgoing = u.waitForRequest(
    (r) => r.url().endsWith('/api/class') && r.postDataJSON().action === 'send',
  )
  await btn(u, 'Sınıfta paylaş').click()
  const contribution = (await outgoing).postDataJSON()
  expect(contribution.message).toBe('2025 · Sentetik prova · 1')
  expect(JSON.stringify(contribution)).not.toMatch(/Koruda|Hangisi|görülmez|\.pdf/)
  await btn(u, 'Kendi arşivimde aç').click()
  await expect(u.getByRole('button', { name: /C Koruda/ })).toBeVisible()
  await clean.close()
})
