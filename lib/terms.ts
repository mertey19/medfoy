export function normalize(s: string) {
  return s
    .toLocaleLowerCase('tr')
    .replaceAll('ı', 'i')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/(\d),(\d)/g, '$1.$2')
    .replace(/[^\p{L}\d%.µμ]+/gu, ' ')
    .replace(/\.(?!\d)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}
const groups = [
  'karaciger liver hepar',
  'kalp heart cor',
  'bobrek kidney ren',
  'akciger lung pulmo',
  'dalak spleen lien',
  'beyin brain cerebrum',
  'sinir nerve nervus',
  'kas muscle musculus',
  'doku tissue',
  'hucre cell',
  'damar vessel',
  'kemik bone',
  'mide stomach gaster',
  'kan blood',
  'gorsel goruntu resim sekil fotograf',
  'ekg ecg elektrokardiyografi',
  'mrg mri',
  'bt ct',
  'usg ultrasonografi',
  'kbb otorinolarengoloji',
  'dna deoksiribonukleik',
  'hue renk color',
  'mikroskop mikroskopi',
]
const aliases = new Map(
  groups.flatMap((s) => s.split(' ').map((w) => [w, s.split(' ')[0]] as const)),
)
const skip = new Set(
  'acikla bul nerede neredeydi hangi hangisi nedir neden nasil bu ve veya ile bir icin mi mu ne olan slayt slayti slaytta hocanin koydugu hatirladigim goster asagidakilerden ilgili hangi notlarimda hakkinda soru nedir bana anlat olarak var'.split(
    ' ',
  ),
)
export function terms(s: string) {
  return normalizedTerms(normalize(s))
}
export function normalizedTerms(text: string) {
  return text
    .replace(/(\d)(?=[a-zμ%])/g, '$1 ')
    .replace(/%(?=\d)/g, '% ')
    .split(' ')
    .filter((w) => w && !skip.has(w) && (w.length > 1 || /[\dg%]/.test(w)))
    .map((w) => aliases.get(w) ?? w)
}
export function near(a: string, b: string) {
  if (a === b) return 1
  if (/\d/.test(a + b) || Math.min(a.length, b.length) < 5) return 0
  const short = a.length <= b.length ? a : b,
    long = short === a ? b : a
  const tail = long.slice(short.length)
  if (
    long.startsWith(short) &&
    /^(i|si|li|a|e|u|da|de|ta|te|in|un|ni|nu|den|dan|ler|lar|leri|lari|inda|inde|nin|daki|deki|udur|dir|tir|dur|tur|daki|taki|yle|yla)$/.test(
      tail,
    )
  )
    return 0.88
  if (long.length - short.length > 1 || short.length < 6) return 0
  let i = 0
  while (i < short.length && short[i] === long[i]) i++
  if (short.length < long.length) return short.slice(i) === long.slice(i + 1) ? 0.71 : 0
  const changed = short.slice(i + 1) === long.slice(i + 1)
  const swapped =
    short[i] === long[i + 1] && short[i + 1] === long[i] && short.slice(i + 2) === long.slice(i + 2)
  return changed || swapped ? 0.72 : 0
}
// "İzlenmesi" and "görülmesi" are verbal nouns, unlike "izlenmez" or
// "görülmemesi". Use the same distinction in ranking and quote verification.
export const negative =
  /\b(degil\w*|yok\w*|(?:beklenme|gorulme|bulunma|izlenme)(?!(?:si|leri|nin|yi|ye|k)\w*\b)\w*|yanlis\w*|negatif\w*|olmaz|not|absent)\b/

export function quantities(s: string) {
  return (
    normalize(s)
      .match(/\b\d+(?:\.\d+)?\s*(?:mg|ml|mm|cm|g|kg|μg|mcg|dl|μl|mmol|mol)\b/g)
      ?.map((x) => x.replace(/\s/g, '')) ?? []
  )
}
