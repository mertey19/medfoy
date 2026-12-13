import type { Note } from './types'
import { regions } from './regions'
import { scanPage, scanImage } from './ocr'
import type { PDFDocumentProxy } from 'pdfjs-dist'
export async function analyze(note: Note, num: number, pdf: PDFDocumentProxy | null, blob: Blob) {
  const p = await pdf?.getPage(num)
  try {
    const m = p ? await scanPage(p) : await scanImage(blob)
    return regions(note, num, m, m.spans, m.images)
  } finally {
    p?.cleanup()
  }
}
