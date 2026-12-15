import { semanticPassages } from './search-passages'
import { negative, normalize } from './terms'
import type { Block, Hit } from './types'

// Retrieval hints only. These keys are never written to the PDF, quoted, or
// used by the correct/incorrect answer checker.
const vocabulary = [
  'zar membran',
  'yalancizar psodomembran psodomembranoz',
  'iltihap iltihab inflamasyon enflamasyon',
  'iltihapli inflamatuar inflamatuvar',
  'kanama hemoraji',
  'yutmaguclugu disfaji',
  'bagirsak bagirsag barsak barsag intestinal',
  'yemekborusu ozofagus ozefagus esophagus',
  'gis gastrointestinal',
  'mide gastrik stomach',
  'karaciger hepar hepatik liver',
  'bobrek renal kidney',
  'kolon kolonik kalinbagirsak',
  'kalp kardiyak heart',
  'akciger pulmoner lung',
  'hucre cell',
  'doku tissue',
  'sivi mayi',
  'yag lipit lipid',
  'kotuhuylu malign',
  'iyihuylu benign',
  'basinc tansiyon',
  'artis artma',
  'renk color',
  'alan bolge kisim',
  'tabaka katman',
  'volkan yanardag',
  'neden sebep',
  'birikim depolanma',
  'bariyer engel',
  'koruma koruyucu',
  'gucluk zorluk',
  'azalma dusus',
  'tamami butun',
]
const aliases = new Map<string, string>()
for (const entry of vocabulary) {
  const [head, ...variants] = entry.split(' ')
  for (const term of [head, ...variants]) aliases.set(term, head)
}

const filler = new Set(
  [
    'hangi hangisi nasil neden ne nedir neydi nerede neredeydi kim hoca hocanin not notlarimda konu bana',
    'bir bu su olan olarak var yok ile icin ve veya da de mi mu ilgili acikla anlat anlatildi acikliyordu anlatiyor',
    'gibi benzer benzeri benzetmesi benzetmisti yapi yapilar yapilarin gorulmesi gorulen izlenmesi olmasi olusuyor',
    'durum sekilde dogru daha sonra kadar arasinda farki yuzunden gorunumu hastalik ornek birlikte oldugu oldugunu',
    'uzerinde uzerine eden birbirinden birbirine olur yapilan kullanilan gostermek gosteren gosterilen',
  ]
    .join(' ')
    .split(' '),
)
const suffix =
  /(?:lar|ler)(?:i|in|inin|ina|ine|inda|inde|indan|inden|dan|den|da|de|daki|deki|ini|la|le)?$|(?:s?[iu]n[iu]n|s?[iu]n(?:da|de|dan|den|daki|deki|a|e)|[dt]aki|[dt]eki|[dt]an|[dt]en|[dt]a|[dt]e|yla|yle|ya|ye|nin|nun|si|su|yi|yu|ni|nu|in|un|dir|tir|dur|tur|mekte|makta|mesi|masi|meyi|mayi|iyor|uyor|n?mis|n?mus|an|en)$/
export function forms(word: string) {
  const keys = new Set<string>()
  if (word.length < 3 || filler.has(word)) return keys
  const add = (s: string) => {
    if (s.length < 3 || filler.has(s)) return
    keys.add(aliases.get(s) ?? s)
  }
  add(word)
  if (word.length >= 5 && /[aeiu]$/.test(word)) {
    const base = word.slice(0, -1)
    if (aliases.has(base)) add(base)
    if (base.endsWith('d')) add(base.slice(0, -1) + 't')
  }
  if (word.length >= 7 && /(?:me|ma)$/.test(word)) add(word.slice(0, -2))
  let stem = word.replace(suffix, '')
  if (stem === word && word.length > 5) stem = word.replace(/[aeiu]$/, '')
  if (stem.length >= 4 || aliases.has(stem)) {
    add(stem)
    if (stem.endsWith('g')) add(stem.slice(0, -1) + 'k')
    if (stem.endsWith('b')) add(stem.slice(0, -1) + 'p')
    if (stem.endsWith('d')) add(stem.slice(0, -1) + 't')
    if (stem.length > 6 && stem !== word && /(?:ma|me|masi|mesi)$/.test(stem))
      add(stem.replace(/(?:ma|me|masi|mesi)$/, ''))
  }
  return keys
}

export function tokens(normalized: string) {
  return normalized
    .replace(
      /\b(yemek borusu|kalin bagirsak|yalanci zar|yutma guclugu|iyi huylu|kotu huylu)/g,
      (s) => s.replace(' ', ''),
    )
    .split(' ')
}

function passageHit(group: Block[], score: number, words: string[]): Hit {
  return {
    block: { ...group[0], rects: group.flatMap((b) => b.rects) },
    score,
    candidate: true,
    match: { kind: 'semantic', words },
  }
}

export function restoreSemantic(blocks: Block[], source: string) {
  const group = semanticPassages(blocks).get(source)
  return group ? passageHit(group, 0, []) : undefined
}

