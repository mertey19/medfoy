import { root } from './search-terms'
import type { Block } from './types'

export type Line = { block: Block; weights: number[] }
export const strength = (weights: number[]) => weights.reduce((total, w) => total + w, 0)

function textLine(block: Block) {
  return (
    block.regionType === 'paragraph' || (block.regionType === 'label' && !!block.parentRegionId)
  )
}

function continues(a: Block, b: Block) {
  if (
    !textLine(b) ||
    a.regionType !== b.regionType ||
    a.parentRegionId !== b.parentRegionId ||
    /[.!?:;]$/.test(a.text.trim()) ||
    /^(?:[-•▪]|(?:[IVX]+|\d+)[.)]\s+|[A-E]\)\s*)/u.test(b.text.trim())
  )
    return false
  const first = a.rects[0],
    next = b.rects[0]
  if (!first || !next) return false
  const gap = next.y - first.y - first.height
  const alignment = Math.min(0.04, Math.max(first.width, next.width) * 0.25)
  // OCR boxes include only the ink. A line without descenders is shorter
  // even when the baseline spacing is the same as the neighbouring lines.
  const spacing =
    a.regionType === 'label'
      ? Math.min(0.022, 1.2 * Math.max(first.height, next.height))
      : Math.min(0.028, first.height * 0.95)
  return (
    gap >= -first.height * 0.35 &&
    gap <= spacing &&
    Math.abs(first.x - next.x) < alignment &&
    Math.max(first.height, next.height) < 1.8 * Math.min(first.height, next.height)
  )
}

// Use the same boundaries for embedding and highlighting. A wrapped sentence
// is one passage, but a new column, heading or answer option is never part of it.
export function semanticPassages(blocks: Block[]) {
  const groups = new Map<string, Block[]>()
  const used = new Set<Block>()
  for (let i = 0; i < blocks.length; i++) {
    const start = blocks[i]
    if (used.has(start) || !start.text.trim() || start.regionType === 'picture') continue
    const group = [start]
    let last = start
    let length = start.text.length
    if (textLine(start)) {
      for (let j = i + 1; j < Math.min(i + 16, blocks.length) && group.length < 4; j++) {
        const next = blocks[j]
        if (used.has(next) || last.parentRegionId !== next.parentRegionId) continue
        if (!continues(last, next)) {
          const a = last.rects[0],
            b = next.rects[0]
          if (a && b && Math.abs(a.x - b.x) < 0.04 && b.y > a.y) break
          continue
        }
        length += next.text.length + 1
        if (length > 360) break
        group.push(next)
        used.add(next)
        last = next
      }
    }
    const text = group.map((b) => b.text).join(' ')
    if (
      text.length >= 5 &&
      /\p{L}{3}/u.test(text) &&
      group.some((b) => b.corrected || b.confidence === null || b.confidence >= 55)
    )
      groups.set(start.evidenceId, group)
  }
  return groups
}

// Only extend a source rectangle over contiguous lines in its own column.
// Keep the original block ID and text for review and quotation checks.
export function passage(lines: Line[], index: number) {
  const start = lines[index]
  let weights = start.weights
  let last = start.block
  const blocks = [last]
  if (!weights.some(Boolean) || !textLine(last)) return { weights, blocks }
  let bridge: Block | undefined
  for (let i = index + 1; i < Math.min(index + 16, lines.length) && blocks.length < 3; i++) {
    const next = lines[i]
    if (next.block.parentRegionId !== last.parentRegionId) continue
    if (!continues(last, next.block)) {
      const r = next.block.rects[0],
        prev = last.rects[0]
      if (r && prev && Math.abs(r.x - prev.x) < 0.04 && r.y > prev.y) break
      continue
    }
    if (!next.weights.some((w, j) => w > 0 && !weights[j])) {
      // A shortened query can skip the middle line of one printed option.
      // Do not bridge an ungrouped paragraph or a new heading.
      if (bridge || blocks.length !== 1 || !last.parentRegionId) break
      last = bridge = next.block
      continue
    }
    if (bridge) blocks.push(bridge)
    weights = weights.map((w, j) => Math.max(w, next.weights[j]))
    blocks.push(next.block)
    last = next.block
  }
  return { weights, blocks }
}

// For a paraphrased option, show a distinctive source word only if another
// independent term occurs on the page. Never stitch unrelated areas together.
export function topicScores(lines: Line[], query: string[], question = false) {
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
  const distinct = new Set(informative.map((i) => roots[i])).size
  if (distinct < 2) return scores
  const lengths = roots.map((word) => word.length)
  const longest = lengths.reduce((max, length) => Math.max(max, length), 0)
  const minLength = Math.max(9, longest * 0.84)
  for (const { block, weights } of lines) {
    let best = 0
    // A question can describe the subject in one sentence and ask about
    // another. Require two terms together plus independent page evidence.
    if (question && distinct >= 3 && distinct >= query.length * 0.6) {
      const local = informative.filter((i) => weights[i] >= 0.65)
      if (new Set(local.map((i) => roots[i])).size >= 2) best = 0.6
    }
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
