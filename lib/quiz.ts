import { normalize } from './terms'
import { root } from './search-terms'
import { forms } from './semantic-search'
import type { Candidate, Fragment, Term } from './quiz-source'

export const maxQuestions = 50
export const validCount = (n: number) => Number.isInteger(n) && n > 0 && n <= maxQuestions
export type Choice = Fragment & { text: string; offset: number }
export type QuizQuestion = { choices: Choice[]; correct: number; reverse: boolean }
type Embeddings = Map<string, Float32Array>

export const masked = (choice: Choice) =>
  choice.quote.slice(0, choice.offset) +
  '____' +
  choice.quote.slice(choice.offset + choice.text.length)

export function questionView(q: QuizQuestion) {
  const key = q.choices[q.correct]
  const stem = masked(key)
  const options = q.choices.map((c) => (q.reverse ? masked(c) : c.text))
  if (q.reverse)
    return { title: 'Bu ifade hangi cümledeki boşluğa aittir?', body: key.text, options }
  const [before, after] = stem.split('____').map((part) => part.trim())
  const tail = after.replace(/^[,:]\s*/, '').replace(/[.!]$/, '')
  // Only ask a direct question when the source already supplies the entire
  // predicate. Otherwise preserve its wording and ask for the missing span.
  if (before && /^(denir|adi verilir|denilmektedir|olarak adlandirilir)$/.test(normalize(after)))
    return {
      title: 'Slayttaki tanıma göre',
      body:
        before +
        ' ' +
        (normalize(after).startsWith('olarak') ? 'nasıl adlandırılır?' : 'ne ad verilir?'),
      options,
    }
  if (
    !before &&
    after.startsWith(',') &&
    !tail.includes(',') &&
    !/\b(?:ama|cunku|fakat|vakalarinda|olgularinda|durumunda|acisindan|sonucunda|yonunden)\b/.test(
      normalize(tail),
    ) &&
    /^\p{Ll}/u.test(tail) &&
    !/^(?:ise|ve|ile|veya|bir|gibi|adli|olan|denilen|sonrasi|ancak|olarak)\b/.test(
      normalize(tail),
    ) &&
    !/(?:den|dan|inde|inda|nin|nun|yla|yle|leri|lari|de|da|te|ta|un|in|si|su)$/.test(
      normalize(key.text),
    ) &&
    /\b\w+(?:dir|tir|dur|tur|mektedir|maktadir)$/.test(normalize(tail))
  )
    return { title: 'Ders notuna göre', body: 'Aşağıdakilerden hangisi ' + tail + '?', options }
  if (/^____\s*[:–-]\s+/.test(stem) && /[.!]$/.test(stem))
    return {
      title: 'Bu açıklama hangi başlığa ait?',
      body: stem.replace(/^____\s*[:–-]\s+/, ''),
      options,
    }
  if (
    /^(?:denir|adi verilir|denilmektedir|olarak adlandirilir)\b/.test(
      normalize(stem.split('____')[1]),
    )
  )
    return { title: 'Notta bu tanım için hangi terim kullanılmış?', body: stem, options }
  return { title: 'Slayttaki cümleyi hangi ifade tamamlar?', body: stem, options }
}

function family(s: string) {
  const keys = new Set<string>()
  for (const t of normalize(s).split(' ')) {
    keys.add(t)
    for (const stem of forms(t)) if (stem.length >= 4) keys.add(stem)
  }
  return keys
}
function relatedWord(a: Set<string>, b: Set<string>) {
  for (const w of a) if (b.has(w)) return true
  return false
}

function similarity(a: Float32Array, b: Float32Array) {
  let dot = 0
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i]
  return dot
}

function shuffle<T>(items: T[]) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[items[i], items[j]] = [items[j], items[i]]
  }
  return items
}

export function embeddingInputs(samples: Candidate[]) {
  // Group by length to avoid padding every keyword to a paragraph in WASM.
  return [...new Set(samples.flatMap((s) => [s.quote, ...s.terms.map((t) => t.text)]))].sort(
    (a, b) => a.length - b.length,
  )
}

function concept(sample: Candidate, term: Term, vectors: Embeddings) {
  const sentence = vectors.get(sample.quote)!,
    word = vectors.get(term.text)!
  const relevance = similarity(sentence, word)
  const score = term.weight * 0.17 + relevance
  const choice: Choice = {
    page: sample.page,
    ids: sample.ids,
    quote: sample.quote,
    text: term.text,
    offset: term.offset,
  }
  return { score, choice, word, sentence, keys: family(term.text), context: family(sample.quote) }
}

