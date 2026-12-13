import { terms, normalize, near, quantities } from './terms'
import { locationOf } from './geometry'
import type { Scan, SearchInput, Hit } from './types'

const measure = /^(\d+(\.\d+)?|mg|ml|mm|cm|g|kg|μg|mcg|dl|μl|mmol|mol|%)$/
const minus =
  /\b(degil\w*|yok\w*|beklenme\w*|gorulme\w*|yanlis\w*|bulunma\w*|negatif|izlenme\w*|olmaz|not|absent)\b/
const spatial = /\b(sag|sol|ust|alt|orta|ustte|altta|sagda|solda)\b/g
function strength(q: string[], words: string[]) {
  return q.reduce((s, t) => s + words.reduce((m, w) => Math.max(m, near(t, w)), 0), 0)
}
export function rank(pages: Scan[], input: SearchInput) {
  const notes = new Map(input.notes.map((n) => [n.id, n]))
  const phrase = normalize(input.query.replace(/^[A-Ea-e][.)-]\s*/, ''))
  const picture = /\b(gorsel|goruntu|sekil|resim|fotograf|mikroskop|grafik|sema)\w*/.test(phrase)
  const table = /\b(tablo|satir)\w*/.test(phrase)
  const place =
    picture || table || /\b(sl[aıi]yt|sayfa|kose|yerlesim)/.test(phrase)
      ? (phrase.match(spatial)?.map((w) => w.replace(/(da|te|ta)$/, '')) ?? [])
      : []
  const pair = /(iki |yan yana|cift)/.test(phrase) && picture
  const query = terms(
    phrase.replace(
      /\b(yan yana|goruntuyu|goruntuleri|gorseli|fotografi|resmi|tablosu|slaytti|seklin|neredeydi|tablo\w*|satir\w*)\b/g,
      ' ',
    ),
  ).filter((w) => {
    if (picture && ['iki', 'cift', 'gorsel'].includes(w)) return false
    return !place.length || !/^(sag|sol|ust|alt|orta)(da|te|ta)?$/.test(w)
  })
  const pairs = quantities(phrase)
  const stem = terms(input.stem)
  const limits = terms(phrase).filter((w) => measure.test(w))
  const prior = new Set(input.prior)
  const hits: Hit[] = []
  for (const page of pages) {
    const note = notes.get(page.documentId)
    if (!note || note.exam) continue
    const meta = terms([note.name, note.term, note.board, note.course].join(' '))
    const title = terms(
      page.blocks
        .filter((b) => b.regionType === 'title')
        .map((b) => b.text)
        .join(' '),
    )
    const metaScore = strength(query, meta)
    const images = page.blocks.filter((b) => b.regionType === 'picture')
    const stemPage = stem.length
      ? strength(
          stem,
          page.blocks.flatMap((b) => terms(b.normalized)),
        )
      : 0
    let best: Hit | undefined
    for (const b of page.blocks) {
      if (b.versionHash !== note.hash) continue
      const isImage = b.regionType === 'picture',
        isRow = b.regionType === 'row' || b.regionType === 'table'
      const body = normalize(b.text + ' ' + b.tags.join(' '))
      const words = terms(body),
        context = terms(b.context)
      const main = strength(query, words),
        side = strength(query, context)
      const viaStem = strength(stem, words)
      const exact = !!phrase && (' ' + body + ' ').includes(' ' + phrase + ' ')
      const layout = normalize(locationOf(b.rects))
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
      const semantic = input.boosts?.[b.evidenceId] ?? 0
      const prev = prior.has(b.evidenceId)
      const enough = (main + side * 0.72 + metaScore * 0.58) / Math.max(1, query.length) >= 0.48
      if (
        !exact &&
        !enough &&
        !spatialMatch &&
        !prev &&
        semantic <= 0 &&
        !(stemPage >= 2 && viaStem > 0)
      )
        continue
      if (limits.some((l) => !words.includes(l) && !context.includes(l))) continue
      if (pairs.length && pairs.some((p) => !quantities(body + ' ' + b.context).includes(p)))
        continue
      if (!main && !side && !metaScore && !spatialMatch && !prev && !semantic && !viaStem) continue
      let score =
        main * 3 +
        side * 1.55 +
        strength(query, title) * 0.45 +
        metaScore +
        viaStem * 1.6 +
        stemPage * 0.55
      if (exact) score += 6
      if (isRow && table) score += 3
      if (isImage && picture) score += 3 + (neighbors ? 3 : 0)
      // A short follow-up often repeats no subject. Keep its explicitly linked passage
      // ahead of isolated matching words on unrelated slides.
      score += pos * 1.4 + (prev ? (query.length < 3 ? 10 : 4) : 0) + semantic
      if (minus.test(phrase) !== minus.test(body) && main > 0) score -= 2.7
      if (b.confidence !== null && b.confidence < 60 && !b.corrected) score -= 0.55
      if (score <= 0 && !spatialMatch) continue
      const candidate =
        (!exact &&
          (main < query.length * 0.72 ||
            !query.length ||
            !main ||
            minus.test(phrase) !== minus.test(body))) ||
        (query.length <= 1 && pages.length > 1)
      if (!best || best.score < score)
        best = {
          block: neighbors
            ? {
                ...b,
                rects: images
                  .filter((o) => Math.abs(o.rects[0].y - b.rects[0].y) < 0.11)
                  .flatMap((o) => o.rects)
                  .sort((a, b) => a.x - b.x),
              }
            : b,
          score,
          candidate,
        }
    }
    if (best) hits.push(best)
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, 12)
}
