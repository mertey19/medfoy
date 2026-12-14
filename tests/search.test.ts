import assert from 'node:assert/strict'
import { test } from 'node:test'
import { rank } from '../lib/rank'
import { normalize, negative } from '../lib/terms'
import { searchTerms, similarity } from '../lib/search-terms'
import { type Block, type Note, type Scan } from '../lib/types'

const note = { id: 'atlas', hash: 'v1', name: 'Atlas' } as Note

function picture(pageNumber: number, x: number, y: number): Scan {
  const block: Block = {
    documentId: note.id,
    versionHash: note.hash,
    pageNumber,
    evidenceId: 'picture-' + pageNumber,
    regionType: 'picture',
    parentRegionId: null,
    rects: [{ x, y, width: 0.12, height: 0.1 }],
    original: '',
    text: '',
    normalized: '',
    confidence: null,
    width: 800,
    height: 500,
    rotation: 0,
    indexVersion: 1,
    related: [],
    tags: [],
    context: '',
  }
  return { key: block.evidenceId, documentId: note.id, pageNumber, blocks: [block] }
}

test('Benzer görselleri ararken köşeyi tarif eden ekleri tanır', () => {
  const pages = [picture(1, 0.1, 0.1), picture(2, 0.8, 0.8), picture(3, 0.8, 0.1)]
  for (const query of ['sağ üstteki görsel', 'sağdaki üst görsel', 'sağ üst köşedeki resim']) {
    const hits = rank(pages, { query, stem: '', notes: [note] })
    assert.equal(hits[0]?.block.pageNumber, 3, query)
  }
})

test('“Sağ üstteki iki görsel” için aynı sıradaki iki resmi birlikte gösterir', () => {
  const pages = [picture(1, 0.65, 0.1), picture(2, 0.6, 0.1), picture(3, 0.6, 0.7)]
  for (const page of pages.slice(1)) {
    const second = picture(page.pageNumber, 0.8, page.blocks[0].rects[0].y).blocks[0]
    page.blocks.push({ ...second, evidenceId: second.evidenceId + '-right' })
  }
  const [match] = rank(pages, { query: 'sağ üstteki iki görsel', stem: '', notes: [note] })
  assert.equal(match.block.pageNumber, 2)
  assert.deepEqual(
    match.block.rects.map((rect) => rect.x),
    [0.6, 0.8],
  )
})

function pageWithText(pageNumber: number, ...lines: string[]) {
  const page = picture(pageNumber, 0.08, 0.3)
  page.blocks = lines.map((text, i) => ({
    ...page.blocks[0],
    regionType: 'paragraph',
    evidenceId: pageNumber + '.' + i,
    text,
    original: text,
    normalized: normalize(text),
    rects: [{ x: 0.08, y: 0.3 + i * 0.04, width: 0.56, height: 0.032 }],
  }))
  return page
}
function find(query: string, ...pages: Scan[]) {
  return rank(pages, { query, notes: [note], stem: '' })
}
test('GİS hem açık hem kısaltılmış aramada aynı kavramı bulur', () => {
  const forms = [
    'GİS',
    'gis',
    'G.İ.S.',
    'gastrointestinal',
    'gastro-intestinal sistem',
    'gastro intestinal sistemi',
  ]
  for (const form of forms) {
    assert.deepEqual(searchTerms(form), ['gis'])
    assert.equal(find('alt ' + form, pageWithText(1, 'Alt GİS')).length, 1)
    assert.equal(find('alt ' + form, pageWithText(1, 'Alt gastrointestinal sistem')).length, 1)
  }
  assert.equal(find('GİS', pageWithText(2, 'Dergisi')).length, 0)
  assert.equal(find('gastrointestnal', pageWithText(2, 'GİS'))[0].match?.kind, 'close')
})
test('Uzun ve eksik şıkta ayırt edici sözcüğü gösterir, başka bölümden cümle kurmaz', () => {
  const topic = pageWithText(2, 'Psödomembranöz başlığı', 'Başka bölüm', 'Endoskopide örnek etiket')
  const plain = pageWithText(1, 'Endoskopide örnek etiket')
  const other = pageWithText(3, 'Kolonik alan', 'Psödomembranlar')
  for (const query of [
    'Alt gastrointestinal endoskopide kolonik yüzeyde psödomembranların izlenmesi',
    'alt GIS endoskopide psödomembran',
    'g.i.s. kolonik yüzey psodomembranlarn izlenmesi',
  ]) {
    const hits = find(query, plain, topic, other)
    assert.ok(hits.length, query)
    assert.ok(hits.every((hit) => hit.candidate && hit.match?.kind === 'partial'))
    assert.match(hits[0].block.text, /^Psödomembran/, query)
    assert.equal(hits[0].block.rects.length, 1)
    assert.match(hits[0].match!.words.join(' '), /Psödomembran/)
    assert.equal(
      hits.some((h) => h.block.pageNumber === 1),
      false,
    )
  }
  assert.equal(find('dolaşım araştırması psödomembranların izlenmesi', topic).length, 0)
})
test('Yazım hatası ve çekim eki, sayılar veya olumsuzlukla karışmaz', () => {
  assert.ok(similarity('psodomemran', 'psodomembranoz') > 0)
  assert.ok(similarity('kardiyolojii', 'kardiyolji') > 0)
  assert.equal(similarity('abc12345', 'abc12346'), 0)
  assert.equal(similarity('izlenmesi', 'izlenmemesi'), 0)
  assert.equal(negative.test(normalize('izlenmesi ve görülmesi')), false)
  assert.equal(negative.test(normalize('izlenmemesi')), true)
  assert.equal(negative.test(normalize('görülmez')), true)
  const rows = pageWithText(1, 'Kardiyoloji işareti 120 mg')
  assert.deepEqual(find('Kardiyolji işareti 12 mg', rows), [])
  assert.deepEqual(find('Kardiyolji işareti 120 ml', rows), [])
  assert.equal(find('Kardiyolji işareti', rows)[0].match?.kind, 'close')
  assert.equal(find('Kardiyoloji işareti', rows)[0].candidate, false)
})
test('Satıra sığmayan ifadelerin kesitini genişletir, sütunları birleştirmez', () => {
  const page = pageWithText(6, 'Turkuaz kalemin üstündeki', 'mavi kuzgun etiketi')
  const q = 'Turkuaz kalemin üstündeki mavi kuzgun etiketi'
  const [entry] = find(q, page)
  assert.equal(entry.match?.kind, 'lines')
  assert.equal(entry.block.rects.length, 2)
  assert.equal(entry.block.text, page.blocks[0].text)
  assert.equal(page.blocks[0].rects.length, 1)
  page.blocks[1].rects[0].x = 0.6
  assert.ok(find(q, page).every((hit) => hit.block.rects.length === 1))
})
test('Farklı sayfalar, kapsam dışı sürümler ve alakasız tek sözcük destek oluşturmaz', () => {
  const a = pageWithText(1, 'Psödomembranlar')
  const b = pageWithText(2, 'Endoskopide')
  const c = pageWithText(3, 'Endoskopide', 'Psödomembranlar')
  c.blocks[0].versionHash = 'v0'
  assert.deepEqual(find('Alt GİS endoskopide çeşitli psödomembranların izlenmesi', a, b, c), [])
})
