import { db } from './storage'
import { all, type Block, type Note, pageKey } from './types'
import { type Change, pageRef, refOf } from './study'
import { normalize } from './terms'
import { pixels, visualPrint, compare, type Print } from './visual'
import { paint } from './pdf'
type Signature = {
  page: number
  text: string
  layout: string
  thumb: Print
  art: Print[]
  cells: string[]
  regions: string[]
  ocr: boolean
}
export async function signatures(n: Note, signal: AbortSignal, report: (v: number) => void) {
  if (n.ready !== n.total || !n.total) throw Error('Önce her iki dosyanın indeksi tamamlanmalı.')
  const out: Signature[] = []
  for (let page = 1; page <= n.total; page++) {
    signal.throwIfAborted()
    const scan = await db.pages.get(pageKey(n.id, page))
    if (!scan) throw Error('Kaynak sayfası eksik.')
    const labels = scan.blocks.filter((b) => b.text && b.regionType !== 'picture')
    const text = labels.map((b) => normalize(b.text)).join('\n')
    const layout = scan.blocks
      .map(
        (b) =>
          b.regionType +
          ' ' +
          b.rects.map((r) => Math.round(r.x * 12) + '/' + Math.round(r.y * 12)).join(),
      )
      .join(' ')
    const id = 'signature:' + n.id + ':' + page
    const prev = (await db.jobs.get(id))?.value as Signature | undefined
    if (prev && prev.text === text && prev.layout === layout) out.push(prev)
    else {
      const c = await paint(n, page, 144, all, 0, signal)
      const thumb = pixels(c)
      c.width = 0
      const art: Print[] = []
      for (const b of scan.blocks.filter((b) => b.regionType === 'picture' && b.rects.length))
        art.push(await visualPrint(n, b, signal))
      const value = {
        page,
        text,
        layout,
        thumb,
        art,
        cells: labels.filter((b) => ['table', 'row'].includes(b.regionType)).map((b) => b.text),
        regions: labels.map((b) => b.text),
        ocr: labels.some((b) => b.confidence !== null),
      }
      await db.jobs.put({ id, value })
      out.push(value)
    }
    if (page % 10 === 0 || page === n.total) {
      report(page)
      await new Promise((r) => setTimeout(r, 0))
    }
  }
  return out
}
function likeness(a: Signature, b: Signature) {
  const words = new Set(a.text.split(/\s+/).filter(Boolean)),
    other = new Set(b.text.split(/\s+/).filter(Boolean))
  let same = 0
  for (const w of words) if (other.has(w)) same++
  const v = compare(a.thumb, b.thumb)
  const overlap = (2 * same) / Math.max(1, words.size + other.size)
  const visual = 0.8 * v.shape + 0.2 * v.color
  return (
    (a.text || b.text ? overlap * 0.7 + visual * 0.21 : visual * 0.91) +
    (a.layout === b.layout ? 0.09 : 0)
  )
}
function moves(pairs: Map<number, number>) {
  const seq = [...pairs.keys()].sort((a, b) => a - b),
    tails: number[] = [],
    prev = new Map<number, number>()
  for (const p of seq) {
    let l = 0,
      r = tails.length
    while (l < r) {
      const mid = (l + r) >> 1
      if (pairs.get(tails[mid])! < pairs.get(p)!) l = mid + 1
      else r = mid
    }
    if (l) prev.set(p, tails[l - 1])
    tails[l] = p
  }
  const result = new Set(seq)
  for (let x = tails.at(-1); x; x = prev.get(x)) result.delete(x)
  return result
}
function classify(a: Signature, b: Signature) {
  const changes: string[] = []
  const t = compare(a.thumb, b.thumb)
  const noise =
    (a.ocr || b.ocr) &&
    t.shape > 0.96 &&
    likeness(a, b) > 0.9 &&
    !/\d/.test(changedWords(a.text, b.text).join(' '))
  if (a.text !== b.text && !noise) {
    const cell = a.cells.join('|') !== b.cells.join('|') && (a.cells.length || b.cells.length)
    if (cell) changes.push('Tablo hücresi')
    const changed = changedWords(a.text, b.text).join(' ')
    if (/\d/.test(changed)) changes.push('Sayı')
    if (/\b(mg|kg|dl|mm|ml|cm|g|μg|mcg|mol)\b/.test(changed)) changes.push('Birim')
    if (/\b(\w*mez|\w*maz|yok\w*|degil\w*|yanlis\w*)\b/.test(changed)) changes.push('Olumsuzluk')
    if (!changes.length) changes.push('Metin')
  }
  if (
    a.art.length !== b.art.length ||
    a.art.some((p, i) => {
      const v = compare(p, b.art[i])
      return v.shape < 0.9 || v.color < 0.88
    }) ||
    (!a.art.length && a.text === b.text && (t.shape < 0.83 || t.color < 0.82))
  )
    changes.push('Görsel')
  return changes
}
export function changedWords(a: string, b: string) {
  const left = a.split(/\s+/),
    right = b.split(/\s+/)
  return [...left.filter((w, i) => w !== right[i]), ...right.filter((w, i) => w !== left[i])]
}
export function pairPages(
  older: Note,
  newer: Note,
  a: Signature[],
  b: Signature[],
  manual: Map<number, number> = new Map(),
) {
  const pairs = new Map(manual),
    used = new Set(pairs.values()),
    confidence = new Map<number, number>()
  const exact = new Map<string, Signature[]>()
  for (const t of b) {
    if (!exact.has(t.text)) exact.set(t.text, [])
    exact.get(t.text)!.push(t)
  }
  for (const p of a) {
    if (pairs.has(p.page)) continue
    const candidates = exact.get(p.text)
    if (p.text && candidates?.length === 1 && !used.has(candidates[0].page)) {
      pairs.set(p.page, candidates[0].page)
      used.add(candidates[0].page)
      confidence.set(p.page, 1)
    }
  }
  const ranked: { x: number; y: number; score: number; gap: number }[] = []
  const rest = b.filter((t) => !used.has(t.page))
  for (const p of a)
    if (!pairs.has(p.page)) {
      const choices = rest
        .map((t) => ({ x: p.page, y: t.page, score: likeness(p, t), gap: 0 }))
        .filter((v) => v.score >= 0.48)
        .sort((u, v) => v.score - u.score || Math.abs(u.y - p.page) - Math.abs(v.y - p.page))
        .slice(0, 6)
      if (choices.length) choices[0].gap = choices[0].score - (choices[1]?.score ?? 0)
      ranked.push(...choices)
    }
  for (const k of ranked.sort((a, b) => b.score - a.score)) {
    if (pairs.has(k.x) || used.has(k.y)) continue
    pairs.set(k.x, k.y)
    used.add(k.y)
    confidence.set(k.x, k.gap < 0.03 ? Math.min(k.score, 0.65) : k.score)
  }
  const moved = moves(pairs)
  const rows: Change[] = []
  for (const p of a) {
    const target = pairs.get(p.page),
      q = target ? b[target - 1] : undefined
    const changes = q ? classify(p, q) : ['Silindi']
    if (moved.has(p.page)) changes.push('Taşındı')
    rows.push({
      old: p.page,
      next: q?.page,
      before: pageRef(older, p.page),
      after: q ? pageRef(newer, q.page) : undefined,
      changes,
      confidence: confidence.get(p.page) ?? 1,
      approved: manual.has(p.page),
    })
  }
  for (const q of b)
    if (!used.has(q.page))
      rows.push({
        next: q.page,
        after: pageRef(newer, q.page),
        changes: ['Eklendi'],
        confidence: 1,
        approved: false,
      })
  return rows
}
export function focused(blocks: Block[], other: Block[], change: Change) {
  if (change.changes.includes('Görsel')) {
    const img = blocks.find((b) => b.regionType === 'picture')
    if (img) return refOf(img)
  }
  const b = blocks.find((b) => b.text && !other.some((o) => o.text === b.text))
  if (b) {
    const pair = other.find(
      (o) =>
        o.regionType === b.regionType &&
        o.rects.length === b.rects.length &&
        Math.abs(o.rects[0].y - b.rects[0].y) < 0.01,
    )
    if (b.regionType === 'row' && pair) {
      const cell = b.text.split(' · ').findIndex((t, i) => t !== pair.text.split(' · ')[i])
      if (b.rects[cell]) return { ...refOf(b), boxes: [b.rects[cell]] }
    }
    return refOf(b)
  }
}
