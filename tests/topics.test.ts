import assert from 'node:assert/strict'
import { test } from 'node:test'
import { regions } from '../lib/regions'
import { topicIndex } from '../lib/topic-ranges'
import type { Note, Scan } from '../lib/types'

function note(id: string): Note {
  return {
    id,
    hash: 'hash-' + id,
    store: 'opfs',
    name: id + '.pdf',
    failures: {},
    textRevision: 3,
  } as Note
}
const first = note('takvim'),
  second = note('bahçe')
function page(n: Note, number: number, body: string, title?: string) {
  const lines = body
    .split('\n')
    .map((text, i) => ({ text, r: { x: 0.12, y: 0.28 + i * 0.09, width: 0.6, height: 0.025 } }))
  if (title) lines.unshift({ text: title, r: { x: 0.1, y: 0.08, width: 0.75, height: 0.055 } })
  return regions(n, number, { width: 800, height: 600, rotation: 0 }, lines)
}

function find(query: string, pages: Scan[], notes = [first, second]) {
  const index = topicIndex({ query, notes, stem: '' })
  index?.add(pages)
  return index?.results() ?? []
}

test('Kısa kodlar bütün notlarda bulunur, tam kodun son harfi ve numarası korunur', () => {
  const scans = [
    page(first, 1, '1'),
    page(first, 9, 'Kart HNF1a'),
    page(first, 10, 'Kart HNF1b'),
    page(first, 11, 'Kart HNF10'),
    page(first, 16, 'Hangisi?\nA) HNF1-a\nB) Kalem\nC) Kule'),
    page(second, 3, 'Kart HNF-1A'),
  ]
  const spans = (s: string) =>
    find(s, scans).map((r) => [r.documentId, r.ranges.map((g) => [g.start, g.evidence.length])])
  assert.deepEqual(spans('H.N.F.'), [
    [first.id, [[9, 3]]],
    [second.id, [[3, 1]]],
  ])
  assert.deepEqual(spans('HNF1'), [
    [first.id, [[9, 2]]],
    [second.id, [[3, 1]]],
  ])
  for (const query of ['HNF1A', 'HNF 1 a', 'HNF-1A hangi sayfada?'])
    assert.deepEqual(
      spans(query),
      [
        [first.id, [[9, 1]]],
        [second.id, [[3, 1]]],
      ],
      query,
    )
  assert.deepEqual(spans('HNF1B'), [[first.id, [[10, 1]]]])
  assert.deepEqual(spans('HNF4A'), [])
})

test('Aynı konu sayısal sırada, kesit sınırından ve tarama paketinden bağımsız birleştirilir', () => {
  const index = topicIndex({
    notes: [first],
    query: 'Güneş saati hangi sayfalarda anlatılıyor?',
    stem: '',
  })!
  const direct = Array.from({ length: 15 }, (_, i) =>
    page(first, i + 188, 'Güneş saati mermer kadran ile gösterilir.'),
  )
  index.add([
    ...direct.slice(12).reverse(),
    page(first, 203, 'Bu mermer kadran üzerine yönler işlenir.'),
  ])
  index.add(direct.slice(0, 12))
  const [r] = index.results()
  assert.equal(r.ranges.length, 1)
  assert.equal(r.ranges[0].start, 188)
  assert.equal(r.ranges[0].evidence.length, 16)
  assert.equal(r.ranges[0].evidence.at(-1), 'continuation')
  assert.equal(r.revision, 3)
})

test('Konu adı tekrarlanmayan alt başlıklar sonraki ana başlığa kadar izlenir', () => {
  const [doc] = find('Pusula', [
    page(first, 9, 'Manyetik iğne ile yön belirleme', 'Pusula'),
    page(first, 10, 'Pirinç çerçeve ve kadran', 'Örnekler'),
    page(first, 11, 'Yön tayininin adımları', 'Özet'),
    page(first, 12, 'Pirinç çerçeve ve kadran', 'Saat kulesi'),
    page(first, 13, 'Pusula', 'Gözlem araçları'),
  ])
  assert.deepEqual(doc.ranges, [
    { start: 9, evidence: ['term', 'continuation', 'continuation'] },
    { start: 13, evidence: ['term'] },
  ])
})

test('Farklı notta konu adı olmadan ayırt edici sözcüklerle bağlam bulunur, tek ortak sözcük yetmez', () => {
  const notes = [first, second, note('defter')]
  const scans = [
    page(first, 2, 'Mermer kadran gölge çizgileri ile işaretlenir.', 'Güneş saati'),
    page(second, 7, 'Gölge çizgileri kadran boyunca uzanır.'),
    page(notes[2], 1, 'Mermer sütunlar meydanı çevreler.'),
  ]
  const groups = find('Güneş saati', scans, notes)
  assert.equal(groups.length, 2)
  assert.equal(groups[1].documentId, second.id)
  assert.deepEqual(groups[1].ranges, [{ start: 7, evidence: ['related'] }])
  assert.deepEqual(find('Güneş saati', scans, [second]), [])
})

test('Soru, zayıf OCR, farklı sürüm ve eksik sayfa aralığa katılmaz', () => {
  const exam = { ...note('soru'), exam: true }
  const scans = [
    page(first, 1, 'Sarkaç'),
    page(first, 2, 'Hangisi?\nA) Sarkaç\nB) Kalem\nC) Kule'),
    page(first, 3, 'Sarkaç'),
    page(first, 5, 'Sarkaç'),
    page(first, 6, 'Sarkaç'),
    page(exam, 1, 'Sarkaç'),
    page({ ...second, hash: 'eski' }, 2, 'Sarkaç'),
    page(second, 3, 'Sarkaç'),
  ]
  scans[4].blocks[0].confidence = 28
  const result = find('Sarkaç', scans, [first, { ...second, failures: { 3: 'Okunamadı' } }, exam])
  assert.equal(result.length, 1)
  assert.deepEqual(
    result[0].ranges.map((r) => r.start),
    [1, 3, 5],
  )
  assert.ok(result[0].ranges.every((r) => r.evidence.length === 1))
})

test('Dosya adı ve tekrarlanan altbilgi konu anlatımı sayılmaz', () => {
  const scans = Array.from({ length: 5 }, (_, i) => {
    const s = page(first, i + 1, 'Gölge çizgileri\nTakvim ' + (i + 1))
    s.blocks[1].rects[0].y = 0.965
    return s
  })
  assert.deepEqual(find('takvim', scans), [])
})

test('Yakın anlamlı Türkçe ifadeler bulunur, uzak ve eksik terimler birleştirilmez', () => {
  const scans = [
    page(first, 1, 'Özefagus başlığı burada.'),
    page(second, 4, 'Güneş doğarken sahilde yürüyüp bir süre sonra saati kontrol ettim.'),
  ]
  assert.equal(find('yemek borusu', scans)[0].ranges[0].start, 1)
  assert.deepEqual(find('Güneş saati', scans), [])
  assert.deepEqual(find('İskele çanı', scans), [])
  assert.deepEqual(find('Sağ üst köşedeki görsel', scans), [])
})
