import { test, expect } from '@playwright/test'
import { btn, garden, raw } from './flows'
for (const [width, height] of [
  [1440, 940],
  [1024, 768],
  [390, 844],
])
  test('V2 ekranı ve geri dönüş · ' + width, async ({ page: p }) => {
    await p.setViewportSize({ width, height })
    await garden(p)
    await btn(p, 'Şık Otopsisi').click()
    await p.getByRole('textbox', { name: 'Soru metnini yapıştır' }).fill(raw)
    await btn(p, 'Kaydet ve incele').click()
    await p.getByRole('button', { name: /C Koruda/ }).click()
    await btn(p, 'Emin değildim').click()
    await btn(p, 'Yanıtı kaydet').click()
    const c = p.locator('.proof').nth(2)
    await c.getByText(/Kanıtları incele/).click()
    await expect(c.locator('.evidenceList canvas').first()).toBeVisible()
    await c.scrollIntoViewIfNeeded()
    const container = p.locator('main')
    const before = await container.evaluate((el) => el.scrollTop)
    await p.screenshot({ path: 'tmp/question-' + width + '.png' })
    expect(await container.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBeTruthy()
    await c.locator('.citation').first().click()
    await expect(p.locator('.reader .highlight')).toBeVisible()
    const buttons = p.locator('.reader .shortcuts button')
    expect(
      await buttons.evaluateAll((list) => list.every((el) => el.scrollWidth <= el.clientWidth + 1)),
    ).toBeTruthy()
    await p.locator('.reader').getByText('Sınav haritası').click()
    await expect(p.locator('.thumbGrid button')).toHaveCount(4)
    await p.screenshot({ path: 'tmp/map-' + width + '.png' })
    expect(await container.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBeTruthy()
    await btn(p, 'Geri').click()
    await btn(p, 'Okuyucuyu kapat').click()
    await expect(p.getByText(/Yanıtın C/)).toBeVisible()
    await expect(c.locator('.evidenceList canvas').first()).toBeVisible()
    const offset = await container.evaluate((el) => el.scrollTop)
    console.log(width, 'konum öncesi / sonrası', before, offset)
    expect(Math.abs(before - offset)).toBeLessThan(65)
  })
