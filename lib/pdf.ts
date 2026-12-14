import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import { all, type Note, type Box } from './types'
import { positionText } from '../supabase/functions/scan/coordinates'
import { original } from './storage'
export type Span = { text: string; r: Box; confidence?: number }
const pixels = 22_000_000
export async function openPdf(blob: Blob, { prepareForOcr = false } = {}) {
  const pdf = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const base = location.origin + '/runtime/'
  pdf.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.mjs'
  const chunk = 524288
  let closed = false
  class Ranges extends pdf.PDFDataRangeTransport {
    requestDataRange(begin: number, end: number) {
      blob
        .slice(begin, end)
        .arrayBuffer()
        .then((buf) => {
          if (!closed) this.onDataRange(begin, new Uint8Array(buf))
        })
        .catch(() => {
          if (!closed) this.onDataRange(begin, null)
        })
    }
    abort() {
      closed = true
    }
  }
  const range = new Ranges(
    blob.size,
    new Uint8Array(await blob.slice(0, chunk).arrayBuffer()),
    true,
  )
  const task = pdf.getDocument({
    range,
    rangeChunkSize: chunk,
    disableStream: true,
    disableAutoFetch: true,
    stopAtErrors: true,
    maxImageSize: pixels,
    // Sequential scan renders do a full pixel readback. Avoid retaining
    // per-photo GPU bitmaps on memory-limited devices during preparation.
    isOffscreenCanvasSupported: prepareForOcr ? false : undefined,
    canvasMaxAreaInBytes: 32 * 1024 * 1024,
    cMapPacked: true,
    cMapUrl: base + 'cmaps/',
    standardFontDataUrl: base + 'standard_fonts/',
    wasmUrl: base + 'wasm/',
    iccUrl: base + 'iccs/',
    enableXfa: false,
  })
  try {
    return await task.promise
  } catch (err) {
    await task.destroy()
    throw err
  }
}
export async function extract(page: PDFPageProxy) {
  const { Util } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const vp = page.getViewport({ scale: 1 })
  const { items, styles } = await page.getTextContent()
  const spans: Span[] = []
  for (const item of items) {
    if (!('str' in item) || !item.str.trim()) continue
    const m = Util.transform(vp.transform, item.transform)
    const r = positionText(
      m,
      item.width,
      item.height,
      page.userUnit,
      styles[item.fontName],
      vp.width,
      vp.height,
    )
    if (r.width > 0 && r.height > 0) spans.push({ r, text: item.str })
  }
  return { width: vp.width, height: vp.height, rotation: vp.rotation, spans }
}
export function canvasOf(width: number, height: number) {
  const c = document.createElement('canvas')
  c.width = Math.ceil(width)
  c.height = Math.ceil(height)
  return c
}
function dimensions(w: number, h: number, desired: number, crop: Box, budget: number) {
  if (!Number.isFinite(w + h) || w <= 0 || h <= 0 || Math.max(w / h, h / w) > 80)
    throw Error('Geçersiz sayfa ölçüleri.')
  const cw = w * crop.width,
    ch = h * crop.height
  const scale = Math.min(desired / cw, 4096 / cw, 4096 / ch, Math.sqrt(budget / (cw * ch)))
  return { scale, canvas: canvasOf(cw * scale, ch * scale) }
}
export async function raster(
  page: PDFPageProxy,
  target: number,
  crop = all,
  angle = 0,
  budget = 4_500_000,
  purpose: 'reader' | 'scan' | 'scanImages' = 'reader',
) {
  const rotation = (page.rotate + angle) % 360
  const { width, height } = page.getViewport({ scale: 1, rotation })
  const { scale, canvas } = dimensions(width, height, target, crop, budget)
  const viewport = page.getViewport({
    scale,
    rotation,
    offsetX: -width * scale * crop.x,
    offsetY: -height * scale * crop.y,
  })
  if (purpose !== 'reader') canvas.dataset.medfoyScan = '1'
  if (purpose === 'scanImages') canvas.getContext('2d', { willReadFrequently: true })
  try {
    await page.render({ canvas, viewport, recordImages: purpose === 'scanImages' }).promise
    return canvas
  } catch (err) {
    canvas.width = 0
    throw err
  }
}
export async function identify(file: Blob): Promise<Note['kind']> {
  const bytes = new Uint8Array(await file.slice(0, 1024).arrayBuffer())
  if (bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71) return 'png'
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'jpeg'
  if (new TextDecoder().decode(bytes).includes('%PDF-')) return 'pdf'
  throw Error('PDF, PNG veya JPEG seçin. Diğer dosyaları önce PDF olarak dışa aktarın.')
}
export async function imageDimensions(blob: Blob) {
  const data = new DataView(await blob.slice(0, 2 ** 19).arrayBuffer())
  let w = 0,
    h = 0
  if (data.getUint32(0) === 0x89504e47) {
    w = data.getUint32(16)
    h = data.getUint32(20)
  } else
    for (let i = 2; i + 9 < data.byteLength;) {
      if (data.getUint8(i++) !== 255) break
      const marker = data.getUint8(i++)
      if ([192, 193, 194, 195, 197, 198, 199, 201, 202, 203, 205, 206, 207].includes(marker)) {
        h = data.getUint16(i + 3)
        w = data.getUint16(i + 5)
        break
      }
      i += data.getUint16(i)
    }
  if (!w || !h || w * h > pixels)
    throw Error(
      'Görsel boyutu okunamadı veya 22 megapiksel sınırını aşıyor. Küçültüp yeniden ekleyin.',
    )
  return { w, h }
}
export async function bitmap(blob: Blob, target: number, crop = all, angle = 0) {
  await imageDimensions(blob)
  const b = await createImageBitmap(blob)
  try {
    const w = angle % 180 ? b.height : b.width,
      h = angle % 180 ? b.width : b.height
    const { canvas, scale } = dimensions(w, h, target, crop, 4_500_000)
    const ctx = canvas.getContext('2d')!
    ctx.scale(scale, scale)
    ctx.translate(w * (0.5 - crop.x), h * (0.5 - crop.y))
    ctx.rotate((angle * Math.PI) / 180)
    ctx.drawImage(b, -b.width / 2, -b.height / 2)
    return canvas
  } finally {
    b.close()
  }
}
// Serialize reader paints and keep a single range-backed document open.
let cached: { hash: string; pdf: PDFDocumentProxy } | undefined
let queue: Promise<unknown> = Promise.resolve(),
  idle: ReturnType<typeof setTimeout>
export function paint(
  note: Note,
  num: number,
  target: number,
  crop: Box,
  angle: number,
  signal?: AbortSignal,
) {
  const job = queue.then(async () => {
    signal?.throwIfAborted()
    clearTimeout(idle)
    if (cached && cached.hash !== note.hash) {
      const old = cached
      cached = undefined
      await old.pdf.loadingTask.destroy()
    }
    if (note.kind !== 'pdf') return bitmap(await original(note), target, crop, angle)
    cached ??= { hash: note.hash, pdf: await openPdf(await original(note)) }
    const pdf = cached.pdf
    try {
      const page = await pdf.getPage(num)
      try {
        return await raster(page, target, crop, angle)
      } finally {
        page.cleanup()
      }
    } finally {
      idle = setTimeout(() => {
        if (cached?.pdf === pdf) {
          cached = undefined
          void pdf.loadingTask.destroy()
        }
      }, 30000)
    }
  })
  queue = job.catch(() => {})
  return job
}
