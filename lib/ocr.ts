import type { Worker as OCRWorker } from 'tesseract.js'
import type { PDFPageProxy } from 'pdfjs-dist'
import { all, type Box } from './types'
import { bitmap, canvasOf, extract, raster, type Span } from './pdf'
import { box, merge } from './geometry'
import { isolateLabels, maskNativeText } from './scan-labels'
import { printColumns } from './scan-print'
import { normalize } from './terms'

let engine: Promise<OCRWorker> | undefined
let tail: Promise<unknown> = Promise.resolve()
let timer: ReturnType<typeof setTimeout>
async function start() {
  const { createWorker, OEM, PSM } = await import('tesseract.js')
  const path = location.origin + '/runtime/ocr'
  const w = await createWorker(['tur', 'eng'], OEM.LSTM_ONLY, {
    workerPath: path + '/worker.min.js',
    corePath: path,
    langPath: path,
    gzip: false,
    workerBlobURL: false,
    cacheMethod: 'none',
    errorHandler: () => {},
  })
  await w.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT, user_defined_dpi: '150' })
  return w
}
export function readText(c: HTMLCanvasElement, area: Box = all, column = false) {
  const task = tail.then(async () => {
    clearTimeout(timer)
    try {
      const w = await (engine ??= start())
      const { PSM } = await import('tesseract.js')
      await w.setParameters({ tessedit_pageseg_mode: column ? PSM.SINGLE_BLOCK : PSM.SPARSE_TEXT })
      const { data } = await w.recognize(c, {}, { blocks: true, text: true })
      const spans: Span[] = []
      for (const b of data.blocks ?? [])
        for (const p of b.paragraphs)
          for (const line of p.lines) {
            const { x0, x1, y0, y1 } = line.bbox
            if (!line.text.trim() || line.confidence < 18) continue
            spans.push({
              text: line.text.trim(),
              r: box(
                area.x + (x0 / c.width) * area.width,
                area.y + (y0 / c.height) * area.height,
                ((x1 - x0) / c.width) * area.width,
                ((y1 - y0) / c.height) * area.height,
              ),
              confidence: Math.round(line.confidence),
            })
          }
      return { text: data.text.trim(), spans }
    } catch {
      engine = undefined
      throw Error('OCR başlatılamadı. Yerel dil dosyalarını kontrol edip tekrar deneyin.')
    } finally {
      timer = setTimeout(() => {
        void engine?.then((w) => w.terminate())
        engine = undefined
      }, 45000)
    }
  })
  tail = task.catch(() => {})
  return task
}
export function selectCanvas(c: HTMLCanvasElement, r: Box) {
  const w = c.width * r.width,
    h = c.height * r.height
  const scale = Math.min(2, Math.max(1, 900 / w), Math.sqrt(2500000 / (w * h)))
  const dest = canvasOf(w * scale + 24, h * scale + 24)
  const ctx = dest.getContext('2d')!
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, dest.width, dest.height)
  ctx.drawImage(c, c.width * r.x, c.height * r.y, w, h, 12, 12, w * scale, h * scale)
  return dest
}
export async function imageRegions(p: PDFPageProxy) {
  const { OPS, Util } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const { fnArray, argsArray } = await p.getOperatorList()
  const vp = p.getViewport({ scale: 1 })
  let m: number[] = vp.transform
  const stack: number[][] = [],
    out: Box[] = []
  for (let i = 0; i < fnArray.length; i++) {
    const f = fnArray[i],
      a = argsArray[i]
    if (f === OPS.save || f === OPS.paintFormXObjectBegin) {
      stack.push(m)
      if (f === OPS.paintFormXObjectBegin && a?.[0]) m = Util.transform(m, a[0])
    } else if (f === OPS.restore || f === OPS.paintFormXObjectEnd) m = stack.pop() ?? vp.transform
    else if (f === OPS.transform) m = Util.transform(m, a)
    else if (
      f === OPS.paintImageXObject ||
      f === OPS.paintInlineImageXObject ||
      f === OPS.paintImageXObjectRepeat
    ) {
      const [a, b, c, d, x, y] = m
      const r = box(
        (x + Math.min(0, a) + Math.min(0, c)) / vp.width,
        (y + Math.min(0, b) + Math.min(0, d)) / vp.height,
        (Math.abs(a) + Math.abs(c)) / vp.width,
        (Math.abs(b) + Math.abs(d)) / vp.height,
      )
      if (
        r.width > 0.035 &&
        r.height > 0.035 &&
        !out.some((t) => Math.abs(t.x - r.x) + Math.abs(t.y - r.y) < 0.005)
      )
        out.push(r)
    }
  }
  return out
}
// Connected, high-ink rectangular patches on a small grid, excluding recognized lines.
export function patches(canvas: HTMLCanvasElement, lines: Span[]) {
  const w = 48,
    h = 40,
    s = 6
  const tiny = canvasOf(w * s, h * s),
    ctx = tiny.getContext('2d')!
  ctx.drawImage(canvas, 0, 0, tiny.width, tiny.height)
  const pixels = ctx.getImageData(0, 0, w * s, h * s).data
  const cells = new Set<number>(),
    found: Box[] = []
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (
        lines.some(
          ({ r }) =>
            x / w <= r.x + r.width &&
            (x + 1) / w >= r.x &&
            y / h <= r.y + r.height &&
            (y + 1) / h >= r.y,
        )
      )
        continue
      let count = 0
      for (let j = 0; j < s; j++)
        for (let i = 0; i < s; i++) {
          const k = ((y * s + j) * w * s + x * s + i) * 4
          if (pixels[k] + pixels[k + 1] + pixels[k + 2] < 665) count++
        }
      if (count > 13) cells.add(y * w + x)
    }
  for (const seed of cells) {
    const queue = [seed],
      pieces: Box[] = []
    while (queue.length) {
      const n = queue.pop()!
      if (!cells.delete(n)) continue
      const x = n % w,
        y = Math.floor(n / w)
      pieces.push(box(x / w, y / h, 1 / w, 1 / h))
      if (x > 0) queue.push(n - 1)
      if (x < w - 1) queue.push(n + 1)
      queue.push(n + w, n - w)
    }
    const r = merge(pieces)
    if (pieces.length >= 26 && r.width > 0.09 && r.height > 0.09 && r.width * r.height < 0.8)
      found.push(r)
  }
  return found
}
export async function scanImage(blob: Blob) {
  const c = await bitmap(blob, 1750)
  try {
    const { spans } = await readText(c)
    const images = patches(c, spans)
    return { width: c.width, height: c.height, rotation: 0, spans, images }
  } finally {
    c.width = 0
  }
}
// Suppress dense texture only on the disposable OCR input. Leave high-contrast labels intact.
export function reduceTexture(image: ImageData) {
  const { width: w, height: h, data: d } = image
  for (let y = 0; y < h; y += 32)
    for (let x = 0; x < w; x += 32) {
      let changes = 0,
        total = 0,
        extreme = 0
      for (let j = y; j < Math.min(y + 32, h); j += 2)
        for (let i = x + 1; i < Math.min(x + 32, w); i += 2) {
          const k = 4 * (j * w + i),
            v = d[k] + d[k + 1] + d[k + 2]
          if (v < 170 || v > 600) extreme++
          if (Math.abs(v - d[k - 4] - d[k - 3] - d[k - 2]) > 62) changes++
          total++
        }
      if (changes > total * 0.31 && extreme < total * 0.06) {
        for (let j = y; j < Math.min(y + 32, h); j++)
          d.fill(255, (j * w + x) * 4, (j * w + Math.min(x + 32, w)) * 4)
      }
    }
}

