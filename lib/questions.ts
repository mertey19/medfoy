import { type Block, type Note, type Box } from './types'
import { normalize } from './terms'
import { uid, refOf, emptyMeta, type Question, type Evidence, type Option } from './study'
import { db } from './storage'
import { rank } from './rank'
import type { Span } from './pdf'

export function parseQuestion(raw: string) {
  const matches = Array.from(raw.matchAll(/(?:^|\s)([A-Ea-e])\s*[).:\-]\s*(?=\S)/g))
  const stem = raw.slice(0, matches[0]?.index ?? raw.length).trim()
  const options: Option[] = matches.map((m, i) => ({
    letter: m[1].toUpperCase(),
    text: raw.slice(m.index! + m[0].length, matches[i + 1]?.index).trim(),
    links: [],
  }))
  return { stem, options }
}
export function columns(spans: Span[]) {
  // For two columns, sort answer markers down each side before attaching wrapped lines.
  const ordered = spans
    .filter((s) => s.text.trim())
    .slice()
    .sort((a, b) => (Math.abs(a.r.y - b.r.y) < 0.012 ? a.r.x - b.r.x : a.r.y - b.r.y))
  const markers = ordered.filter((s) => /^[A-Ea-e]\s*[).:\-]/.test(s.text))
  if (markers.length < 2) return ordered.map((s) => s.text).join('\n')
  const start = Math.min(...markers.map((m) => m.r.y)) - 0.008
  const left = markers.filter((m) => m.r.x < 0.46),
    right = markers.filter((m) => m.r.x >= 0.46)
  if (!left.length || !right.length) return ordered.map((s) => s.text).join('\n')
  const rest = ordered.filter((s) => s.r.y >= start)
  return [
    ...ordered.filter((s) => s.r.y < start),
    ...rest.filter((s) => s.r.x < 0.46),
    ...rest.filter((s) => s.r.x >= 0.46),
  ]
    .map((s) => s.text)
    .join('\n')
}
export function inside(b: Block, r: Box) {
  return b.rects.some(
    (t) =>
      t.x + t.width / 2 > r.x &&
      t.x + t.width / 2 < r.x + r.width &&
      t.y + t.height / 2 > r.y &&
      t.y + t.height / 2 < r.y + r.height,
  )
}
function words(s: string) {
  return s.match(/[\p{L}\p{N}]+(?:[.,]\d+)?/gu) ?? []
}
const opposed = [
  ['vardir', 'yoktur'],
  ['vardir', 'bulunmaz'],
  ['gorulur', 'gorulmez'],
  ['beklenir', 'beklenmez'],
  ['dogrudur', 'yanlistir'],
  ['bulunur', 'bulunmaz'],
  ['izlenir', 'izlenmez'],
  ['pozitiftir', 'negatiftir'],
]
export function check(text: string, block: Block): Evidence {
  const e: Evidence = {
    id: uid(),
    author: 'device',
    kind: block.regionType === 'row' ? 'table' : block.regionType === 'picture' ? 'figure' : 'note',
    quote: block.text,
    source: refOf(block),
    review: 'candidate',
    effect: 'unknown',
    word: '',
    updated: Date.now(),
  }
  if (
    !text.trim() ||
    !e.quote ||
    (block.confidence !== null && block.confidence < 75 && !block.corrected)
  )
    return e
  const symbols = (s: string) => s.match(/[+−–—\-<>=%±≤≥≠↑↓/]/g)?.join('') ?? ''
  if (symbols(text) !== symbols(block.text)) return e
  const a = words(text),
    b = words(block.text)
  if (normalize(text) === normalize(e.quote) && a.length >= 2) {
    e.effect = 'yes'
    e.word = b.at(-1) ?? ''
    return e
  }
  if (a.length !== b.length || a.length < 3) return e
  const diff = a.flatMap((w, i) => (normalize(w) === normalize(b[i]) ? [] : [i]))
  if (diff.length !== 1) return e
  const i = diff[0],
    x = normalize(a[i]),
    y = normalize(b[i])
  const numeric = /^\d+(?:\.\d+)?$/
  if (
    opposed.some((p) => p.includes(x) && p.includes(y)) ||
    (numeric.test(x) && numeric.test(y) && a.length >= 4)
  ) {
    const fixed = a.slice()
    fixed[i] = b[i]
    if (normalize(fixed.join(' ')) === normalize(b.join(' '))) {
      e.effect = 'no'
      e.old = a[i]
      e.replacement = b[i]
      e.word = a[i]
    }
  }
  return e
}
export async function findEvidence(q: Question, notes: Note[]) {
  const scope = notes.filter(
    (n) => !n.exam && (!q.scope || q.scope.includes(n.id)) && n.store !== 'missing',
  )
  if (!scope.length) throw Error('Seçili kapsamda işlenmiş ders notu yok. Önce ders notu ekle.')
  const options = q.options.map((o) => ({ ...o, links: [] as Evidence[] }))
  const keys = await db.pages
    .where('documentId')
    .anyOf(scope.map((n) => n.id))
    .primaryKeys()
  if (!keys.length) throw Error('Dizin henüz hazır değil.')
  const scores = options.map(() => [] as { score: number; e: Evidence }[])
  for (let i = 0; i < keys.length; i += 100) {
    const pages = (await db.pages.bulkGet(keys.slice(i, i + 100))).flatMap((p) => (p ? [p] : []))
    for (const [j, o] of options.entries()) {
      const normalized = new Set(normalize(o.text).split(/\s+/))
      const input = { notes: scope, stem: q.stem, query: o.text }
      const hits = rank(pages, input)
      const direct = new Map(hits.map((h) => [h.block.evidenceId, h.score]))
      for (const p of pages)
        for (const b of p.blocks) {
          if (!b.text) continue
          if (
            !direct.has(b.evidenceId) &&
            !normalize(b.text)
              .split(/\s+/)
              .some((w) => w.length > 1 && normalized.has(w))
          )
            continue
          const e = check(o.text, b)
          const score = direct.get(b.evidenceId) ?? 0
          if (e.effect !== 'unknown' || score > 0)
            scores[j].push({ score: score + (e.effect === 'unknown' ? 0 : 100), e })
        }
      scores[j].sort((a, b) => b.score - a.score).splice(7)
    }
    await new Promise((r) => setTimeout(r, 0))
  }
  for (const [j, o] of options.entries()) {
    const old = q.options[j].links
    o.links = scores[j]
      .slice(0, 4)
      .map(
        ({ e }) => old.find((l) => l.source.region === e.source.region && l.quote === e.quote) ?? e,
      )
    for (const link of old)
      if (
        link.review !== 'candidate' &&
        !o.links.some((l) => l.id === link.id) &&
        scope.some((n) => n.id === link.source.doc)
      )
        o.links.push(link)
  }
  return { ...q, options }
}
export function newQuestion(raw = '', kind: Question['kind'] = 'personal'): Question {
  return { id: uid(), created: Date.now(), ...parseQuestion(raw), kind, ...emptyMeta, keys: [] }
}
export function validateQuestion(q: Question) {
  if (!q.stem.trim() || q.options.length < 2 || q.options.some((o) => !o.text.trim()))
    throw Error('Kökü ve okunabilen en az iki seçeneği gir.')
  if (new Set(q.options.map((o) => o.letter)).size !== q.options.length)
    throw Error('Aynı seçenek harfi iki kez kullanılmış.')
  if (q.kind === 'archive' && (!/^\d{4}$/.test(q.year) || !q.exam.trim() || !q.num.trim()))
    throw Error('Arşiv için yıl, sınav kimliği ve soru numarası gerekli.')
  if (q.keys.length && !q.options.some((o) => o.letter === q.keys.at(-1)?.letter))
    throw Error('Anahtardaki seçenek bulunamadı.')
}
export function cloze(link: Evidence) {
  const quote = link.quote
  const tokens = words(quote)
  const answer = link.replacement || tokens.at(-1)
  if (!answer || tokens.length < 2 || !quote.includes(answer) || link.review === 'rejected')
    throw Error('Alıştırma için doğrulanmış bir metin gerekli.')
  const pos = quote.lastIndexOf(answer)
  return { question: quote.slice(0, pos) + ' _____ ' + quote.slice(pos + answer.length), answer }
}
