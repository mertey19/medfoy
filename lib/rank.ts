import { normalize, near, quantities, negative } from './terms'
import { searchTerms as terms, indexedTerms, matcher, matchingWords } from './search-terms'
import {
  codeAnchor,
  codePattern,
  codePrefix,
  compactCodes,
  joinInitials,
  sourceCode,
} from './search-codes'
import { passage, topicScores, strength as sum } from './search-passages'
import { locationOf } from './geometry'
import { negativeMeaning, questionPage, semanticMatcher } from './semantic-search'
import type { Scan, SearchInput, Hit } from './types'

const measure = /^(\d+(\.\d+)?|mg|ml|mm|cm|g|kg|μg|mcg|dl|μl|mmol|mol|%)$/
// Konum eklerini yalnızca sayfa tariflerinde ayır. Örneğin "sağ" bir terimin parçası da olabilir.
const direction = /^(sag|sol|ust|alt|orta)(?:da|de|ta|te)?(?:ki)?$/

function layoutHints(phrase: string) {
  const picture = /\b(gorsel|goruntu|sekil|sekl|resim|resm|fotograf|mikroskop|grafik|sema)\w*/.test(
    phrase,
  )
  const table = /\b(tablo|satir)\w*/.test(phrase)
  const pair = picture && /\b(iki|yan yana|cift)\b/.test(phrase)
  const hasLayout = picture || table || /\b(sl[aıi]yt|sayfa|kose|yerlesim)/.test(phrase)
  const place = new Set<string>()
  const query = terms(
    phrase.replace(
      /\b(yan yana|goruntuyu|goruntuleri|gorseli|fotografi|resmi|tablosu|slaytti|seklin|neredeydi|tablo\w*|satir\w*)\b/g,
      ' ',
    ),
  ).filter((word) => {
    if (picture && ['iki', 'cift', 'gorsel'].includes(word)) return false
    const match = hasLayout && direction.exec(word)
    if (!match) return true
    place.add(match[1])
    return false
  })
  // Mentioning a microscope or a photograph in a sentence is insufficient
  // evidence for returning every picture in every document.
  const layout = place.size > 0 || pair || query.length < 3
  return {
    picture: picture && layout,
    table: table && layout,
    pair,
    query: [...new Set(query)],
    place: [...place],
  }
}

