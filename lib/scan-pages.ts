import type { PDFDocumentProxy } from 'pdfjs-dist'
import { extract, raster, type Span } from './pdf'
import { box } from './geometry'
import { all, type Box } from './types'
import { isolateLabels, maskNativeText } from './scan-labels'
import { printColumns } from './scan-print'
import { imageRegions, patches, reduceTexture } from './ocr'
import {
  groupFrames,
  maxFrames,
  maxFrameBytes,
  maxBodyBytes,
  pageLimit,
} from '../supabase/functions/_shared/frames'

export class LocalScanRequired extends Error {}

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
  images: Box[],
  photographic: boolean,
  targetBytes: number,
) {
  const ctx = c.getContext('2d')!
  maskNativeText(c, spans)
  const data = ctx.getImageData(0, 0, c.width, c.height)
  // Only coordinates are saved locally. Fine print is read from the
  // original after sync, without uploading any additional frames.
  const columns = images.length ? printColumns(data, images) : []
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
  if (full.size <= targetBytes) return { file: full, columns }
  const medium = await jpeg(0.78)
  return { file: medium.size <= targetBytes ? medium : await jpeg(0.65), columns }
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
      let columns: Box[] | undefined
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
            const encoded = await encodeFrame(c, layout.spans, images, photographic, targetBytes)
            frame = encoded.file
            if (encoded.columns.length) columns = encoded.columns
            total += frame.size
            if (frame.size > maxFrameBytes || total > maxBodyBytes) throw new LocalScanRequired()
          }
        } finally {
          c.width = 0
        }
      }
      frames.push(frame)
      const entry = { ...layout, images, columns, visual: frame !== null }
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
