import { forms, negativeMeaning, questionPage, tokens } from './semantic-search'
import { indexedTerms, root } from './search-terms'
import { codePattern, codePrefix, numberedCode } from './search-codes'
import { normalize } from './terms'
import type { Block, Scan, SearchInput, TopicEvidence, TopicRange, TopicResult } from './types'

// Only the compact profile survives the current IndexedDB batch. Never keep
// full passages, images or embedding arrays for the entire library in memory.
type Profile = {
  number: number
  words: Set<string>
  focus: Set<string>
  matches: number
  partial: number
  score: number
  startsSection: boolean
  endsSection: boolean
  subheading: boolean
  titled: boolean
  margin?: string
  continuation: boolean
  evidence?: TopicEvidence
}

const instruction =
  /^(?:konu\w*|sayfa\w*|notlar\w*|anlat\w*|acikla\w*|hakkinda|gectigi|bolum\w*|hastali[kg]\w*|sendromu?|nerede\w*|bana|tum|bul|goster)$/
const generic =
  /^(?:burada\w*|orad\w*|bun\w*|diger|goru\w*|ayni|icin|simdi|daha|olar\w*|oldu\w*|olur\w*|olma\w*|olustur\w*|hastali[kg]\w*|slayt\w*|okundu|gecildi|goster\w*|sekil\w*|biraz|bazi|yine|belli|sik|cok|yani|birkac|diyor|zaman|baktig\w*|kadar|baktik|sonra|ancak|ayrica|kismi\w*|devam\w*|olan|gibi|fazla|karsimi\w*|cikan|bizim|icer\w*|altind\w*|gorsel\w*|bunun|veya|diger\w*|bazen|genel\w*|baska|yalniz\w*|aras\w*|muhtemel\w*|olabil\w*|the|and|with)$/
const subtitle =
  /^(?:devam|ozet|ornek\w*|klinik|bulgular|belirtiler|tani|tedavi|komplikasyon\w*|patogenez|etiyoloji|epidemiyoloji|morfoloji|histoloji|mikroskopi|makroskopi|prognoz|ayirici tani|risk faktorleri)\b/
const section = /^(?:(?:olgu|vaka|bolum|unite)\s*\d+|\d+\s*(?:olgu|vaka|bolum|unite))\b/
const exam = /^(?:cikmislar|cikmis sorular|sorular|cevap anahtari|test sorulari)\b/
const follows =
  /^(?:bu |bunlar|burada|yine |ayrica |daha yakindan|bir onceki|onceki sayfa|devam|goruntude|ayni )/

function usable(block: Block) {
  if (block.regionType === 'picture' || !block.normalized) return false
  if (!block.corrected && block.confidence !== null && block.confidence < 60) return false
  return true
}

function contextKey(word: string) {
  // Keep inflections of the same descriptive word together, including short
  // photograph captions such as "göllenmiş" after "göllendiği".
  const base = root(word).replace(
    /(?:dig[iu]|dugu|mis|mus|iyor|uyor|mak|mek|dan|den|yla|yle|asyon|ated)$/,
    '',
  )
  return base.length >= 5 ? base : word
}