function strength(q: string[], words: string[]) {
  return q.reduce((s, t) => s + words.reduce((m, w) => Math.max(m, near(t, w)), 0), 0)
}
export function rank(pages: Scan[], input: SearchInput) {
  const notes = new Map(input.notes.map((n) => [n.id, n]))
  const raw = input.query.replace(/^[A-Ea-e][.)-](?![a-zA-Z][.-])\s*/, '')
  const pattern = codePattern(raw)
  const phrase = compactCodes(joinInitials(normalize(raw)), pattern)
  const { picture, table, pair, query, place } = layoutHints(phrase)
  const anchor = codeAnchor(raw, query)
  const label = anchor ?? (query.length === 1 ? query[0] : undefined)
  const anchorIndex = label ? query.indexOf(label) : -1
  const layoutWords = picture || table ? terms(phrase).filter((w) => !query.includes(w)) : []
  const pairs = quantities(raw)
  const stem = terms(input.stem)
  const checkNegative = input.similarities ? negativeMeaning : (s: string) => negative.test(s)
  const negated = checkNegative(phrase)
  const preferLesson =
    input.preferLesson || /\b(anlatil\w*|aciklan\w*|hangi konu\w*|ders not\w*)\b/.test(phrase)
  const limits = terms(phrase).filter((w) => measure.test(w))
  const prior = new Set(input.prior)
  const metaByNote = new Map<string, number>()
  const hits: Hit[] = []
  const match = matcher(query)
  const textQuery = !limits.length && query.length >= 2
  const allowPartial = textQuery && !picture && !table && !/\d/.test(phrase)
  const question =
    input.query.includes('?') || /\b(?:hangi|hangisi|nedir|nasil|neden|iliskili)\b/.test(phrase)
  const semantic =
    allowPartial && input.similarities && !place.length && !anchor
      ? semanticMatcher(phrase, input.similarities)
      : undefined
  for (const page of pages) {
    const note = notes.get(page.documentId)
    if (!note || note.exam) continue
    if (!metaByNote.has(note.id)) {
      const meta = terms([note.name, note.term, note.board, note.course].join(' '))
      metaByNote.set(note.id, strength(query, meta))
    }
    const blocks = page.blocks.filter(
      (b) => b.versionHash === note.hash && b.documentId === note.id,
    )
    const title = terms(
      blocks
        .filter((b) => b.regionType === 'title')
        .map((b) => b.text)
        .join(' '),
    )
    const metaScore = metaByNote.get(note.id) ?? 0
    const titleScore = strength(query, title)
    const images = blocks.filter((b) => b.regionType === 'picture')
    const stemPage = stem.length
      ? strength(
          stem,
          blocks.flatMap((b) => indexedTerms(b.normalized)),
        )
      : 0
    let best: Hit | undefined
    const lines = blocks.map((block) => {
      const text = block.normalized || normalize(block.text)
      const words = indexedTerms(text, pattern)
      return { block, text, words, weights: match(words) }
    })
    const topics = allowPartial ? topicScores(lines, query, question && !negated) : undefined
    for (const [index, line] of lines.entries()) {
      const b = line.block
      const isImage = b.regionType === 'picture',
        isRow = b.regionType === 'row' || b.regionType === 'table'
      const body = b.tags.length ? normalize(b.text + ' ' + b.tags.join(' ')) : line.text
      const words = b.tags.length ? indexedTerms(body, pattern) : line.words,
        context = b.context ? terms(b.context) : []
      const weights = b.tags.length ? match(words) : line.weights
      const mentionsCode = !!anchor && weights[anchorIndex] > 0
      const local =
        textQuery &&
        (query.length >= 3 || mentionsCode) &&
        !b.tags.length &&
        weights.some((w) => !w)
          ? passage(lines, index)
          : { weights, blocks: [b] }
      // An identifier on the first line can be qualified on the next line,
      // even when the rest of a long question is phrased differently.
      const multi =
        local.blocks.length > 1 && (mentionsCode || sum(local.weights) >= query.length * 0.6)
      const primary = multi ? local.weights : weights
      if (anchor && !primary[anchorIndex]) continue
      const main = sum(primary),
        side = strength(query, context)
      const topic = topics?.get(b) ?? 0
      const viaStem = strength(stem, words)
      const exact =
        !!phrase && (' ' + compactCodes(body, pattern) + ' ').includes(' ' + phrase + ' ')
      const layout = place.length ? normalize(locationOf(b.rects)) : ''
      const pos = place.filter((w) => layout.includes(w)).length
      const neighbors =
        pair &&
        isImage &&
        images.some(
          (o) =>
            o !== b &&
            Math.abs(o.rects[0].y - b.rects[0].y) < 0.11 &&
            Math.abs(o.rects[0].x - b.rects[0].x) > 0.05,
        )
      const spatialMatch =
        ((picture && isImage) || (table && isRow)) &&
        (!place.length || pos > 0) &&
        (!pair || neighbors)
      const visual = isImage ? (input.boosts?.[b.evidenceId] ?? 0) : 0
      const prev = prior.has(b.evidenceId)
      const enough = (main + side * 0.72 + metaScore * 0.58) / Math.max(1, query.length) >= 0.48
      if (
        !exact &&
        !anchor &&
        !enough &&
        !topic &&
        !spatialMatch &&
        !prev &&
        visual <= 0 &&
        !(stemPage >= 2 && viaStem > 0)
      )
        continue
      if (limits.some((l) => !words.includes(l) && !context.includes(l))) continue
      if (pairs.length) {
        const amounts = quantities(body + ' ' + b.context)
        if (pairs.some((pair) => !amounts.includes(pair))) continue
      }
      if (!main && !side && !metaScore && !spatialMatch && !prev && !visual && !viaStem) continue
      let score =
        main * 3 +
        topic +
        side * 1.55 +
        titleScore * 0.45 +
        metaScore +
        viaStem * 1.6 +
        stemPage * 0.55
      if (exact) score += body === phrase ? 6.5 : 6
      // For equal term coverage, a single line is easier to verify.
      if (multi) score -= 0.05 * (local.blocks.length - 1)
      // An option may literally mention a figure. Rank its wording ahead
      // of unrelated pictures which only have the requested arrangement.
      if (main && !isImage && !place.length && layoutWords.length)
        score += Math.min(4, strength(layoutWords, words) * 2)
      if (isRow && table) score += 3
      if (isImage && picture) score += 3 + (neighbors ? 3 : 0)
      // A short follow-up often repeats no subject. Keep its explicitly linked passage
      // ahead of isolated matching words on unrelated slides.
      score += pos * 1.4 + (prev ? (query.length < 3 ? 10 : 4) : 0) + visual
      const excerpt = multi ? local.blocks.map((l) => l.text).join(' ') : b.text
      const sourceText = multi ? normalize(excerpt) : body
      // A contrast can contain both polarities. Only narrow the check if
      // a single clause actually contains all the requested terms.
      const matchingClause =
        semantic && checkNegative(sourceText) !== negated
          ? excerpt
              .split(/\b(?:ama|ancak|fakat)\b/iu)
              .flatMap((clause) => [...clause.split(/[;?!]|\.(?=\s)/), clause])
              .map(normalize)
              .find((part) => match(indexedTerms(part)).every(Boolean))
          : undefined
      const polarityChanged = negated !== checkNegative(matchingClause ?? sourceText)
      if (semantic && polarityChanged && !exact && !prev) continue
      if (polarityChanged && main > 0) score -= 2.7
      if (b.confidence !== null && b.confidence < 60 && !b.corrected) score -= 0.55
      if (score <= 0 && !spatialMatch) continue
      const incomplete = primary.some((w) => !w)
      const similar = primary.some((w) => w > 0 && w < 0.88)
      const candidate =
        multi ||
        (!exact && (incomplete || similar || !query.length || !main || polarityChanged)) ||
        (query.length <= 1 && pages.length > 1)
      if (!best || best.score < score) {
        const explain = !isImage && !exact && main > 0 && (multi || incomplete || similar)
        const prefix = label && primary[anchorIndex] < 1 && words.find((w) => codePrefix(label, w))
        best = {
          block: neighbors
            ? {
                ...b,
                rects: images
                  .filter((o) => Math.abs(o.rects[0].y - b.rects[0].y) < 0.11)
                  .flatMap((o) => o.rects)
                  .sort((a, b) => a.x - b.x),
              }
            : multi
              ? { ...b, rects: local.blocks.flatMap((line) => line.rects) }
              : b,
          score,
          candidate,
          match: prefix
            ? { kind: 'code', words: [sourceCode(excerpt, prefix)] }
            : explain
              ? {
                  kind: incomplete ? 'partial' : multi ? 'lines' : 'close',
                  words: matchingWords(excerpt, query),
                }
              : undefined,
        }
      }
    }
    const related = semantic?.(blocks)
    // A complete phrase (including wrapped lines or a corrected typo) takes
    // priority over a passage that merely resembles part of it.
    if (
      semantic &&
      best &&
      (!best.candidate || best.match?.kind === 'close' || best.match?.kind === 'lines')
    )
      best.score += 6 + query.length * 2
    if (semantic && best?.match?.kind === 'partial' && best.match.words.length >= 3)
      best.score += best.match.words.length * 0.45
    if (
      related &&
      (!best || (best.candidate && best.match?.kind === 'partial' && related.score > best.score))
    )
      best = related
    if (best) {
      if (questionPage(blocks)) {
        best.question = true
        // A choice can repeat the code and its qualifiers verbatim. Keep its
        // phrase bonus, but favor a lesson when no exam stem was supplied.
        if (anchor && !stem.length) best.score *= 0.65
        if (preferLesson && best.match?.kind === 'semantic') best.score *= 0.72
      } else if (anchor && query.length >= 3 && !negated && !limits.length) {
        // The lesson subject may be in a separate heading. Rank by the
        // strongest single supporting line without extending the source crop.
        const subject = lines.reduce(
          (max, line) => Math.max(max, sum(line.weights) - line.weights[anchorIndex]),
          0,
        )
        if (subject >= 1.5) best.score += Math.min(3, subject)
      }
      hits.push(best)
    }
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, 12)
}
