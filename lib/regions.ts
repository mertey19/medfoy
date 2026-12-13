import type { Span } from './pdf'
import { type Note, type Kind, type Box, type Block, pageKey } from './types'
import { normalize } from './terms'
import { merge } from './geometry'
export function regions(
  n: Note,
  pageNumber: number,
  metrics: { width: number; height: number; rotation: number },
  spans: Span[],
  images: Box[] = [],
) {
  const key = pageKey(n.id, pageNumber)
  const blocks: Block[] = []
  const add = (regionType: Kind, text: string, rects: Box[], confidence: number | null = null) => {
    const block: Block = {
      evidenceId: key + '.' + blocks.length,
      documentId: n.id,
      versionHash: n.hash,
      pageNumber,
      regionType,
      parentRegionId: null,
      original: text,
      text,
      normalized: normalize(text),
      confidence,
      rects,
      width: metrics.width,
      height: metrics.height,
      rotation: metrics.rotation,
      indexVersion: 1,
      related: [],
      tags: [],
      context: '',
    }
    blocks.push(block)
    return block
  }
  const sorted = spans.slice().sort((a, b) => a.r.y - b.r.y || a.r.x - b.r.x)
  // Group only contiguous pieces of the same line. Aligned text in other columns stays independent.
  const lines: Span[][] = []
  for (const s of sorted) {
    let line = lines.at(-1)
    if (!line || Math.abs(line[0].r.y - s.r.y) > Math.min(0.012, s.r.height * 0.36)) {
      line = []
      lines.push(line)
    }
    line.push(s)
  }
  const rows = lines.map((line) => {
    const row: Span[] = []
    for (const s of line.sort((a, b) => a.r.x - b.r.x)) {
      const prev = row.at(-1)
      if (
        prev &&
        s.r.x - prev.r.x - prev.r.width < 0.016 &&
        s.r.x >= prev.r.x + prev.r.width - 0.003 &&
        prev.confidence === s.confidence
      ) {
        const gap = s.r.x - prev.r.x - prev.r.width
        prev.text += (gap > 0.002 ? ' ' : '') + s.text
        prev.r = merge([prev.r, s.r])
      } else row.push({ ...s })
    }
    return row
  })
  const inImage = ({ r }: Span) =>
    images.some(
      (img) => r.x >= img.x && r.x < img.x + img.width && r.y > img.y && r.y < img.y + img.height,
    )
  const aligns = (a: Span[], b?: Span[]) =>
    !!b &&
    a.length >= 2 &&
    a.length === b.length &&
    !a.some(inImage) &&
    !b.some(inImage) &&
    a.every((v, j) => Math.abs(v.r.x - b[j].r.x) < 0.025) &&
    Math.abs(a[0].r.y - b[0].r.y) < 0.17 &&
    (a.length > 2 || (a.every((s) => s.text.length <= 17) && b.every((s) => s.text.length <= 17)))
  let table: Block | undefined
  for (const [i, row] of rows.entries()) {
    if (aligns(row, rows[i - 1]) && table) {
      const b = add(
        'row',
        row.map((s) => s.text).join(' · '),
        row.map((s) => s.r),
        row[0].confidence,
      )
      b.parentRegionId = table.evidenceId
      b.context = table.text
      b.related.push(table.evidenceId)
      table.related.push(b.evidenceId)
    } else if (aligns(row, rows[i + 1]))
      table = add(
        'table',
        row.map((s) => s.text).join(' · '),
        row.map((s) => s.r),
        row[0].confidence,
      )
    else {
      table = undefined
      for (const s of row)
        add(
          s.r.y < 0.24 && s.r.height > 0.04
            ? 'title'
            : /^(şekil|fig[. ]|resim|görsel)/i.test(s.text)
              ? 'caption'
              : 'paragraph',
          s.text,
          [s.r],
          s.confidence,
        )
    }
  }
  const text = blocks.slice()
  let section: Block | undefined
  for (const b of text) {
    if (b.regionType === 'title') section = b
    else if (section && !b.parentRegionId && b.regionType !== 'table') {
      b.parentRegionId = section.evidenceId
      section.related.push(b.evidenceId)
    }
  }
  for (const r of images) {
    const img = add('picture', '', [r])
    let closest: Block | undefined,
      distance = 0.21
    for (const b of text) {
      const t = b.rects[0],
        x = t.x + t.width / 2,
        y = t.y + t.height / 2
      if (
        x > r.x &&
        x < r.x + r.width &&
        y > r.y &&
        y < r.y + r.height &&
        b.regionType === 'paragraph'
      ) {
        b.regionType = 'label'
        b.parentRegionId = img.evidenceId
        b.related.push(img.evidenceId)
        img.related.push(b.evidenceId)
      } else {
        const d =
          Math.min(Math.abs(y - r.y), Math.abs(y - r.y - r.height)) +
          Math.abs(x - r.x - r.width / 2) * 0.48
        if (d < distance) {
          closest = b
          distance = d
        }
      }
    }
    if (closest) {
      img.related.push(closest.evidenceId)
      closest.related.push(img.evidenceId)
      img.parentRegionId = closest.evidenceId
    }
    img.context = text
      .filter((t) => img.related.includes(t.evidenceId) || t.regionType === 'title')
      .map((t) => t.text)
      .join(' · ')
  }
  if (!blocks.length) add('page', '', [])
  return { key, documentId: n.id, pageNumber, blocks }
}