function profile(
  scan: Scan,
  query: string[],
  identify: (word: string) => number,
  pattern?: RegExp,
  similarities?: Record<string, number>,
): Profile | undefined {
  const blocks = scan.blocks.filter(usable)
  if (questionPage(blocks) || blocks.slice(0, 12).some((b) => exam.test(b.normalized))) return
  const first =
    blocks.find((b) => b.confidence === null && /\p{L}{3}/u.test(b.normalized)) ?? blocks[0]
  if (!first) return
  const heading = blocks.find((b) => b.regionType === 'title' && /\p{L}{4}/u.test(b.normalized))
  const newCase = blocks.findIndex((b) => section.test(b.normalized))
  const subheading = !!heading && subtitle.test(heading.normalized)
  const continuation =
    follows.test(first.normalized) || subtitle.test((heading ?? first).normalized)
  const startsSection =
    (newCase >= 0 && newCase < 5) || (!!heading && !subtitle.test(heading.normalized))
  const endsSection = newCase >= 5
  const counts = new Map<string, number>()
  const focus = new Set<string>()
  const context: string[][] = [[], []]
  const through = [0, 0]
  let margin: string | undefined
  let matches = 0,
    partial = 0,
    score = 0,
    prominent = false
  // A scan may interleave a slide's OCR with a separate column of typed notes.
  // Require the complete expression in a short window of the same text stream.
  const windows = [new Map<number, number>(), new Map<number, number>()]
  const offsets = [0, 0]
  for (const b of blocks) {
    const channel = b.confidence === null ? 0 : 1
    const seen = windows[channel]
    const words = indexedTerms(tokens(b.normalized).join(' '), pattern)
    // Short labels with one shared noun often outrank a whole explanation.
    if (words.length >= 4) score = Math.max(score, similarities?.[b.evidenceId] ?? 0)
    for (const word of words) {
      const position = ++offsets[channel]
      const index = identify(word)
      if (index >= 0) {
        for (const [key, pos] of seen) if (position - pos > query.length + 1) seen.delete(key)
        seen.set(index, position)
        partial = Math.max(partial, seen.size)
        if (seen.size === query.length) {
          matches++
          const rect = b.rects[0]
          if (matches === 1 && rect && rect.height < 0.035 && (rect.y < 0.04 || rect.y > 0.94))
            margin = b.normalized.replace(/\d+/g, '').trim()
          else margin = undefined
          if (b.regionType === 'title' || (position <= 12 && channel === 0)) prominent = true
          for (const term of context[channel].slice(-12)) focus.add(term)
          through[channel] = position + 14
          seen.clear()
        }
      }
      if (word.length < 4 || generic.test(word) || !/^\p{L}+$/u.test(word)) continue
      const key = contextKey(word)
      context[channel].push(key)
      if (position <= through[channel] || (heading && prominent)) focus.add(key)
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
  }
  if (!matches && !counts.size) return
  const words = new Set(
    [...counts]
      .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
      .slice(0, 72)
      .map(([word]) => word),
  )
  const evidence = matches ? (prominent || matches > 1 ? 'term' : 'mention') : undefined
  return {
    number: scan.pageNumber,
    margin,
    words,
    focus: new Set([...focus].filter((word) => words.has(word))),
    matches,
    partial,
    score,
    startsSection,
    endsSection,
    subheading,
    titled: !!heading,
    continuation,
    evidence,
  }
}

function adjacent(a?: Profile, b?: Profile) {
  return !!a && !!b && a.number + 1 === b.number
}

function ranges(pages: Profile[]) {
  const result: TopicRange[] = []
  for (const page of pages) {
    if (!page.evidence) continue
    const last = result.at(-1)
    if (last && last.start + last.evidence.length === page.number) last.evidence.push(page.evidence)
    else result.push({ start: page.number, evidence: [page.evidence] })
  }
  return result
}

export function topicIndex(input: SearchInput) {
  const text = normalize(input.query).replace(/\bhangi not(?:ta|larda)?\b/g, ' ')
  if (negativeMeaning(text) || /\b(gorsel|fotograf|sekil|slayt|kose|tablo|satir)\w*\b/.test(text))
    return
  const pattern = codePattern(input.query)
  const query = [
    ...new Set(
      indexedTerms(tokens(text).join(' '), pattern).filter(
        (w) => !instruction.test(w) && forms(w).size,
      ),
    ),
  ]
  if (!query.length || query.length > 6 || !query.some((q) => /\p{L}/u.test(q))) return
  const hasNumberedCode = query.some(numberedCode)
  const concepts = new Map<string, number>()
  query.forEach((word, i) => {
    if (numberedCode(word)) return
    for (const key of forms(word)) concepts.set(key, i)
  })
  const notes = new Map(
    input.notes.filter((n) => !n.exam && n.store !== 'missing').map((n) => [n.id, n]),
  )
  const documents = new Map<string, Profile[]>()
  const frequency = new Map<string, number>()
  const sources = new Map<string, Profile[]>()
  const scores = Object.values(input.similarities ?? {}).sort((a, b) => b - a)
  let size = 0

  function add(scans: Scan[]) {
    const cache = new Map<string, number>()
    function identify(word: string) {
      let value = cache.get(word)
      if (value !== undefined) return value
      if (numberedCode(word)) {
        value = query.findIndex((q) => q === word || codePrefix(q, word))
        cache.set(word, value)
        return value
      }
      value = -1
      for (const key of forms(word)) {
        const index = concepts.get(key)
        if (index !== undefined) {
          value = index
          break
        }
      }
      cache.set(word, value)
      return value
    }
    for (const scan of scans) {
      const note = notes.get(scan.documentId)
      if (!note || note.failures?.[scan.pageNumber]) continue
      const blocks = scan.blocks.filter(
        (b) =>
          b.versionHash === note.hash &&
          b.documentId === note.id &&
          b.pageNumber === scan.pageNumber,
      )
      const p = profile({ ...scan, blocks }, query, identify, pattern, input.similarities)
      if (!p) continue
      if (hasNumberedCode && !p.matches) continue
      size++
      const list = documents.get(note.id) ?? []
      list.push(p)
      documents.set(note.id, list)
      for (const w of p.words) {
        frequency.set(w, (frequency.get(w) ?? 0) + 1)
        if (p.evidence !== 'term' || !p.focus.has(w) || p.margin) continue
        const postings = sources.get(w) ?? []
        if (postings.length < 8) postings.push(p)
        sources.set(w, postings)
      }
    }
  }

  // A different PDF can describe the topic without naming it. Require several
  // distinctive words from ONE lesson page, never a union of unrelated notes.
  function distinctive(word: string) {
    return word.length >= 5 && (frequency.get(word) ?? 0) <= Math.max(2, size * 0.12)
  }
  function related(page: Profile) {
    if (page.score >= 0.79 && page.score === scores[0] && page.score - (scores[1] ?? 0) >= 0.035)
      return true
    if (page.startsSection) return false
    const shared = new Map<Profile, number>()
    for (const word of page.words) {
      if (!distinctive(word)) continue
      for (const anchor of sources.get(word) ?? []) {
        const count = (shared.get(anchor) ?? 0) + 1
        const shorter = Math.min(page.words.size, anchor.focus.size)
        if (
          count >= 3 &&
          count >= shorter * 0.4 &&
          (count >= 5 || anchor.words.size < 25 || page.score >= 0.52)
        )
          return true
        shared.set(anchor, count)
      }
    }
    return false
  }

  function continues(page: Profile, neighbor: Profile, between: boolean, anchor: Profile) {
    let shared = 0,
      rare = 0
    for (const w of page.words)
      if (neighbor.words.has(w)) {
        shared++
        if (distinctive(w)) rare++
      }
    const coverage = shared / Math.max(1, Math.min(page.words.size, neighbor.words.size))
    const linked = page.partial > 0 || page.score >= 0.68
    const focused = [...page.words].some((w) => distinctive(w) && anchor.focus.has(w))
    if (page.subheading && anchor.titled && anchor.matches) return true
    if (page.continuation && shared >= 2 && coverage >= 0.4 && neighbor === anchor) return true
    if (
      between &&
      ((linked && focused && anchor.evidence === 'term') ||
        (page.continuation && shared >= 2) ||
        (page.words.size <= 25 && rare >= 2 && shared >= 3))
    )
      return true
    if (neighbor !== anchor && !focused && page.score < 0.68) return false
    if (rare && ((page.words.size <= 5 && focused) || (page.continuation && coverage >= 0.12)))
      return true
    if (linked && rare >= 2 && (focused || page.continuation)) return true
    return rare >= 2 && coverage >= 0.21 && focused
  }

  function results() {
    const found: TopicResult[] = []
    for (const [id, profiles] of documents) {
      // Ignore a running header/footer when it is the page's sole match.
      const margins = new Map<string, number>()
      for (const p of profiles)
        if (p.margin) margins.set(p.margin, (margins.get(p.margin) ?? 0) + 1)
      const pages = profiles.filter(
        (p) => !p.margin || (margins.get(p.margin) ?? 0) < Math.max(3, profiles.length / 2),
      )
      pages.sort((a, b) => a.number - b.number)
      for (const [i, page] of pages.entries()) {
        const before = pages[i - 1],
          after = pages[i + 1]
        if (page.matches) {
          if (
            (adjacent(before, page) && before.matches) ||
            (adjacent(page, after) && after.matches)
          )
            page.evidence = 'term'
        } else if (related(page)) page.evidence = 'related'
      }
      // Read forward, checking both sides of gaps. A question page or new
      // heading breaks the chain even when page numbers straddle a batch.
      let anchor: Profile | undefined
      for (const [i, p] of pages.entries()) {
        const prev = pages[i - 1],
          next = pages[i + 1]
        if (p.evidence) {
          anchor = p
          continue
        }
        if (!adjacent(prev, p) || !prev.evidence || !anchor || p.startsSection || prev.endsSection)
          continue
        const between = adjacent(p, next) && !!next.matches && !next.startsSection && !p.endsSection
        if (anchor.evidence === 'mention' && (!between || next.evidence === 'mention')) continue
        if (continues(p, prev, between, anchor) || (between && continues(p, next, true, next)))
          p.evidence = 'continuation'
      }
      const group = ranges(pages)
      const note = notes.get(id)!
      if (group.length)
        found.push({ documentId: id, hash: note.hash, revision: note.textRevision, ranges: group })
    }
    const strength = (result: TopicResult) =>
      result.ranges.reduce(
        (sum, r) =>
          sum + r.evidence.reduce((s, k) => s + (k === 'term' ? 3 : k === 'mention' ? 0 : 1), 0),
        0,
      )
    return found.sort((a, b) => strength(b) - strength(a))
  }
  return { add, results }
}
