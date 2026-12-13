import { test, expect, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import sharp from 'sharp'
import { btn } from './flows'

test('MedFöy amblemi, menü ve mobil üst çubuk', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('Kütüphaneni oluştur')).toBeVisible()
  const menu = btn(page, 'Kütüphane menüsü')
  const brand = page.locator('.brand:visible')
  const mark = brand.locator('.brandMark')
  for (const [width, height] of [
    [1440, 940],
    [960, 900],
    [725, 737],
    [390, 844],
    [320, 640],
  ]) {
    await page.setViewportSize({ width, height })
    await expect(menu).toHaveAttribute('aria-expanded', String(width > 960))
    await expect(brand).toHaveCount(1)
    await expect(brand).toHaveText('MedFöy')
    await expect(mark).toBeInViewport({ ratio: 1 })
    const size = width > 960 ? 41 : 32
    await expect(mark).toHaveCSS('width', size + 'px')
    await expect(mark).toHaveCSS('height', size + 'px')
    const logo = await mark.evaluate(async (el) => {
      const img = new Image()
      img.src = getComputedStyle(el).backgroundImage.split('"')[1]
      await img.decode()
      return (await fetch(img.src)).text()
    })
    expect(logo.trim()).toBe(readFileSync('app/icon.svg', 'utf8').trim())
    await expect(btn(page, 'Yardım')).toBeInViewport({ ratio: 1 })
    await expect(page.locator('header')).toHaveJSProperty('scrollLeft', 0)
    expect(await page.locator('header').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
    if (width === 1440) {
      await menu.click()
      await expect(page.locator('header .brandMark')).toBeVisible()
      await expect(menu).toHaveAttribute('title', 'Kütüphaneyi göster')
      await menu.click()
      await expect(menu).toHaveAttribute('title', 'Kütüphaneyi gizle')
    }
    if (width === 725) {
      await btn(page, 'Koyu tema').click()
      await menu.click()
      await expect(page.locator('.sidebar .brandMark')).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(page.locator('header .brandMark')).toBeVisible()
    }
  }
})

async function readIcons(page: Page) {
  return page.evaluate(async () => {
    const links = Array.from(
      document.querySelectorAll<HTMLLinkElement>('link[rel="icon"],link[rel="apple-touch-icon"]'),
    )
    const manifestUrl = document.querySelector<HTMLLinkElement>('link[rel="manifest"]')!.href
    const manifest = await (await fetch(manifestUrl, { cache: 'no-store' })).json()
    const paths = new Set<string>([
      ...links.map((link) => link.href),
      ...manifest.icons.map((icon: { src: string }) => new URL(icon.src, manifestUrl).href),
    ])
    const icons = await Promise.all(
      [...paths].map(async (url) => {
        const response = await fetch(url, { cache: 'no-store' })
        const blob = await response.blob()
        const image = new Image()
        image.src = URL.createObjectURL(blob)
        try {
          await image.decode()
          const fingerprint = Array.from(
            new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())),
          )
          return {
            path: new URL(url).pathname,
            ok: response.ok,
            type: blob.type,
            width: image.naturalWidth,
            height: image.naturalHeight,
            fingerprint,
          }
        } finally {
          URL.revokeObjectURL(image.src)
        }
      }),
    )
    return {
      head: links.map((link) => [link.rel, new URL(link.href).pathname]),
      manifest: manifest.icons,
      icons,
    }
  })
}

test('Sekme, Apple ve PWA simgeleri çevrimdışıyken de açılır', async ({ page, context }) => {
  test.skip(!process.env.PROD, 'Üretim servis çalışanı gerekiyor')
  await page.goto('/')
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 30000 })
  const online = await readIcons(page)
  expect(online.head).toEqual(
    expect.arrayContaining([
      ['icon', '/favicon.ico'],
      ['icon', '/icon.svg'],
      ['apple-touch-icon', '/apple-icon.png'],
    ]),
  )
  expect(online.manifest).toContainEqual(
    expect.objectContaining({ purpose: 'maskable', sizes: '512x512' }),
  )
  for (const [path, size] of [
    ['/apple-icon.png', 180],
    ['/icons/medfoy-192.png', 192],
    ['/icons/medfoy-512.png', 512],
    ['/icons/medfoy-maskable.png', 512],
  ] as const) {
    expect(online.icons).toContainEqual(
      expect.objectContaining({ path, ok: true, type: 'image/png', width: size, height: size }),
    )
  }
  expect(online.icons.every((icon) => icon.ok && icon.type.startsWith('image/'))).toBe(true)
  const url = page.url()
  await page.close()
  await context.setOffline(true)
  const offline = await context.newPage()
  await offline.goto(url)
  expect(await readIcons(offline)).toEqual(online)
  await expect(offline.locator('.sidebar .brandMark')).toBeVisible()
})

test('ICO içindeki üç çözünürlük ayrı ayrı okunuyor', async () => {
  const file = readFileSync('app/favicon.ico')
  expect(file.readUInt16LE(2)).toBe(1)
  expect(file.readUInt16LE(4)).toBe(3)
  for (const [index, size] of [16, 32, 48].entries()) {
    const entry = 6 + 16 * index
    expect(file[entry]).toBe(size)
    expect(file[entry + 1]).toBe(size)
    const length = file.readUInt32LE(entry + 8)
    const offset = file.readUInt32LE(entry + 12)
    const { info } = await sharp(file.subarray(offset, offset + length))
      .raw()
      .toBuffer({ resolveWithObject: true })
    expect([info.width, info.height]).toEqual([size, size])
  }
})
