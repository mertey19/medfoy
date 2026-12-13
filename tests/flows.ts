import { expect, type Page } from '@playwright/test'
export const btn = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
export const raw =
  'Hangisi yanlıştır?\nA) Bahçede üç mor halka vardır.\nB) Göl kıyısında turuncu kare bulunur.\nC) Koruda beş mor yıldız görülmez.'
export async function garden(p: Page) {
  p.on('pageerror', (e) => console.log(e.message.slice(0, 160)))
  await p.goto('/')
  await expect(btn(p, 'Şık Otopsisi')).toBeVisible()
  await p.locator('#files').setInputFiles('tmp/pdfs/garden.pdf')
  await expect(p.getByText(/4\/4 sayfa hazır/).first()).toBeVisible({ timeout: 20000 })
}