async function readFigure(
  c: HTMLCanvasElement,
  area: Box,
  labels: Map<string, Span[]>,
  native?: Span[],
) {
  const ctx = c.getContext('2d')!
  if (native) maskNativeText(c, native)
  const image = ctx.getImageData(0, 0, c.width, c.height)
  // Lectures often repeat a logo or a labelled figure. Match the rendered pixels
  // including overlaid text, and the exact crop since spans use page coordinates.
  let key: string | undefined
  if (area !== all && crypto.subtle) {
    const hash = await crypto.subtle.digest('SHA-256', image.data)
    key = [
      area.x,
      area.y,
      area.width,
      area.height,
      c.width,
      c.height,
      ...new Uint32Array(hash),
    ].join('/')
    const cached = labels.get(key)
    if (cached) return cached
  }
  if (native) isolateLabels(image)
  else reduceTexture(image)
  ctx.putImageData(image, 0, 0)
  const { spans } = await readText(c, area)
  if (key && spans.length <= 100) {
    if (labels.size >= 24) labels.delete(labels.keys().next().value!)
    labels.set(key, spans)
  }
  return spans
}

export function mergeRecognizedText(native: Span[], recognized: Span[]) {
  for (const s of recognized) {
    const a = s.r
    const duplicate = native.some((t) => {
      const b = t.r
      const overlap = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y)
      if (overlap < Math.max(a.height, b.height) * 0.45) return false
      const shared = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)
      return (
        shared > 0 && (shared >= a.width * 0.65 || normalize(t.text).includes(normalize(s.text)))
      )
    })
    if (!duplicate) native.push(s)
  }
}

// Read small print at its source resolution, one column at a time. The
// preview is only for detection and for the remaining figures on the page.
export async function readColumns(p: PDFPageProxy, areas: Box[], signal?: AbortSignal) {
  const lines: Span[] = []
  for (const area of areas) {
    signal?.throwIfAborted()
    const target = Math.min(850, Math.max(650, 3200 * area.width))
    const crop = await raster(p, target, area, 0, 1_650_000, 'scan')
    try {
      const { spans } = await readText(crop, area, true)
      lines.push(...spans)
    } finally {
      crop.width = 0
    }
  }
  return lines
}

export function columnsInPreview(c: HTMLCanvasElement, images: Box[]) {
  return printColumns(c.getContext('2d')!.getImageData(0, 0, c.width, c.height), images)
}
export async function scanPage(p: PDFPageProxy, labels: Map<string, Span[]>) {
  const m = await extract(p)
  let images = await imageRegions(p)
  if (images.length || !m.spans.length) {
    const large = images.some((r) => r.width * r.height > 0.78) || !images.length
    // Photo collages share a preview. Only dense columns need a closer pass.
    const collage = !large && images.length > 2 && m.spans.length >= 5
    const areas = large || collage || images.length > 5 ? [all] : images
    for (const area of areas) {
      const c = await raster(p, area === all ? 1550 : 950, area, 0, 2_200_000, 'scan')
      try {
        if (area === all && images.length) {
          // Ignore overlaid PDF text before detecting columns. Otherwise a
          // second copy of the line can split the original text fragments.
          if (m.spans.length) maskNativeText(c, m.spans)
          const lines = await readColumns(p, columnsInPreview(c, images))
          if (lines.length) maskNativeText(c, lines)
          mergeRecognizedText(m.spans, lines)
        }
        const detected = large ? patches(c, m.spans) : []
        const spans = await readFigure(c, area, labels, collage ? m.spans : undefined)
        if (large)
          images = [
            ...images.filter((r) => r.width * r.height <= 0.78),
            ...(spans.length ? patches(c, [...m.spans, ...spans]) : detected),
          ]
        mergeRecognizedText(m.spans, spans)
      } finally {
        c.width = 0
      }
    }
  }
  return { ...m, images }
}
