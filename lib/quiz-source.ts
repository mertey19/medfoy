import { questionPage } from './semantic-search'
import { normalize } from './terms'
import type { Block, Note, Scan } from './types'

export type Fragment = { page: number; ids: string[]; quote: string }
export type Term = { text: string; offset: number; weight: number }
export type Candidate = Fragment & { terms: Term[]; quality: number }

const instructions =
  /\b(?:slayt\w*|hoca\w*|soru\w*|cikmis\w*|asagidakilerden|hangisi\w*|okundu|gosterildi|gecildi|bakalim|tesekkur\w*|sinav\w*|gordugunuz|diyelim|arkadaslar|sene\w*|notcu\w*|cevap\w*|ezber\w*|unutmayin|sekil \d|tablo \d|copyright|www|https?|dr|prof|kaynakca)\b/
// Ignore discourse markers, conjunctions, vague pronouns and inflected verbs.
// A word alone, even with high embedding similarity, is not always a concept.
const filler = new Set(
  [
    'alanda alani alinan altinda altta ancak anlamda anlamina arasinda artik asagi asagiya aslinda',
    'ayni aynisi ayrica baska baskin bazen bazilari belirgin biraz bircok birden biri birisi',
    'biriyle birlikte bizim boyle boyunca boyutunda bundan bunlar bunlara bunlari bunlarin bunun',
    'bununla burada buralarda burasi buyuk buyuklugu buyuklugunde calisma cogu coktur cunku daha',
    'dahi degil degisiklikler denilen denilenlerin devam diger disinda diye dogru durumda duzeyde',
    'edilen farkli fazla gecen gelen geliyor genellikle gereken gerekli gibi gore gorulen gorunumu',
    'halde hali halinde haline hastalar hatta hemen henuz hizli icin icinde icine ikisi ileri',
    'ilgili kabaca kadar karsilik karsin karsisinda kendi kisilerde kismi kisminda kismindan',
    'konuda kucuk mesela meydana mumkun nadiren nedeni nedeniyle nedenle normal normalde olanlar',
    'olaydir oldugu oldukca olduklari olmayan olusan once onceki onemli orada orasi ornegin',
    'ozellikle rastlanan sadece sartlarda sayida sebeple sekilde sekli seyler siklikla simdi',
    'simdilik sirada size sizin sonra sonrasinda sonu sonucu sonucunda takim talep taraf tarzi',
    'tarzinda ustte uzerinde uzerine vardir varken varsa verdi yalniz yani yasinda yasindan yerde',
    'yine yoksa yoktur yukari yukariya zaman zamanda zamanla sinirlari tespit tanim iliskili gorunumlu olarak olanlarda kaynakli',
  ]
    .join(' ')
    .split(' '),
)
const grammatical =
  /(?:yoruz|yorum|digimizi|dugumuzu|digimizde|dugumuzda|siyla|siyle|yken|rken|siniz|seniz|saniz|iniz|oldugu|digimiz|dugumuz|arak|erek|mesi|masi|daki|deki|digi|dugu|diginde|dugunda|mektedir|maktadir|makta|mekte|abilir|ebilir|iyor|uyor|acak|ecek|mustur|mistir|dir|tir|dur|tur|mek|mak|madigi|medigi|miyor|muyor|ilm[iu]s|iyle|uyla|lasir|lesir|lir|ilir|ulur|lenir|lanir|lmaz|lmez|denir|neden|degil|dikleri|duklari|arsa|erse|ursa|irse|irken|yince|yinca|malari|meleri|miz|miza|muz|mayi|meyi|misiz|halde|masina|mesine|mis|mus|tigi|tugu|dugunu|digini|seler|gibi|ince|unca|olmak|edilen|bilmek|memiz|amiz|melidir|malidir)$/
const action =
  /^(?:goru|goster|bakti|olma|olustur|bulun|yapil|olabil|ornek|denil|izlen|anlat|etmek|diyoruz|veril|burad|bunlar|bazen|ozellik|herhangi|bildig|karsim|rastla|kullan|dusun|dedig|icerisin|sekild|gibi|gorsel|ortaya|sagla|gereki|edil|yapti|basla|diger|baktig|gelen|sirasin|oluyor|oldu|gorul|ozellik|ilerle|geldi|diyebil|etkileyen|ortaya|gerek|yukar|devam|olurs|kesit|altta|genell|kismi|sirasi|bulgu|gecil|acikla|sahip)/
