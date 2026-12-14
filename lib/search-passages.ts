import { root } from './search-terms'
import type { Block } from './types'

export type Line = { block: Block; weights: number[] }
export const strength = (weights: number[]) => weights.reduce((total, w) => total + w, 0)

function continues(a: Block, b: Block) {
  if (
    a.regionType !== 'paragraph' ||
    b.regionType !== 'paragraph' ||
    a.parentRegionId !== b.parentRegionId ||
    /[.!?:;]$/.test(a.text.trim()) ||
    /^[-•▪]/u.test(b.text.trim())
  )
    return false
  const first = a.rects[0],
    next = b.rects[0]
  if (!first || !next) return false
  const gap = next.y - first.y - first.height
  return (
    gap >= -first.height * 0.35 &&
    gap <= Math.min(0.028, first.height * 0.95) &&
    Math.abs(first.x - next.x) < 0.04 &&
    Math.max(first.height, next.height) < 1.6 * Math.min(first.height, next.height)
  )
}

// Only extend a source rectangle over contiguous lines in its own column.
// Keep the original block ID and text for review and quotation checks.
export function passage(lines: Line[], index: number) {
  const start = lines[index]
  let weights = start.weights
  let last = start.block
  const blocks = [last]
  if (!weights.some(Boolean) || last.regionType !== 'paragraph') return { weights, blocks }
  for (let i = index + 1; i < Math.min(index + 9, lines.length) && blocks.length < 3; i++) {
    const next = lines[i]
    if (!continues(last, next.block)) {
      const r = next.block.rects[0],
        prev = last.rects[0]
      if (r && prev && Math.abs(r.x - prev.x) < 0.04 && r.y > prev.y) break
      continue
    }
    if (!next.weights.some((w, j) => w > 0 && !weights[j])) break
    weights = weights.map((w, j) => Math.max(w, next.weights[j]))
    blocks.push(next.block)
    last = next.block
  }
  return { weights, blocks }
}

// For a paraphrased option, show a distinctive source word only if another
// independent term occurs on the page. Never stitch unrelated areas together.
export function topicScores(lines: Line[], query: string[]) {
  const scores = new Map<Block, number>()
  if (query.length < 2) return scores
  const counts = query.map(() => 0)
  for (const line of lines) {
    for (let i = 0; i < query.length; i++) if (line.weights[i]) counts[i]++
  }
  const informative = query
    .map((word, i) => (counts[i] && word.length >= 5 ? i : -1))
    .filter((i) => i >= 0)
  if (informative.length < 2) return scores
  const roots = query.map(root)
  if (new Set(informative.map((i) => roots[i])).size < 2) return scores
  const lengths = roots.map((word) => word.length)
  const longest = lengths.reduce((max, length) => Math.max(max, length), 0)
  const minLength = Math.max(9, longest * 0.84)
  for (const { block, weights } of lines) {
    let best = 0
    for (const i of informative) {
      if (!weights[i] || lengths[i] < minLength) continue
      best = Math.max(
        best,
        (weights[i] * Math.min(20, lengths[i])) / 10 + Math.min(counts[i] - 1, 3) * 0.16,
      )
    }
    if (best) scores.set(block, best)
  }
  return scores
}
