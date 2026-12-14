import type { PDFDocumentProxy } from 'pdfjs-dist'
import { extract, raster, type Span } from './pdf'
import { box } from './geometry'
import { all, type Box } from './types'
import { imageRegions, patches, reduceTexture } from './ocr'
import {
  groupFrames,
  maxFrames,
  maxFrameBytes,
  maxBodyBytes,
  pageLimit,
} from '../supabase/functions/_shared/frames'

export class LocalScanRequired extends Error {}

// For slides containing many photos, isolate lettering on relatively uniform
// backgrounds. Otherwise texture becomes thousands of imaginary OCR glyphs.
// Work on the disposable render only, leaving page coordinates unchanged.
export function isolateLabels({ data, width, height }: ImageData) {
  const gray = new Uint8Array(width * height)
  for (let i = 0; i < gray.length; i++) {
    const k = i * 4
    gray[i] = (data[k] + 2 * data[k + 1] + data[k + 2]) >> 2
  }
  const hist = new Uint16Array(32)
  const tile = 32
  for (let row = 0; row < height; row += tile) {
    for (let col = 0; col < width; col += tile) {
      const bottom = Math.min(height, row + tile),
        right = Math.min(width, col + tile)
      hist.fill(0)
      let strokes = 0
      for (let y = row; y < bottom; y++) {
        const end = y * width + right
        for (let i = y * width + col; i < end; i++) {
          hist[gray[i] >> 3]++
          if (i + 2 < end && Math.abs(gray[i] - gray[i + 2]) > 64) strokes++
        }
      }
      let peak = 0,
        n = 0
      for (let b = 1; b < hist.length - 1; b++) {
        const hits = hist[b - 1] + hist[b] + hist[b + 1]
        if (hits > n) {
          n = hits
          peak = b * 8 + 4
        }
      }
      // Text has two distinct tones (ink and paper), with only a thin
      // antialiased fringe. A single broad histogram peak also fits photos.
      const area = (bottom - row) * (right - col)
      let ink = 0,
        second = 0
      for (let b = 1; b < hist.length - 1; b++) {
        const tone = b * 8 + 4
        if (Math.abs(peak - tone) < 88) continue
        const hits = hist[b - 1] + hist[b] + hist[b + 1]
        if (hits > ink) {
          ink = hits
          second = tone
        }
      }
      const keep = strokes >= 6 && n + ink >= area * 0.86 && ink >= Math.max(3, (area - n) * 0.32)
      if (second > 225 && ink > area * 0.2) peak = second
      for (let y = row; y < bottom; y++) {
        const end = y * width + right
        for (let i = y * width + col; i < end; i++) {
          const k = i * 4
          const shade = keep ? 255 - 2 * Math.max(0, Math.abs(peak - gray[i]) - 40) : 255
          data[k] = data[k + 1] = data[k + 2] = shade
        }
      }
    }
  }
}

// PDF.js records three normalized corners per painted image, even for
// rotated or clipped images. Recover the fourth corner before taking bounds.
export function renderedImages(points: ArrayLike<number> | null) {
  const images: Box[] = []
  if (!points || points.length % 6) return images
  for (let i = 0; i < points.length; i += 6) {
    const x = points[i],
      y = points[i + 1],
      u = points[i + 2],
      v = points[i + 3],
      a = points[i + 4],
      b = points[i + 5]
    const left = Math.min(x, u, a, u + a - x),
      top = Math.min(y, v, b, v + b - y)
    const r = box(
      left,
      top,
      Math.max(x, u, a, u + a - x) - left,
      Math.max(y, v, b, v + b - y) - top,
    )
    if (
      r.width > 0.035 &&
      r.height > 0.035 &&
      !images.some((t) => Math.abs(t.x - r.x) + Math.abs(t.y - r.y) < 0.005)
    )
      images.push(r)
  }
  return images
}

