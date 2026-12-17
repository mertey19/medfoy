import { expect, test, type Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { scanService } from '../lib/features'
import { unpackFrames } from '../supabase/functions/_shared/frames'
import { isScanOrigin } from '../supabase/functions/_shared/origins'

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
test.skip(
  !process.env.PROD ||
    !isScanOrigin(new URL(process.env.MEDFOY_URL ?? 'http://127.0.0.1:3100').origin),
  'Üretim derlemesi ve aktarımın etkin olduğu adres gerekli',
)

// Keep all requests inside Playwright, including those issued by a worker after
// the tab disappears. Inspect actual bytes. Never supply a fabricated OCR result.
async function receive(page: Page, hold: 'reserve' | 'frames', reject = false) {
  const ctx = page.context()
  const token = randomUUID() + randomUUID()
  const calls: string[] = []
  const packets: { index: number; body: Buffer; worker: boolean; authorized: boolean }[] = []
  const sizes: number[] = []
  const gate = Promise.withResolvers<void>()
  await ctx.route(scanService + '/**', async (route) => {
    const req = route.request()
    const op = new URL(req.url()).pathname.split('/').at(-1)!
    const headers = req.headers()
    calls.push(op)
    if (op === 'reserve')
      sizes.push(...(headers['x-parts'] ?? headers['x-size']).split(',').map(Number))
    if (op === 'start' || op === 'frames') {
      packets.push({
        index: Number(headers['x-part'] ?? 1),
        body: req.postDataBuffer() ?? Buffer.alloc(0),
        worker: !!req.serviceWorker(),
        authorized: headers['x-scan'] === token,
      })
    }
    if (op === hold) await gate.promise
    const status =
      op === 'reserve' ? (reject ? 429 : 201) : op === 'status' ? 410 : op === 'cancel' ? 204 : 202
    await route
      .fulfill({
        status,
        headers: { 'access-control-allow-origin': new URL(process.env.MEDFOY_URL!).origin },
        ...(status === 201 ? { json: { token } } : {}),
      })
      .catch(() => {}) // Cancellation may abort the request during the gate.
  })
  return { calls, packets, sizes, release: () => gate.resolve() }
}

async function select(page: Page, path = 'public/samples/Atlas.pdf', worker = true) {
  await page.goto('/')
  if (worker) await page.waitForFunction(() => !!navigator.serviceWorker.controller)
  await page.getByRole('button', { name: 'Bulutta tara', exact: true }).click()
  const picker = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'PDF seç ve gönder' }).click()
  await (await picker).setFiles(path)
  if (worker)
    await expect(page.locator('.importStatus:visible').first()).toContainText(
      'Arka planda yükleniyor',
      { timeout: 45000 },
    )
}

test('İlk açılışta çevrimdışı paket beklerken de aktarım arka plana devredilir', async ({
  page,
  context,
}) => {
  const { calls, packets, release } = await receive(page, 'reserve')
  const gate = Promise.withResolvers<void>()
  let held = false
  // Hold a file from the first install batch. Waiting for the model files
  // makes the test depend on the download speed of the entire offline shell.
  await context.route('**/manifest.webmanifest', async (route) => {
    if (!route.request().serviceWorker()) return route.continue()
    held = true
    await gate.promise
    await route.continue().catch(() => {})
  })
  try {
    await select(page, 'public/samples/Atlas.pdf', false)
    await expect.poll(() => held).toBe(true)
    await expect.poll(() => calls).toEqual(['reserve'])
    await expect(page.locator('.importStatus:visible').first()).toContainText(
      'Arka planda yükleniyor',
    )
    expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(false)
    await page.close()
    release()
    await expect.poll(() => packets.length).toBe(1)
    expect(packets[0].worker && packets[0].authorized).toBeTruthy()
    expect(packets[0].body.equals(readFileSync('public/samples/Atlas.pdf'))).toBe(true)
  } finally {
    gate.resolve()
    release()
  }
})

test('Sekme kota yanıtından önce kapanınca PDF bir kere aktarılır, sonuç bulunmazsa yerelde tamamlanır', async ({
  page,
  context,
}) => {
  const { calls, packets, release } = await receive(page, 'reserve')
  await select(page)
  await expect.poll(() => calls).toEqual(['reserve'])
  await page.close()
  release()
  await expect.poll(() => packets.length).toBe(1)
  expect(context.pages()).toHaveLength(0)
  expect(packets[0].worker && packets[0].authorized).toBeTruthy()
  expect(packets[0].body.equals(readFileSync('public/samples/Atlas.pdf'))).toBe(true)
  const next = await context.newPage()
  await next.goto('/')
  await expect(next.getByText('3/3 sayfa hazır').first()).toBeVisible({ timeout: 25000 })
  expect(calls.filter((op) => op === 'start' || op === 'reserve')).toEqual(['reserve', 'start'])
  expect(calls).toContain('status')
})