export function questionPage(blocks: Block[]) {
  const options = new Set<string>()
  let prompt = false
  for (const b of blocks) {
    const option = /^\s*([a-e])[.)]\s*\S/i.exec(b.text)
    if (option) options.add(option[1].toUpperCase())
    if (
      /^(?:\d{1,3}[.)]\s*\S|.*\?[\s)]*$)/.test(b.text) ||
      /\b(asagidakilerden|hangisi\w*|seciniz|cikmis sorular)\b/.test(b.normalized)
    )
      prompt = true
    if (options.size >= 3 || (prompt && options.size >= 2)) return true
  }
  return false
}

export function negativeMeaning(normalized: string) {
  // "Yoksa" joins alternatives, and a noun such as "görülme olasılığı"
  // describes an occurrence. Neither is equivalent to "görülmez".
  return negative.test(
    normalized.replace(
      /\byoksa\b|\b(?:gorulme|izlenme|bulunma|beklenme) (?=(?:olasilig|siklig|ihtimal|oran|risk|zaman|neden))/g,
      ' ',
    ),
  )
}

export function semanticMatcher(query: string, scores: Record<string, number>) {
  const terms = new Map<string, number>()
  const lengths: number[] = []
  let count = 0
  const input = tokens(query)
  for (const word of input) {
    const keys = forms(word)
    if (!keys.size || [...keys].some((k) => terms.has(k))) continue
    for (const key of keys) terms.set(key, count)
    lengths.push(Math.min(...[...keys].map((key) => key.length)))
    count++
  }
  const comparison = /^(?:gibi\w*|benze\w*|andiran|animsatan)$/
  const compared = new Set<number>()
  const negated = negativeMeaning(query)
  const openQuestion = !negated && /\b(nasil|farki?|neden|neydi|acikla|anlat)\b/.test(query)
  const comparisons = new Map<string, number | undefined>()
  const identify = (word: string) => {
    if (!comparisons.has(word)) {
      const key = [...forms(word)].find((k) => terms.has(k))
      comparisons.set(word, key ? terms.get(key) : undefined)
    }
    return comparisons.get(word)
  }
  for (let i = 1; i < input.length; i++) {
    const index = identify(input[i - 1])
    if (comparison.test(input[i]) && index !== undefined) compared.add(index)
  }
  const top = Object.values(scores).sort((a, b) => b - a)
  return (blocks: Block[]): Hit | undefined => {
    if (!count) return
    let best: Hit | undefined
    for (const [id, group] of semanticPassages(blocks)) {
      const similarity = scores[id] ?? 0
      const normalized = group.map((b) => b.normalized || normalize(b.text)).join(' ')
      const opposite = negativeMeaning(normalized) !== negated
      if (opposite && !openQuestion) continue
      const words = tokens(normalized)
      const anchors = new Map<number, number>()
      let analogy = false
      for (const [i, word] of words.entries()) {
        const index = identify(word)
        if (index === undefined) continue
        anchors.set(index, (anchors.get(index) ?? 0) + 1)
        if (compared.has(index) && words.slice(i + 1, i + 5).some((w) => comparison.test(w)))
          analogy = true
      }
      // A single weak resemblance is common in long libraries. A result
      // without any shared concept needs a clear, isolated model match.
      const decisive =
        similarity >= 0.79 &&
        similarity === top[0] &&
        similarity - (top[1] ?? 0) >= 0.035 &&
        words.length >= 4
      const longest = Math.max(0, ...[...anchors.keys()].map((i) => lengths[i]))
      if (opposite && anchors.size < 3) continue
      const repeats = Math.max(
        0,
        ...[...anchors].map(([i, n]) => (lengths[i] >= 10 ? Math.min(2, n - 1) : 0)),
      )
      const supported =
        analogy ||
        repeats ||
        anchors.size >= 3 ||
        (anchors.size === 2 && (similarity > 0 || longest >= 7 || anchors.size / count >= 0.6)) ||
        (anchors.size === 1 && similarity >= 0.66 && longest >= 6 && words.length >= 4)
      if (!decisive && !supported) continue
      const sparse = anchors.size === 1 && !analogy && !repeats && !decisive
      const boost = Math.max(0, similarity - 0.44) * (sparse ? 7 : 13)
      const score =
        2.6 * anchors.size +
        boost +
        (decisive ? 2 : 0) +
        (analogy ? 6 : 0) +
        Math.max(0, Math.min(longest, 15) - 7) * 0.52 +
        repeats * 3.2
      if (best && best.score >= score) continue
      const excerpt = group.map((b) => b.text).join(' ')
      const matches = new Map<number, string>()
      for (const word of excerpt.match(/[\p{L}\p{M}]+/gu) ?? []) {
        const index = identify(normalize(word))
        if (index !== undefined) matches.set(index, word)
        if (matches.size === 4) break
      }
      best = passageHit(group, score, [...matches.values()])
    }
    return best
  }
}
