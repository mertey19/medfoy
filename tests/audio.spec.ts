import { test, expect } from '@playwright/test'
import { existsSync } from 'node:fs'
import { btn } from './flows'
for (const voice of [true, false])
  test(
    'A B A · ' + (voice ? 'Gerçek yerel ASR' : 'VTT') + ' · saniye ve silme',
    async ({ page: p }) => {
      test.skip(!existsSync('tmp/pdfs/lecture.wav') || (voice && !process.env.MODELS))
      test.setTimeout(180000)
      const outgoing: string[] = []
      p.on('request', (r) => {
        const u = new URL(r.url())
        if (
          r.method() === 'POST' ||
          (u.protocol.startsWith('http') &&
            u.hostname !== '127.0.0.1' &&
            (!voice || r.method() !== 'GET'))
        )
          outgoing.push(u.hostname)
      })
      p.on('pageerror', (e) => console.log(e.message.slice(0, 140)))
      await p.goto('/')
      await expect(btn(p, 'Şık Otopsisi')).toBeVisible()
      await p.locator('#files').setInputFiles('tmp/pdfs/voice.pdf')
      await expect(p.getByText(/2\/2 sayfa hazır/).first()).toBeVisible()
      await btn(p, 'Kütüphane').click()
      await btn(p, 'Ders kaydı').click()
      await p.getByRole('combobox', { name: 'Konuşma dili' }).selectOption('english')
      await p.getByLabel('Kaydı kullanma iznim var').check()
      await p.getByLabel('İzinli ses dosyası').setInputFiles('tmp/pdfs/lecture.wav')
      if (voice) {
        await btn(p, 'Konuşma modelini indir').click()
        await expect(btn(p, 'Sesi cihazda çöz').or(p.getByText(/Konuşma modeli hata/))).toBeVisible(
          { timeout: 115000 },
        )
        const error = p.getByText(/Konuşma modeli hata/)
        if (await error.count()) throw Error((await error.first().textContent())!)
        if (process.env.PROD) {
          await p.waitForFunction(() => !!navigator.serviceWorker.controller)
          await p.context().setOffline(true)
        }
        await btn(p, 'Sesi cihazda çöz').click()
      } else await p.getByLabel('VTT veya SRT içe aktar').setInputFiles('tmp/pdfs/lecture.vtt')
      await expect(p.getByTestId('speechState')).toContainText('15.0 / 15.0', { timeout: 48000 })
      const rows = p.locator('.segment')
      console.log(
        'pages',
        await rows.locator('.citation').allTextContents(),
        'time',
        await rows.locator('.outline').allTextContents(),
      )
      await expect(rows).toHaveCount(3)
      for (const [i, v] of [1, 2, 1].entries())
        await expect(rows.nth(i).locator('.citation')).toContainText('s. ' + v)
      await rows.first().getByText('Önemli').click()
      await rows.first().locator('.citation').click()
      await p.locator('.reader').getByText('Ders kaydı').click()
      const filtered = p.locator('.v2:visible .segment')
      await expect(filtered).toHaveCount(2)
      await filtered.last().locator('.outline').click()
      const second = await p
        .locator('.v2:visible audio')
        .evaluate((el: HTMLAudioElement) => el.currentTime)
      console.log('A2 sapması', Math.abs(second - 10))
      expect(Math.abs(second - 10)).toBeLessThan(1.21)
      await filtered.last().getByText('Bağlantıyı düzelt').click()
      await p
        .getByRole('textbox', { name: 'Döküm' })
        .fill('The blue mountain is covered with snow.')
      await btn(p, 'Aralığı kaydet').click()
      await expect(filtered.last().getByText('Öğrenci düzeltmesi')).toBeVisible()
      p.once('dialog', (d) => d.accept())
      await btn(p, 'Kaydı sil').click()
      await expect(p.locator('audio')).toHaveCount(0)
      expect(outgoing).toEqual([])
    },
  )
