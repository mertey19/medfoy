import { near, normalize, normalizedTerms, negative } from './terms'
import { codePrefix, compactCodes, joinInitials } from './search-codes'

// Only retrieval expands shorthand. Keep the words in quotations, OCR text,
// answer checking and the original index intact.
export function searchTerms(text: string) {
  return indexedTerms(normalize(text))
}
export function indexedTerms(text: string, pattern?: RegExp) {
  if (!text) return []
  const joined = compactCodes(joinInitials(text), pattern).replace(
    /\b(?:gis|gastro ?intestinal)(?: sistem(?:i|inde|in|inin)?)?\b/g,
    'gis',
  )
  // Keep the suffix of e.g. HNF1a intact. Only the ordinary parts go through
  // the measurement tokenizer which deliberately separates "25mg" into two terms.
  if (!/\d/.test(joined)) return normalizedTerms(joined)
  const chunks = joined.split(/(?:^| )([a-z]{2,6}\d{1,4}[a-zα-ω]?)(?= |$)/u)
  if (chunks.length === 1) return normalizedTerms(joined)
  return chunks.flatMap((s, i) => (i % 2 ? [s] : normalizedTerms(s)))
}

// Compare inflections, not arbitrary shared prefixes. Keep derivations below
// the score for a literal match. Short words and numbers need exact evidence.
const ending =
  /(?:lar|ler)(?:i|in|inin|inda|inde|indan|inden|daki|deki|ini|ina|ine)?$|(?:s?inin|s?unun|s?inda|s?inde|s?indan|s?inden|s?indaki|s?indeki|daki|deki|taki|teki|yla|yle|nin|nun|den|dan|si|su|yi|yu|li|lu|de|da|te|ta|in|un)$/
export function root(word: string) {
  const stem = word.replace(ending, '')
  if (stem.length >= 5 && stem !== word) return stem
  if (word.length >= 11 && word.endsWith('oz')) return word.slice(0, -2)
  return word
}

// Test one edit at the first differing position, then let near() handle
// the remaining edit. This avoids an edit-distance matrix per word.
function withinTwo(a: string, b: string) {
  if (Math.min(a.length, b.length) < 10 || Math.abs(a.length - b.length) > 2 || a[0] !== b[0])
    return false
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  if (i === Math.min(a.length, b.length)) return true
  const one = (word: string) => Math.abs(word.length - b.length) <= 1 && near(word, b) > 0
  const front = a.slice(0, i)
  return (
    (a.length >= b.length && one(front + a.slice(i + 1))) ||
    (a.length <= b.length && one(front + b[i] + a.slice(i))) ||
    one(front + b[i] + a.slice(i + 1)) ||
    (a[i] === b[i + 1] && a[i + 1] === b[i] && one(front + b[i] + b[i + 1] + a.slice(i + 2)))
  )
}

export function similarity(a: string, b: string) {
  if (a === b) return 1
  if (codePrefix(a, b)) return 0.84
  if (a === 'gis' || b === 'gis') {
    const long = a === 'gis' ? b : a
    return long.length >= 14 ? near('gastrointestinal', long) : 0
  }
  if (Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 10 || /\d/.test(a + b))
    return 0
  if (negative.test(a) !== negative.test(b)) return 0
  if (a === 'gorsel' || b === 'gorsel') {
    const word = a === 'gorsel' ? b : a
    const spelling = near('goruntu', word)
    if (spelling) return spelling
  }
  const shorter = a.length < b.length ? a : b
  const longer = a.length < b.length ? b : a
  if (longer === shorter + 'la' || longer === shorter + 'le') return 0.82
  if (/(?:da|de|ta|te)$/.test(shorter) && longer === shorter + 'ki') return 0.82
  const simple = near(a, b)
  if (simple) return simple
  if (a[0] !== b[0]) return 0
  const x = root(a),
    y = root(b)
  if (x === y) return 0.82
  if (x !== a || y !== b) {
    if (near(x, y) || near(x, b) || near(a, y)) return 0.69
  }
  return withinTwo(a, b) || withinTwo(x, y) ? 0.64 : 0
}

// Reuse term comparisons across repeated words, slide titles and nearby lines.
// The cache belongs to one bounded batch of pages.
export function matcher(query: string[]) {
  const vocabulary = new Map<string, number[]>()
  return (words: string[]) => {
    const best = query.map(() => 0)
    for (const word of words) {
      let values = vocabulary.get(word)
      if (!values) {
        values = query.map((q) => similarity(q, word))
        if (vocabulary.size * query.length < 100_000) vocabulary.set(word, values)
      }
      for (let i = 0; i < values.length; i++) best[i] = Math.max(best[i], values[i])
    }
    return best
  }
}

export function matchingWords(text: string, query: string[]) {
  const matches = new Map<string, string>()
  for (const word of text.match(/[\p{L}\p{M}][\p{L}\p{M}\d]*/gu) ?? []) {
    const [term] = searchTerms(word)
    if (term && term.length >= 3 && word.length <= 50 && query.some((q) => similarity(q, term) > 0))
      matches.set(term, word)
    if (matches.size === 4) break
  }
  return [...matches.values()]
}
