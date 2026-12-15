import { expect, test } from '@playwright/test'
test.skip(process.env.MODELS !== '1', 'Opt-in download')
test.setTimeout(420000)
test('Gerçek MiniLM ve CLIP modelleri', async ({ page, context }) => {
  page.on('console', (m) => {
    if (['error', 'warning'].includes(m.type())) console.log(m.text().slice(0, 240))
  })
  page.on('requestfailed', (r) => console.log(new URL(r.url()).hostname, r.failure()?.errorText))
  page.on('response', (r) => {
    if (r.url().includes('huggingface.co/'))
      console.log(r.status(), r.url().split('?')[0].slice(0, 120))
  })
  await page.goto('/')
  await page.locator('#files').setInputFiles('tmp/pdfs/lab.pdf')
  await expect(page.getByText(/12\/12 sayfa hazır/)).toBeVisible({ timeout: 30000 })
  await page.getByRole('button', { name: 'Ayarlar ve yedekleme' }).click()
  for (const i of [0, 1]) {
    const btn = page.getByRole('button', { name: 'İndir ve dizinle' }).first()
    await btn.click()
    await expect(page.getByRole('status').last()).toHaveText(
      i === 0 ? /sayfa dizinde|açılamadı|yok|kapandı/ : /bölge dizinde|açılamadı|yok|kapandı/,
      { timeout: 180000 },
    )
    const status = await page.getByRole('status').last().innerText()
    console.log(i, status)
    expect(status).toContain(i === 0 ? '12 sayfa dizinde' : 'bölge dizinde')
  }
  await page.getByRole('button', { name: 'Kapat', exact: true }).click()
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true))
  await context.setOffline(true)
  await page.reload()
  for (const [query, num] of [
    ['The liver card is on an open shelf', 1],
    ['orange oval on white background', 8],
    ['blue circular shape', 9],
  ] as const) {
    await page.getByLabel('Arama', { exact: true }).fill(query)
    await page.getByRole('button', { name: 'Kaynağı bul', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Kaynağı bul', exact: true })).toBeEnabled({
      timeout: 25000,
    })
    const first = await page
      .getByTestId('crop')
      .first()
      .getAttribute('data-page', { timeout: 4000 })
      .catch(() => null)
    console.log(query, num, first)
    expect.soft(first).toBe(String(num))
  }
})