async function encodeFrame(
  c: HTMLCanvasElement,
  spans: Span[],
  photographic: boolean,
  targetBytes: number,
) {
  const ctx = c.getContext('2d')!
  // The native text is more precise than OCR. Mask those glyphs on the
  // temporary canvas so they cannot be counted twice or slow the scanner.
  ctx.fillStyle = '#fff'
  for (const { r } of spans)
    ctx.fillRect(
      r.x * c.width - 1,
      r.y * c.height - 1,
      r.width * c.width + 2,
      r.height * c.height + 2,
    )
  const data = ctx.getImageData(0, 0, c.width, c.height)
  if (photographic) isolateLabels(data)
  else reduceTexture(data)
  ctx.putImageData(data, 0, 0)
  const jpeg = (quality: number) =>
    new Promise<Blob>((resolve, reject) =>
      c.toBlob(
        (value) =>
          value?.type === 'image/jpeg' ? resolve(value) : reject(new LocalScanRequired()),
        'image/jpeg',
        quality,
      ),
    )
  // Spend unused space on later pages. Only recompress a dense image
  // when it would take more than its share of the remaining transfer.
  const full = await jpeg(0.91)
  if (full.size <= targetBytes) return full
  const medium = await jpeg(0.78)
  if (medium.size <= targetBytes) return medium
  return jpeg(0.65)
}

// Keep native text, source coordinates and the original PDF on this device.
// Only a bounded copy of the OCR input can leave it.
export async function preparePages(
  pdf: PDFDocumentProxy,
  signal: AbortSignal,
  progress: (page: number) => Promise<void>,
) {
  if (pdf.numPages > pageLimit) throw new LocalScanRequired()
  const layouts = []
  const frames: (Blob | null)[] = []
  let total = 8 + 4 * pdf.numPages,
    imagesSeen = 0,
    metadata = 0
  for (let num = 1; num <= pdf.numPages; num++) {
    signal.throwIfAborted()
    const page = await pdf.getPage(num)
    try {
      const layout = await extract(page)
      // On short, image-heavy PDFs, requesting a separate operator list
      // decodes the same photos twice. Record their positions during paint.
      // Long text documents instead skip rendering text-only pages entirely.
      const record = pdf.numPages <= maxFrames
      let images = record ? [] : await imageRegions(page)
      let frame: Blob | null = null
      if (record || images.length || !layout.spans.length) {
        if (imagesSeen >= maxFrames) throw new LocalScanRequired()
        signal.throwIfAborted()
        const c = await raster(page, 1550, all, 0, 2_200_000, record ? 'scanImages' : 'scan')
        try {
          if (record) {
            images = renderedImages(page.imageCoordinates)
            if (!images.length && layout.spans.length) images = await imageRegions(page)
          }
          if (images.length || !layout.spans.length) {
            imagesSeen++
            const photographic = images.length > 2 && layout.spans.length >= 5
            if (!images.length || images.some((r) => r.width * r.height > 0.78)) {
              images = [
                ...images.filter((r) => r.width * r.height <= 0.78),
                ...patches(c, layout.spans),
              ]
            }
            signal.throwIfAborted()
            const remaining = Math.min(pdf.numPages - num + 1, maxFrames - imagesSeen + 1)
            const targetBytes = Math.min(maxFrameBytes, (maxBodyBytes - total) / remaining)
            frame = await encodeFrame(c, layout.spans, photographic, targetBytes)
            total += frame.size
            if (frame.size > maxFrameBytes || total > maxBodyBytes) throw new LocalScanRequired()
          }
        } finally {
          c.width = 0
        }
      }
      frames.push(frame)
      const entry = { ...layout, images, visual: frame !== null }
      metadata += JSON.stringify(entry).length
      if (metadata > 8_000_000) throw new LocalScanRequired()
      layouts.push(entry)
    } finally {
      page.cleanup()
    }
    if (num === 1 || num === pdf.numPages || num % Math.ceil(pdf.numPages / 80) === 0)
      await progress(num)
  }
  if (!imagesSeen) return null
  try {
    return { packets: groupFrames(frames), layouts }
  } catch {
    throw new LocalScanRequired()
  }
}