const technical =
  /(?:it|itis|oz|osis|om|oma|oid|emi|ezi|azi|plazi|loji|pati|siyon|tik|sit|tomi|skopi|az|ojen|ofil|blast|enzim|karsinom|fibroz|genetik|klinik|kronik|primer|benign|malign|sendrom|tumor|kanser)(?:[iu]|ler|lar|leri|lari|un|in|de|da|ta|te)?$/
const modifier =
  /(?:ik|al|el|if|sel|oz|benign|malign|primer|sekonder|akut|kronik|dusuk|yuksek|uler|iler|oner|oid|hucreli|inflamatuar|inflamatuvar)$/
const nextNoun =
  /^(?:sendrom|hastali|dokusu|kanser|tumor|hucres|hucreler|boyasi|boyama|eksiklig|tabaka|hasari|yetersizlig|birikim|basinci|yapisi|sistemi|oran[ıi]|paterni)/
const vagueNoun =
  /^(?:hasta|hucre|geninde|kisim|doku|tabaka|degisiklik|tani|olay|lezyon|bolge|neden|anlam|belirti|duzey|siklik|yas|ozellik|boyut|yapi|gorsel|gorunt|genc|kadin|erkek|alan|bun|iceri[kğg]|olmadi|kendi|kisi|zaman|cocuk|icinde|iceri|birbir|farkli|asagi|icine|cevresi|tedavisi)/
