import { test, expect, type Page } from '@playwright/test'
import { btn } from './flows'
import { existsSync, readFileSync } from 'node:fs'
import { classroomEnabled } from '../lib/features'

test.skip(!classroomEnabled, 'Sınıf paylaşımı etkin bir derleme gerekiyor')
type Data = {
  attempts: { source: { doc: string } }[]
  versions: unknown[]
  plans: unknown[]
  pins: unknown[]
  stations: unknown[]
  questions: unknown[]
  recordings: { segments: { source: { doc: string; page: number } }[] }[]
  outbox: unknown[]
}
async function stored(p: Page): Promise<Data> {
  return p.evaluate(async () => {
    const conn = await new Promise<IDBDatabase>((resolve) => {
      const o = indexedDB.open('medfoy-1')
      o.onsuccess = () => resolve(o.result)
    })
    const entries = await Promise.all(
      [
        'attempts',
        'versions',
        'plans',
        'pins',
        'stations',
        'questions',
        'recordings',
        'outbox',
      ].map(
        (name) =>
          new Promise<[string, unknown[]]>((resolve) => {
            const r = conn.transaction(name).objectStore(name).getAll()
            r.onsuccess = () => resolve([name, r.result])
          }),
      ),
    )
    conn.close()
    return Object.fromEntries(entries) as Data
  })
}
async function join(p: Page, name: string) {
  await btn(p, 'Sınıf').click()
  await p.getByLabel('Görünen ad').fill(name)
  await btn(p, 'Sınıf oturumu aç').click()
  await expect(p.getByLabel('Davet kodu')).toBeVisible()
}
async function note(p: Page, file: string, count: number) {
  await p.locator('#files').setInputFiles(file)
  await expect(
    p.getByText(count + '/' + count + ' sayfa hazır', { exact: false }).first(),
  ).toBeVisible({ timeout: 15000 })
}
test('Eski yanıt, iki üye, sürüm, ses ve temiz profilde kişisel yedek', async ({
  page: p,
  browser,
  baseURL,
}) => {
  test.skip(!existsSync('tmp/pdfs/lecture.wav'))
  test.setTimeout(110000)
  await p.addInitScript(() =>
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined }),
  )
  await p.goto('/')
  await expect(btn(p, 'Şık Otopsisi')).toBeVisible()
  await note(p, 'tmp/pdfs/voice.pdf', 2)
  await btn(p, 'Şık Otopsisi').click()
  await p
    .getByLabel('Soru metnini yapıştır')
    .fill(
      'Hangisi doğrudur?\nA) The blue mountain is covered with snow.\nB) The summer garden is full of flowers.',
    )
  await p.getByRole('combobox', { name: 'Cevap anahtarı' }).selectOption('B')
  await btn(p, 'Kaydet ve incele').click()
  await p.locator('.vList').first().click()
  await btn(p, 'Biliyordum').click()
  await btn(p, 'Yanıtı kaydet').click()
  await p.locator('.proof .citation').first().click()
  await p.locator('.reader').getByText('Ders kaydı').click()
  await p.getByLabel('Kaydı kullanma iznim var').check()
  await p.getByLabel('İzinli ses dosyası').setInputFiles('tmp/pdfs/lecture.wav')
  await p.getByLabel('VTT veya SRT içe aktar').setInputFiles('tmp/pdfs/lecture.vtt')
  await expect(p.locator('.segment')).toHaveCount(2)
  const old = (await stored(p)).attempts[0].source.doc
  await join(p, 'Lacivert')
  await p.getByLabel('Yeni sınıf adı').fill('Slayt takımı')
  await btn(p, 'Sınıf kur').click()
  await btn(p, 'Davet oluştur').click()
  const token = await p.getByLabel(/Tek kullanımlık davet/).inputValue()
  await p.getByLabel('Kendi açıklaman').fill('Önceki giriş')
  await btn(p, 'Paylaşımı önizle').click()
  await btn(p, 'Sınıfta paylaş').click()
  await expect(p.locator('.contribution')).toHaveCount(1)
  const peer = await browser.newContext(),
    q = await peer.newPage()
  await q.goto(baseURL!)
  await note(q, 'tmp/pdfs/voice.pdf', 2)
  await join(q, 'Bordo')
  await q.getByLabel('Davet kodu').fill(token)
  await btn(q, 'Katıl').click()
  await expect(q.getByText(/Yerel işareti aç/)).toBeVisible()
  await btn(p, 'Soru çöz').click()
  await note(p, 'tmp/pdfs/revision.pdf', 3)
  await btn(p, 'Kütüphane').click()
  await btn(p, 'Sürüm farkı').click()
  await btn(p, 'Sürümleri karşılaştır').click()
  await expect(p.getByTestId('diffCount')).toHaveText('1 değişen sayfa')
  await p.getByText('Yalnız değişiklikleri çalış').click()
  await expect(p.getByText(/Etkilenen kayıtlar/)).toBeVisible()
  const before = await stored(p)
  expect(before.recordings[0].segments.every((s) => s.source.doc === old)).toBeTruthy()
  await btn(p, 'Taşımayı önizle').click()
  await btn(p, 'Yeni bağlantıyı onayla').click()
  await p.getByText(/Onaylı bağlantıyı aç/).click()
  await expect(p.locator('.reader .paper')).toHaveAttribute('data-page', '2')
  await expect(p.locator('.reader h3')).toHaveText('revision.pdf')
  await btn(p, 'Okuyucuyu kapat').click()
  const after = await stored(p)
  expect(after.recordings[0].segments.filter((s) => s.source.doc === old)).toHaveLength(3)
  expect(
    after.recordings[0].segments.filter((s) => s.source.doc !== old && s.source.page === 2),
  ).toHaveLength(2)
  expect(after.attempts[0].source.doc).toBe(old)
  await btn(q, 'Sınıfı yenile').click()
  await q.getByText(/Yerel işareti aç/).click()
  await expect(q.locator('.reader h3')).toHaveText('voice.pdf')
  await expect(q.locator('.reader .paper')).toHaveAttribute('data-page', '1')
  await peer.close()
  await btn(p, 'Tekrar · Yanlışlarım').click()
  await btn(p, 'Karıştırma haritası').click()
  await p.locator('.vList').first().click()
  await p.locator('.pair .citation').first().click()
  await expect(p.locator('.reader h3')).toHaveText('voice.pdf')
  await btn(p, 'Okuyucuyu kapat').click()
  await btn(p, 'Final planı').click()
  await btn(p, 'Planı hesapla').click()
  await expect(p.getByTestId('budget')).toBeVisible()
  await btn(p, 'Tekrar · Yanlışlarım').click()
  await btn(p, 'Pratik sınav').click()
  await btn(p, 'İstasyon oluştur').click()
  await expect(p.locator('.surface canvas')).toBeVisible()
  const box = (await p.locator('.surface canvas').boundingBox())!
  await p.mouse.move(box.x + box.width * 0.05, box.y + box.height * 0.35)
  await p.mouse.down()
  await p.mouse.move(box.x + box.width * 0.38, box.y + box.height * 0.48)
  await p.mouse.up()
  await p.getByLabel('Etiket 1', { exact: true }).fill('First lesson')
  await p.getByLabel('Kaynaktan onayladım').check()
  await btn(p, 'Turu başlat').click()
  await expect(p.locator('.mask')).toHaveCount(1)
  await p.getByText('Ayarlar ve yedekleme').click()
  const load = p.waitForEvent('download', { timeout: 10000 })
  await p.getByText('Tam yedek', { exact: true }).click()
  await (await load).saveAs('tmp/bridge.mfy')
  const bytes = readFileSync('tmp/bridge.mfy')
  expect(bytes.includes(token)).toBeFalsy()
  const clean = await browser.newContext(),
    u = await clean.newPage()
  let count = 0
  u.on('request', (r) => {
    if (r.url().endsWith('/api/class')) count++
  })
  await u.goto(baseURL!)
  await u.getByText('Ayarlar ve yedekleme').click()
  await u.getByLabel('Yedek dosyası').setInputFiles('tmp/bridge.mfy')
  await expect(u.getByText(/geri yüklendi/)).toBeVisible({ timeout: 17000 })
  await btn(u, 'Kapat').click()
  const data = await stored(u)
  for (const key of [
    'questions',
    'attempts',
    'versions',
    'plans',
    'pins',
    'stations',
    'recordings',
  ] as const)
    expect(data[key]).toHaveLength(1)
  expect(data.outbox).toHaveLength(0)
  await btn(u, 'Tekrar · Yanlışlarım').click()
  await btn(u, 'Pratik sınav').click()
  await u.locator('.vList').first().click()
  await expect(u.locator('.mask')).toHaveCount(1)
  expect(count).toBe(0)
  await clean.close()
})
