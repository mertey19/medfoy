import { test, expect, type Page, type Browser } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { btn } from './flows'
import { classroomEnabled } from '../lib/features'

test.skip(!classroomEnabled, 'Sınıf paylaşımı etkin bir derleme gerekiyor')
async function member(browser: Browser, base: string, name: string, doc?: string) {
  const c = await browser.newContext()
  const p = await c.newPage()
  p.on('pageerror', (e) => console.log(e.message.slice(0, 140)))
  p.on('response', (r) => {
    if (r.url().endsWith('/api/class') && !r.ok()) console.log('class', r.status())
  })
  await p.goto(base)
  await expect(btn(p, 'Şık Otopsisi')).toBeVisible()
  if (doc) {
    await p.locator('#files').setInputFiles({
      name: doc,
      mimeType: 'application/pdf',
      buffer: readFileSync('tmp/pdfs/garden.pdf'),
    })
    await expect(p.getByText(/4\/4 sayfa hazır/).first()).toBeVisible()
  }
  await btn(p, 'Sınıf').click()
  await p.getByLabel('Görünen ad').fill(name, { timeout: 16000 })
  await btn(p, 'Sınıf oturumu aç').click()
  await expect(p.getByLabel('Davet kodu')).toBeVisible()
  return p
}
async function request(p: Page, data: object) {
  return p.evaluate(async (value) => {
    const r = await fetch('/api/class', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(value),
    })
    return r.status
  }, data)
}
test('Sınıf üyeleri, farklı ad, ağ sınırı, yetki, çevrimdışı kuyruk ve tekrar', async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(90000)
  const a = await member(browser, baseURL!, 'Yeşil', 'bir.pdf')
  const b = await member(browser, baseURL!, 'Mor', 'ikinci.pdf')
  const outsider = await member(browser, baseURL!, 'Sarı')
  await a.getByLabel('Yeni sınıf adı').fill('Kuzey')
  await btn(a, 'Sınıf kur').click()
  await btn(a, 'Davet oluştur').click()
  const invite = await a.getByLabel(/Tek kullanımlık davet/).inputValue()
  await b.getByLabel('Davet kodu').fill(invite)
  await btn(b, 'Katıl').click()
  await expect(b.getByText(/Üyeler · 2/)).toBeVisible()
  const team = await a.getByRole('combobox', { name: 'Sınıflarım' }).inputValue()
  expect(await request(outsider, { action: 'list', team })).toBe(403)
  expect(await request(outsider, { action: 'join', token: invite })).toBe(403)
  expect(await request(b, { action: 'invite', team })).toBe(403)
  const sent: Record<string, unknown>[] = []
  a.on('request', (r) => {
    if (r.url().endsWith('/api/class') && r.postDataJSON()?.action === 'send')
      sent.push(r.postDataJSON())
  })
  await a.getByRole('spinbutton', { name: 'Sayfa' }).fill('3')
  await a.getByLabel('Kendi açıklaman').fill('Üçgeni incele')
  await btn(a, 'Paylaşımı önizle').click()
  expect(sent).toHaveLength(0)
  await btn(a, 'Sınıfta paylaş').click()
  await expect(a.locator('.contribution')).toHaveCount(1)
  await btn(b, 'Sınıfı yenile').click()
  await b.getByText(/Yerel işareti aç/).click()
  await expect(b.locator('.reader .paper')).toHaveAttribute('data-page', '3')
  await expect(b.locator('.reader h3')).toHaveText('ikinci.pdf')
  await btn(b, 'Okuyucuyu kapat').click()
  expect(Object.keys(sent[0]).sort()).toEqual([
    'action',
    'boxes',
    'id',
    'kind',
    'message',
    'owner',
    'page',
    'team',
    'version',
  ])
  expect(JSON.stringify(sent[0])).not.toMatch(/\.pdf|%PDF|base64|Koruda/)
  expect(await request(a, { ...sent[0], pdf: 'file' })).toBe(400)
  expect(await request(a, sent[0])).toBe(200)
  expect(await request(b, { action: 'edit', team, id: sent[0].id, rev: 1, message: 'Yazı' })).toBe(
    403,
  )
  expect(
    await request(a, { action: 'edit', team, id: sent[0].id, rev: 1, message: 'Yeni yazı' }),
  ).toBe(200)
  expect(
    await request(a, { action: 'edit', team, id: sent[0].id, rev: 1, message: 'Tekrar' }),
  ).toBe(409)
  await btn(b, 'Bildir').click()
  expect(sent).toHaveLength(3)
  const beforeOffline = sent.length
  if (process.env.PROD) await a.waitForFunction(() => !!navigator.serviceWorker.controller)
  await a.context().setOffline(true)
  await expect(a.getByText('Çevrimdışı')).toBeVisible()
  for (const message of ['İptal edilen', 'Son katkı']) {
    await a.getByLabel('Kendi açıklaman').fill(message)
    await btn(a, 'Paylaşımı önizle').click()
    await btn(a, 'Bağlanınca gönder').click()
    await expect(a.getByText('Gönderim bekliyor', { exact: false })).toBeVisible()
    if (message.startsWith('İptal')) await btn(a, 'Gönderimi iptal et').click()
  }
  await btn(a, 'Soru çöz').click()
  await a.getByLabel('Arama', { exact: true }).fill('Bahçede üç mor halka')
  await btn(a, 'Kaynağı bul').click()
  await expect(a.getByTestId('crop').locator('canvas').first()).toBeVisible()
  if (process.env.PROD) {
    await btn(a, 'Tekrar · Yanlışlarım').click()
    await btn(a, 'Pratik sınav').click()
    await btn(a, 'İstasyon oluştur').click()
    await a.getByRole('spinbutton', { name: 'Sayfa' }).fill('4')
    await btn(a, 'Etiketleri bul').click()
    const checks = a.getByRole('checkbox', { name: 'Kaynaktan onayladım' })
    await expect(checks).toHaveCount(3)
    for (const box of await checks.all()) await box.check()
    await btn(a, 'Turu başlat').click()
    for (const value of ['Mor halka', 'Turuncu kare', 'Beyaz yıldız']) {
      await a.getByRole('textbox', { name: 'Yanıt', exact: true }).fill(value)
      await btn(a, 'Biliyordum').click()
      await btn(a, 'Yanıtı gönder').click()
      await expect(a.locator('.confidence button[aria-pressed=true]')).toHaveCount(0)
    }
    await expect(a.getByText('Tur özeti')).toBeVisible()
  }
  await a.context().setOffline(false)
  await btn(a, 'Sınıf').click()
  await expect(a.locator('.contribution')).toHaveCount(2, { timeout: 12000 })
  expect(sent.slice(beforeOffline).map((x) => x.message)).toEqual(['Son katkı'])
  await expect(a.locator('.contribution').last()).toContainText('1 bildirim')
  await a.getByText('Üyeler · 2').click()
  a.once('dialog', (d) => d.accept())
  await btn(a, 'Üyeliği kaldır').click()
  await expect(a.getByText('Üyeler · 1')).toBeVisible()
  expect(await request(b, { action: 'list', team })).toBe(403)
  a.once('dialog', (d) => d.accept())
  await btn(a, 'Katkıyı sil').first().click()
  await expect(a.locator('.contribution')).toHaveCount(1)
  await a.getByText('Hesap kurtarma').click()
  await btn(a, 'Kurtarma kodu oluştur').click()
  const key = await a.getByLabel('Gizli kod').inputValue()
  a.once('dialog', (d) => d.accept())
  await btn(a, 'Oturumu kapat').click()
  await a.getByText('Hesabımı geri getir').click()
  await a.getByLabel('Kurtarma kodum').fill(key)
  await btn(a, 'Hesabı aç').click()
  await expect(a.locator('.contribution')).toHaveCount(1)
  for (const p of [a, b, outsider]) await p.context().close()
})