type Concept = ReturnType<typeof concept>

function alternatives(key: Concept, pool: Concept[]) {
  const ranked = []
  for (const other of pool) {
    if (
      key.choice.quote === other.choice.quote ||
      relatedWord(other.keys, key.context) ||
      relatedWord(key.keys, other.context)
    )
      continue
    const proximity = similarity(key.word, other.word)
    if (proximity > 0.94) continue
    const sameShape = key.choice.text.includes(' ') === other.choice.text.includes(' ')
    const sameEnding =
      normalize(key.choice.text).slice(-2) === normalize(other.choice.text).slice(-2)
    const score =
      proximity +
      0.25 * similarity(key.sentence, other.sentence) +
      (sameShape ? 0.3 : 0) +
      (sameEnding ? 0.2 : 0) +
      other.score * 0.42
    ranked.push({ other, score })
  }
  ranked.sort((a, b) => b.score - a.score)
  const choices = [key]
  for (const { other } of ranked) {
    if (
      choices.some(
        (c) =>
          relatedWord(c.keys, other.keys) ||
          c.choice.quote === other.choice.quote ||
          similarity(c.word, other.word) > 0.94,
      )
    )
      continue
    choices.push(other)
    if (choices.length === 4) return choices
  }
}

// MiniLM ranks possible answer spans against their own sentence, then matches
// distractors in the same document. Favour distinct pages and concepts over
// repeating four near-identical definitions from a single slide.
export function composeQuiz(
  samples: Candidate[],
  vectors: Embeddings,
  count: number,
): QuizQuestion[] {
  if (!validCount(count)) throw Error('Soru sayısı geçersiz.')
  const pool: Concept[] = []
  const candidates = samples.map((sample) => {
    const concepts = sample.terms
      .map((t) => concept(sample, t, vectors))
      .sort((a, b) => b.score - a.score)
    pool.push(...concepts.filter((t, i) => i === 0 || t.score >= concepts[0].score - 0.3))
    return {
      concepts,
      quality: sample.quality * 0.18 + concepts[0].score + Math.random() * 0.2,
      similarity: 0,
    }
  })
  const used = new Set<string>(),
    pages = new Map<number, number>()
  const order = shuffle([0, 1, 2, 3])
  const positions = shuffle(Array.from({ length: count }, (_, i) => order[i % 4]))
  const result: QuizQuestion[] = []
  while (candidates.length && result.length < count) {
    const priority = (c: (typeof candidates)[number]) =>
      c.quality - c.similarity * 0.96 - (pages.get(c.concepts[0].choice.page) ?? 0) * 0.45
    candidates.sort((a, b) => priority(b) - priority(a))
    const candidate = candidates.shift()!
    if (candidate.similarity > 0.955) continue
    for (const key of candidate.concepts) {
      const identity = normalize(key.choice.text)
        .split(' ')
        .map((token) => {
          const base = root(token)
          return base === token && token.length > 5 ? token.replace(/[aeiu]$/, '') : base
        })
        .join(' ')
      if (used.has(identity)) continue
      const options = alternatives(key, pool)
      if (!options) continue
      const choices = shuffle(options.slice(1).map((x) => x.choice))
      const correct = positions[result.length]
      choices.splice(correct, 0, key.choice)
      const reverse = result.length % 4 === 2 && choices.every((o) => o.quote.length <= 150)
      result.push({ choices, correct, reverse })
      used.add(identity)
      pages.set(key.choice.page, (pages.get(key.choice.page) ?? 0) + 1)
      for (const other of candidates)
        other.similarity = Math.max(
          other.similarity,
          similarity(key.sentence, other.concepts[0].sentence),
        )
      break
    }
  }
  return result
}

export function grade(questions: QuizQuestion[], answers: (number | null)[]) {
  let correct = 0,
    blank = 0
  const retry: QuizQuestion[] = []
  questions.forEach((q, i) => {
    if (answers[i] === q.correct) correct++
    else {
      if (answers[i] == null) blank++
      retry.push(q)
    }
  })
  return { correct, blank, wrong: retry.length - blank, retry }
}
