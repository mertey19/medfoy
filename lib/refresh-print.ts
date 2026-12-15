import { columnsInPreview, mergeRecognizedText, readColumns } from './ocr'
import { openPdf, raster, type Span } from './pdf'
import { db, original } from './storage'
import { invalidateTextIndex } from './database'
import { normalize } from './terms'
import { all, pageKey, type Note, type Scan } from './types'

// Append instead of rebuilding regions. Saved evidence, tags and corrections
// all refer to the original block IDs, including those of neighbouring lines.
export function appendPrint(scan: Scan, lines: Span[]) {
  const pictures = scan.blocks.filter((b) => b.regionType === 'picture')
  const existing: Span[] = scan.blocks
    .filter((b) => b.regionType !== 'picture' && (b.text || b.corrected))
    .flatMap((b) => b.rects.map((r) => ({ r, text: b.text })))
  const before = existing.length
  mergeRecognizedText(existing, lines)
  let added = 0
  for (const line of existing.slice(before)) {
    const x = line.r.x + line.r.width / 2
    const y = line.r.y + line.r.height / 2
    const image = pictures.find((b) =>
      b.rects.some((r) => x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height),
    )
    if (!image) continue
    const evidenceId = scan.key + '.print.' + scan.blocks.length
    scan.blocks.push({
      ...image,
      evidenceId,
      regionType: 'label',
      original: line.text,
      text: line.text,
      normalized: normalize(line.text),
      confidence: line.confidence ?? null,
      rects: [line.r],
      tags: [],
      corrected: false,
      parentRegionId: image.evidenceId,
      related: [image.evidenceId],
      context: '',
    })
    image.related.push(evidenceId)
    added++
  }
  return added
}

export async function refreshPrint(note: Note, signal: AbortSignal, progress: (n: number) => void) {
  const pdf = await openPdf(await original(note), { prepareForOcr: true })
  let count = 0
  try {
    for (let n = 1; n <= pdf.numPages; n++) {
      signal.throwIfAborted()
      progress(n)
      const key = pageKey(note.id, n)
      const saved = await db.pages.get(key)
      if (!saved || saved.blocks[0]?.versionHash !== note.hash) break
      const images = saved.blocks.filter((b) => b.regionType === 'picture').flatMap((b) => b.rects)
      if (!images.length) continue
      const p = await pdf.getPage(n)
      try {
        const c = await raster(p, 1550, all, 0, 2_200_000, 'scan')
        const areas = columnsInPreview(c, images)
        c.width = 0
        if (!areas.length) continue
        const lines = await readColumns(p, areas, signal)
        signal.throwIfAborted()
        if (!lines.length) continue
        // Re-read inside the transaction to retain edits made from another tab.
        await db.transaction('rw', db.pages, db.notes, db.vectors, async () => {
          const scan = await db.pages.get(key)
          if (!scan || scan.blocks[0]?.versionHash !== note.hash) return
          const added = appendPrint(scan, lines)
          if (added) {
            await db.pages.put(scan)
            await invalidateTextIndex(scan)
          }
          count += added
        })
      } finally {
        p.cleanup()
      }
    }
  } finally {
    await pdf.loadingTask.destroy()
  }
  return count
}
