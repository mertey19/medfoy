import { normalize, quantities } from './terms'

// Compare complete identifiers. A short query may omit the number or final
// letter, but an explicitly supplied number or letter is never a typo hint.
const symbol = /^([a-z]{2,6})(\d{1,4})([a-zα-ω]?)$/u
const spaced = /(^| )([a-z](?: [a-z]){2,5})(?= |\d|$)/g

export function joinInitials(text: string) {
  return text.replace(spaced, (_, space, initials) => space + initials.replaceAll(' ', ''))
}

export function codePrefix(query: string, word: string) {
  if (query.length < 3 || !word.startsWith(query) || word.length === query.length) return false
  const parsed = symbol.exec(word)
  return !!parsed && (query === parsed[1] || query === parsed[1] + parsed[2])
}

export function numberedCode(word: string) {
  return symbol.test(word)
}

// Show the source spelling in the result, including OCR separators and case.
export function sourceCode(excerpt: string, code: string) {
  const spellings = excerpt.match(
    /(?:\p{L}{2,6}|(?:\p{L}[.\s-]+){2,5}\p{L})[.\s-]*\d{1,4}(?:[.\s-]*\p{L}(?![\p{L}\d]))?/gu,
  )
  return spellings?.find((s) => normalize(s).replaceAll(' ', '') === code) ?? code
}

// A specific identifier in a question is stronger evidence than incidental
// words such as "geni" or a page number. Avoid treating all prose as codes.
export function codeAnchor(raw: string, words: string[]) {
  const numbered = words.filter(numberedCode)
  if (numbered.length) return numbered.length === 1 ? numbered[0] : undefined
  const capitals = raw.match(/\b[A-Z]{3,6}\b/g)?.map(normalize)
  const geneQuery = capitals && /\bgen(?:i|in|inde|inin|ler\w*)?\b/.test(normalize(raw))
  const names = words.filter(
    (word) =>
      /^[a-z]{3,6}$/.test(word) &&
      (!/[aeiou]/.test(word) || (geneQuery && word !== 'gen' && capitals.includes(word))),
  )
  return names.length === 1 ? names[0] : undefined
}

// Only collapse a separated number when the query points to this label.
// This keeps ordinary counts, doses and dates separate from nearby words.
export function codePattern(query: string) {
  const text = joinInitials(normalize(query))
  const candidates = new Set<string>()
  for (const word of text.split(' ')) {
    if (/^[b-df-hj-np-tv-z]{3,6}$/.test(word)) candidates.add(word)
  }
  const labels = /(?:^| )([a-z]{2,6})( ?)(\d{1,4})(?=(?: ?([a-zα-ω]+))?(?: |$))/gu
  for (const match of text.matchAll(labels)) {
    const [, root, space, digits, next] = match
    if (space && next && quantities(digits + next).length) {
      candidates.delete(root)
      continue
    }
    if (
      !space ||
      next?.length === 1 ||
      (root.length === 3 && text === match[0]) ||
      !/[aeiou]/.test(root)
    )
      candidates.add(root)
  }
  if (!candidates.size) return
  const names = [...candidates].join('|')
  // The alternatives contain only bounded lowercase Latin letters.
  return new RegExp('(^| )(' + names + ') ?(\\d{1,4})(?: ?([a-zα-ω]))?(?= |$)', 'gu')
}

export function compactCodes(text: string, pattern?: RegExp) {
  if (!pattern || !/\d/.test(text)) return text
  return text.replace(pattern, '$1$2$3$4')
}
