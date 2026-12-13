import { paint } from './pdf'
import type { Block, Note } from './types'
import { db } from './storage'
import { normalize } from './terms'
export type Print = { shape: number[]; colors: number[] }
const hues = [
  'kirmizi',
  'turuncu',
  'sari',
  'yesil',
  'yesil',
  'turkuaz',
  'turkuaz',
  'mavi',
  'mavi',
  'mor',
  'mor',
  'pembe',
  'siyah',
  'gri',
  'beyaz',
]
function hue(r: number, g: number, b: number) {
  const mx = Math.max(r, g, b),
    d = mx - Math.min(r, g, b)
  if (d < 20) return mx < 60 ? 12 : mx > 220 ? 14 : 13
  const h = mx === r ? (g - b) / d : mx === g ? 2 + (b - r) / d : 4 + (r - g) / d
  return Math.round((h + 6) * 2) % 12
}
export function pixels(canvas: HTMLCanvasElement): Print {
  const c = document.createElement('canvas')
  c.width = c.height = 96
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, 96, 96)
  ctx.drawImage(canvas, 0, 0, 96, 96)
  const rgb = ctx.getImageData(0, 0, 96, 96).data
  const colors = Array<number>(15).fill(0)
  let x0 = 96,
    y0 = 96,
    x1 = 0,
    y1 = 0
  for (let i = 0; i < rgb.length; i += 4) {
    const j = hue(rgb[i], rgb[i + 1], rgb[i + 2])
    colors[j]++
    if (j === 14) continue
    const x = (i / 4) % 96,
      y = Math.floor(i / 384)
    x0 = Math.min(x, x0)
    x1 = Math.max(x, x1)
    y0 = Math.min(y, y0)
    y1 = Math.max(y, y1)
  }
  if (x0 > x1) {
    x0 = y0 = 0
    x1 = y1 = 95
  }
  const shape = Array<number>(256).fill(0),
    counts = shape.slice()
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const cell =
          Math.floor(((y - y0) * 16) / (y1 - y0 + 1)) * 16 +
          Math.floor(((x - x0) * 16) / (x1 - x0 + 1)),
        i = (y * 96 + x) * 4
      counts[cell]++
      shape[cell] += 1 - (rgb[i] + rgb[i + 1] + rgb[i + 2]) / 765
    }
  return {
    shape: shape.map((s, i) => Math.round((255 * s) / (counts[i] || 1))),
    colors: colors.map((v) => v / 9216),
  }
}
export function compare(a: Print, b: Print) {
  let change = 0,
    power = 0
  for (let i = 0; i < 256; i++) {
    change += Math.abs(a.shape[i] - b.shape[i])
    power += Math.max(a.shape[i], b.shape[i])
  }
  const shape = power ? 1 - change / power : 0
  const color = a.colors.reduce((s, v, i) => s + Math.min(v, b.colors[i]), 0)
  return { shape, color }
}
export async function visualPrint(n: Note, b: Block, signal: AbortSignal) {
  const id = 'pixels:' + n.id + ':' + b.pageNumber + ':' + JSON.stringify(b.rects[0])
  const prev = await db.jobs.get(id)
  if (prev) return prev.value as Print
  const c = await paint(n, b.pageNumber, 380, b.rects[0], 0, signal)
  const value = pixels(c)
  c.width = 0
  await db.jobs.put({ id, value })
  return value
}
export function match(b: Block, item: Print, query: string, input?: Print, model = 0) {
  const q = normalize(query),
    words = q.split(' ').filter((v) => v.length > 2)
  const reasons: string[] = []
  let score = 0
  const r = b.rects[0],
    x = r.x + r.width / 2,
    y = r.y + r.height / 2
  if (input) {
    const { shape, color } = compare(input, item)
    score += shape * 9 + color * 1.7
    if (shape > 0.69) reasons.push('Piksel deseni ve biçim')
    if (color > 0.76) reasons.push('Renk dağılımı')
  }
  const names = [...new Set(hues.filter((h, i) => q.includes(h) && item.colors[i] > 0.025))]
  if (names.length) {
    score += 2
    reasons.push('Renk · ' + names.join(', '))
  }
  const title = normalize(b.context),
    ocr = normalize(b.text + ' ' + b.tags.join(' '))
  for (const [name, str] of [
    ['Başlık veya çevre', title],
    ['Etiket', ocr],
  ]) {
    const common = words.filter((w) => !hues.includes(w) && str.includes(w))
    if (common.length) {
      score += common.length
      reasons.push(name + ' · ' + common.join(', '))
    }
  }
  if (model) {
    reasons.push('Yerel görsel model')
    score += model
  }
  const place =
    (q.includes('sag') && x > 0.53) ||
    (q.includes('sol') && x < 0.47) ||
    (q.includes('ust') && y < 0.47) ||
    (q.includes('alt') && y > 0.53)
  if (place) {
    score += 0.35
    reasons.push('Yerleşim')
  }
  if (!reasons.length && input) reasons.push('Zayıf piksel benzerliği')
  if (reasons.length === 1 && reasons[0].startsWith('Renk')) reasons[0] = 'Yalnızca renk benziyor'
  return { b, score, reasons }
}
