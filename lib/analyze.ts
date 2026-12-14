import type { Note } from './types'
import { regions } from './regions'
import { scanPage, scanImage } from './ocr'
import type { Span } from './pdf'
import type { PDFDocumentProxy } from 'pdfjs-dist'

export function createAnalyzer(note: Note, pdf: PDFDocumentProxy | null, blob: Blob) {
  const labels = new Map<string, Span[]>()
  return async (num: number) => {
    const p = await pdf?.getPage(num)
    try {
      const m = p ? await scanPage(p, labels) : await scanImage(blob)
      return regions(note, num, m, m.spans, m.images)
    } finally {
      p?.cleanup()
    }
  }
}