test('İlk grup aktarılırken sayfanın JavaScript’i durduğunda çalışan diğer dört grubu gönderir', async ({
  page,
  context,
}) => {
  const path =
    process.env.MEDFOY_100_LARGE === '1' ? 'tmp/pdfs/hybrid-100.pdf' : 'tmp/pdfs/scan-100.pdf'
  test.skip(!existsSync(path), 'python scripts/hybrid_fixture.py gerekli')
  const { calls, packets, sizes, release } = await receive(page, 'frames')
  const session = await context.newCDPSession(page)
  await select(page, path)
  await expect.poll(() => packets.length).toBe(1)
  // Playwright keeps managed pages visibly focused, so forcing the lifecycle
  // to "frozen" can be a no-op. Stop only the tab's JS and verify the pause.
  const transitions: string[] = []
  session.on('Debugger.paused', () => transitions.push('paused'))
  session.on('Debugger.resumed', () => transitions.push('resumed'))
  await session.send('Debugger.enable')
  const suspended = session.send('Runtime.evaluate', { expression: 'debugger;' })
  try {
    await expect.poll(() => transitions).toEqual(['paused'])
    release()
    await expect.poll(() => packets.length, { timeout: 15000 }).toBe(5)
    expect(transitions).toEqual(['paused'])
    expect(calls).toEqual(['reserve', ...Array(5).fill('frames')])
    expect(packets.map((p) => p.index)).toEqual([1, 2, 3, 4, 5])
    expect(packets.map((p) => p.body.length)).toEqual(sizes)
    expect(packets.every((p) => p.worker && p.authorized)).toBe(true)
    expect(packets.map((p) => unpackFrames(new Uint8Array(p.body)).filter(Boolean).length)).toEqual(
      [20, 20, 20, 20, 20],
    )
    console.log('Kilit simülasyonu, aktarım baytları', sizes)
  } finally {
    await session.send('Debugger.disable')
    await suspended
    await session.detach()
  }
  await expect.poll(() => calls.includes('status')).toBe(true)
})

test('İlk grupta duraklatınca kalan sayfaları göndermeden uzak işi kapatır', async ({ page }) => {
  const path = 'tmp/pdfs/scan-100.pdf'
  test.skip(!existsSync(path), 'python scripts/hybrid_fixture.py gerekli')
  const { calls, packets, release } = await receive(page, 'frames')
  await select(page, path)
  await expect.poll(() => packets.length).toBe(1)
  await page.getByTitle('Duraklat').first().click()
  await expect(page.getByTitle('Devam et').first()).toBeVisible()
  release()
  await expect.poll(() => calls).toEqual(['reserve', 'frames', 'cancel'])
  await page.reload()
  await expect(page.getByTitle('Devam et').first()).toBeVisible()
  expect(calls).toEqual(['reserve', 'frames', 'cancel'])
  expect(packets).toHaveLength(1)
})

test('Duraklatılan iş kota yanıtı gelince içerik göndermez', async ({ page }) => {
  const { calls, packets, release } = await receive(page, 'reserve')
  await select(page)
  await expect.poll(() => calls).toEqual(['reserve'])
  await page.getByTitle('Duraklat').first().click()
  await expect(page.getByTitle('Devam et').first()).toBeVisible()
  release()
  await page.getByTitle('Devam et').first().click()
  await expect(page.getByText('3/3 sayfa hazır').first()).toBeVisible({ timeout: 20000 })
  expect(packets).toHaveLength(0)
  expect(calls.filter((c) => c === 'reserve')).toHaveLength(1)
})

test('Arka plan çalışanı kota dolduğunda hiçbir dosya göndermeden cihazda tamamlar', async ({
  page,
}) => {
  const { calls, release } = await receive(page, 'reserve', true)
  await select(page)
  release()
  await expect(page.getByText(/Kota sınırı · Cihazda tamamlandı/).first()).toBeVisible({
    timeout: 20000,
  })
  expect(calls).toEqual(['reserve'])
})

test.describe('Arka plan desteği kapalı', () => {
  test.use({ serviceWorkers: 'block' })
  test('Ön planda aktarım, tek rezervasyon ve kesintide yerel tarama korunur', async ({ page }) => {
    const { calls, release, packets } = await receive(page, 'reserve')
    await select(page, undefined, false)
    await expect.poll(() => calls, { timeout: 12000 }).toEqual(['reserve'])
    await expect(page.getByText('Arka planda yükleniyor', { exact: true })).toHaveCount(0)
    release()
    await expect(page.getByText('3/3 sayfa hazır').first()).toBeVisible({ timeout: 20000 })
    expect(packets).toHaveLength(1)
    expect(packets[0].worker).toBe(false)
    expect(packets[0].body.equals(readFileSync('public/samples/Atlas.pdf'))).toBe(true)
    expect(calls.filter((c) => c === 'reserve')).toHaveLength(1)
  })
})