const wordPattern = /[\p{L}\p{M}]+(?:[-’'][\p{L}\p{M}]+)*/gu

// Use one canonical representation for extraction and for verifying a saved
// question against the current scan. Never reconstruct text from model output.
export function joinLines(lines: string[]) {
  return lines.join(' ').replace(/\s+/g, ' ').trim()
}

function sameColumn(a: Block, b: Block) {
  const x = a.rects[0],
    y = b.rects[0]
  if (!x || !y || a.regionType === 'title' || b.regionType === 'title') return false
  const gap = y.y - x.y - x.height
  return (
    Math.abs(x.x - y.x) < 0.057 &&
    gap >= -0.4 * x.height &&
    gap <= Math.min(0.03, Math.max(x.height, y.height) * 1.25) &&
    Math.max(x.height, y.height) < 1.55 * Math.min(x.height, y.height)
  )
}

function* passages(blocks: Block[]) {
  // Keep two-column slides and overlaid OCR separate. Continue a wrapped
  // sentence only in a geometrically aligned run, never across a page break.
  const runs: Block[][] = []
  for (const b of blocks) {
    const last = runs
      .slice(-12)
      .reverse()
      .find((r) => {
        const prev = r[r.length - 1]
        return (
          r.length < 16 &&
          (prev.confidence === null) === (b.confidence === null) &&
          prev.parentRegionId === b.parentRegionId &&
          sameColumn(prev, b) &&
          !/[.!?]$/.test(prev.text.trim()) &&
          !/^(?:[•▪●–-]|\d+[.)]\s)/.test(b.text.trim())
        )
      })
    if (last) last.push(b)
    else runs.push([b])
  }
  for (const run of runs) {
    const lines = run.map((b) => joinLines([b.text]))
    const raw = joinLines(lines)
    for (const part of raw.matchAll(/[^.!?]+(?:[.!?]+|$)/gu)) {
      const quote = part[0].replace(/^[\s•▪●–-]+/u, '').trim()
      if (
        quote.length < 30 ||
        quote.length > 245 ||
        !/^(\p{Lu}|\d)/u.test(quote) ||
        /\?|(?:https?:|www\.)|[\u0000-\u001f\uFFFD|<>{}~_]|\p{Ll}\d\p{Ll}|\p{Ll}\p{Lu}\p{Ll}/u.test(
          quote,
        )
      )
        continue
      const start = part.index + part[0].indexOf(quote),
        end = start + quote.length
      let offset = 0
      const relevant = run.filter((_, i) => {
        const left = offset
        offset += lines[i].length + 1
        return left < end && offset - 1 > start
      })
      if (!relevant.length || !joinLines(relevant.map((b) => b.text)).includes(quote)) continue
      yield { quote, blocks: relevant }
    }
  }
}

function terms(quote: string) {
  const words = [...quote.matchAll(wordPattern)].map((m) => ({
    text: m[0],
    key: normalize(m[0]),
    offset: m.index,
  }))
  if (words.length < 5 || words.length > 34) return []
  const choices: Term[] = []
  for (const [i, w] of words.entries()) {
    const { text, key, offset } = w
    const acronym = /^\p{Lu}{3,8}$/u.test(text)
    if (
      (key.length < 5 && !acronym) ||
      key.length > 27 ||
      filler.has(key) ||
      action.test(key) ||
      grammatical.test(key) ||
      /['’]/.test(text) ||
      /['’]/.test(quote[offset + text.length] ?? '') ||
      i === words.length - 1
    )
      continue
    if (words.some((t) => t !== w && t.key.startsWith(key.slice(0, Math.max(5, key.length - 2)))))
      continue
    const next = words[i + 1]
    const before = words[i - 1]
    const compound = modifier.test(key) || nextNoun.test(next?.key ?? '')
    const contiguous =
      next && next.offset === offset + text.length + 1 && quote[offset + text.length] === ' '
    let weight =
      (technical.test(key) ? 2 : 0) +
      (i === 0 ? 1 : 0) +
      (acronym ? 1 : 0) +
      Math.min(1, key.length / 12)
    if (
      next &&
      contiguous &&
      next.key.length >= 4 &&
      !action.test(next.key) &&
      !/['’]/.test(next.text) &&
      !grammatical.test(next.key) &&
      !filler.has(next.key) &&
      compound &&
      !/(?:den|dan|ten|tan|leri|lari|inda|inde|den|dan|ler|lar|yla|yle|unun|inin|gene|sinda|sinde|sin[ia]|sini|daki|deki)$/.test(
        key,
      ) &&
      !modifier.test(next.key) &&
      !/^(?:olm|eser|benin|basta|oner|gibi|uygun|gerek)/.test(next.key) &&
      i < words.length - 2
    ) {
      choices.push({
        text: quote.slice(offset, next.offset + next.text.length),
        offset,
        weight:
          weight +
          1.6 +
          (technical.test(next.key) ? 1 : 0) +
          (words[i + 2]?.key === 'denir' ? 3 : 0),
      })
    }
    if (
      vagueNoun.test(key) ||
      (before &&
        modifier.test(before.key) &&
        w.offset === before.offset + before.text.length + 1 &&
        !filler.has(before.key))
    )
      continue
    // Don't shorten an adjective + noun to just the adjective if the full
    // concept has already been selected as the answer to another question.
    if (
      !modifier.test(key) ||
      (!contiguous && !/(?:tik|kronik|primer|akut|dusuk|yuksek)$/.test(key))
    ) {
      if (next?.key === 'denir') weight += 3
      if (i === 0 && quote[offset + text.length] === ',') weight += 1
      if (quote[offset + text.length] === ':') weight += 3
      choices.push({ text, offset, weight })
    }
  }
  return choices.sort((a, b) => b.weight - a.weight).slice(0, 3)
}

export function candidatesForPage(note: Note, page: Scan): Candidate[] {
  if (
    note.exam ||
    note.store === 'missing' ||
    note.id !== page.documentId ||
    note.failures[page.pageNumber]
  )
    return []
  const blocks = page.blocks.filter(
    (b) =>
      b.documentId === note.id &&
      b.versionHash === note.hash &&
      b.pageNumber === page.pageNumber &&
      b.regionType !== 'picture' &&
      b.regionType !== 'page' &&
      b.text.trim(),
  )
  if (
    questionPage(blocks) ||
    blocks.slice(0, 8).some((b) => /^(cikmislar|sorular|cevap anahtari)\b/.test(b.normalized))
  )
    return []
  const safe = blocks.filter((b) => b.confidence === null || b.corrected || b.confidence >= 85)
  const result: Candidate[] = []
  for (const { quote, blocks: source } of passages(safe)) {
    const normalized = normalize(quote)
    if (
      instructions.test(normalized) ||
      /(?:^|\s)[A-E]\)/.test(quote) ||
      /[=+]|[\p{Ll}][,']\p{Ll}['\s]|[\p{Ll}],\p{Ll}{2,}|\p{Ll}'\p{Ll}|[\p{Ll}]\p{Lu}|[@#]|\.{2,}/u.test(
        quote,
      )
    )
      continue
    if (
      /\b(?:asistanlig\w*|ogrenci\w*|arkadas\w*|anlatti\w*|gecen yil|okuyun|okud\w*|bahsetti\w*|demisti\w*|yazmis\w*|diyece\w*|sizin|sizce|oyle|bence|karsiniza|arkasindaki|gostermis\w*|koymus\w*|burada|resimde|yukarida|asagida|sagda|solda|bu sayfada|kitapta)\b/.test(
        normalized,
      )
    )
      continue
    if (
      /^(?:o da |bu |bunda |bunlar |bunu |burasi|sonra |simdi |yine |yani |mesel\w* |bunun |bununla |ayni |sagda |altta |onlar |aslinda |bazen |sadece |onun |kabaca |yukaridaki|bunlarda |bunlardan |bundan |bu da |buras\w*|evet |hayir |neden |hangi )/.test(
        normalized,
      )
    )
      continue
    if (
      /\b(?:diyelim|bir sey|bilelim|derdik|soylenmisti|\w+(?:saniz|seniz|siniz)|hisset\w*|geciyor\w*|gecmis|isaretled\w*|hoslan\w*|anlasil\w*|listeliyor\w*|bakiyoruz|tahmin|bilmiyorum|tavsiye|gecmisti|kirmiziyla|arkadaslar|sinifta|gecti|gosterd\w*|kitabin|fotograf\w*|gorsel\w*|goruyor\w*|tarafinda|olabilirmis|okuyorum|gorduk|bahsediyor\w*|resim\w*)\b/.test(
        normalized,
      )
    )
      continue
    if ((quote.match(/\(/g)?.length ?? 0) !== (quote.match(/\)/g)?.length ?? 0)) continue
    if (
      /\b(?:anabilim|universite\w*|iletisim|fakulte\w*|telefon|eposta|mail|isimli|notlar|adres|dogum tarihi)\b|\d{6,}/.test(
        normalized,
      )
    )
      continue
    if (
      (quote.match(/\b\p{Lu}\p{Ll}+/gu)?.length ?? 0) > 4 ||
      /\s\d+\.$/.test(quote) ||
      (!/[.!]$/.test(quote) &&
        !quote.includes(':') &&
        (quote.split(' ').length > 11 || !/\p{Ll}\s\p{Ll}/u.test(quote)))
    )
      continue
    const options = terms(quote)
    if (!options.length) continue
    const quality =
      Number(/[.!]$/.test(quote)) * 2 +
      Number(quote.length >= 50 && quote.length <= 155) +
      Number(source.every((b) => b.confidence === null || b.corrected)) +
      options[0].weight * 0.5
    result.push({
      page: page.pageNumber,
      ids: source.map((b) => b.evidenceId),
      quote,
      terms: options,
      quality,
    })
  }
  return result.sort((a, b) => b.quality - a.quality)
}

export function verifyFragment(note: Note, page: Scan | undefined, fragment: Fragment) {
  if (
    !page ||
    page.documentId !== note.id ||
    page.pageNumber !== fragment.page ||
    !fragment.ids.length ||
    note.exam
  )
    return false
  const blocks = fragment.ids.map((id) =>
    page.blocks.find(
      (b) =>
        b.evidenceId === id &&
        b.documentId === note.id &&
        b.pageNumber === fragment.page &&
        b.versionHash === note.hash,
    ),
  )
  return blocks.every((b) => !!b) && joinLines(blocks.map((b) => b!.text)).includes(fragment.quote)
}
