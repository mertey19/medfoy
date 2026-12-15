import assert from 'node:assert/strict'
import { test } from 'node:test'
import { rank } from '../lib/rank'
import { normalize, negative } from '../lib/terms'
import { searchTerms, similarity } from '../lib/search-terms'
import { semanticPassages } from '../lib/search-passages'
import { negativeMeaning, questionPage, restoreSemantic } from '../lib/semantic-search'
import { appendPrint } from '../lib/refresh-print'
import { mergeRecognizedText } from '../lib/ocr'
import { printColumns } from '../lib/scan-print'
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

test('Anlam sıralaması zayıf benzerliği eler, net metin eşleşmesini korur', () => {
  const query = 'Kara taşıtının durduğu alan'
  const candidate = pageWithText(1, 'Motorlu araçların beklediği yer burasıdır.')
  const direct = pageWithText(2, query)
  const options = { query, notes: [note], stem: '' }
  assert.deepEqual(rank([candidate], { ...options, similarities: { '1.0': 0.54 } }), [])
  const scores = { '1.0': 0.93 }
  const hits = rank([candidate, direct], { ...options, similarities: scores })
  assert.equal(hits[0].block.pageNumber, 2)
  assert.equal(hits[1].match?.kind, 'semantic')
  assert.equal(hits[1].candidate, true)
  assert.deepEqual(hits[1].match?.words, [])
  assert.equal(hits[1].block.text, candidate.blocks[0].text)
  assert.deepEqual(
    rank([candidate], { ...options, similarities: scores, notes: [{ ...note, exam: true }] }),
    [],
  )
  candidate.blocks[0].versionHash = 'old'
  assert.deepEqual(rank([candidate], { ...options, similarities: scores }), [])
})

test('Benzerlik sayıyı, birimi veya olumsuzluğu geçersiz kılamaz', () => {
  const page = pageWithText(1, 'Tüpün içinde mavi sıvı görülmez.')
  const options = { notes: [note], stem: '', similarities: { '1.0': 0.98 } }
  assert.deepEqual(rank([page], { ...options, query: 'Tüpün içinde mavi sıvı görülür.' }), [])
  const tube = pageWithText(1, 'Turuncu kap içinde 25 ml sıvı')
  for (const query of ['Turuncu kap 25 mg', 'Turuncu kap 2 ml']) {
    assert.deepEqual(rank([tube], { ...options, query }), [])
  }
})

test('Olumsuzluğu sorulan ifadede denetler, diğer cümleye taşımaz', () => {
  assert.equal(negativeMeaning(normalize('görülme olasılığı')), false)
  assert.equal(negativeMeaning(normalize('görülmemesi')), true)
  assert.equal(negativeMeaning(normalize('Yolda mı yoksa parkta mı?')), false)
  const page = pageWithText(1, 'Bilet yoktur. Bahçeye giriş ücretsizdir.')
  const [hit] = rank([page], {
    query: 'bahçeye giriş ücretszdir',
    stem: '',
    notes: [note],
    similarities: {},
  })
  assert.equal(hit.match?.kind, 'close')
})

test('Anlam dizini, ekran ve geçmiş aynı satırları vurgular', () => {
  const page = pageWithText(
    2,
    'Yüksek bir dağın yamacından',
    'aşağıya inen bir dere var.',
    'A) Ormanda kaybolur.',
    'B) Göle dökülür.',
  )
  const groups = semanticPassages(page.blocks)
  assert.equal(groups.get('2.0')?.length, 2)
  assert.equal(groups.get('2.2')?.length, 1)
  assert.equal(restoreSemantic(page.blocks, '2.0')?.block.rects.length, 2)
  assert.equal(questionPage(page.blocks), false)
  page.blocks[1].rects[0].x = 0.68
  assert.equal(semanticPassages(page.blocks).get('2.0')?.length, 1)
  const questions = pageWithText(3, '1. Merkez hangi renktir?', 'A) Yeşil', 'B) Mavi')
  assert.equal(questionPage(questions.blocks), true)
  assert.equal(find('Merkez hangi renktir', questions)[0].question, true)
})

test('Terimler arama sırasında genişler, metin ve alıntı korunur', () => {
  const page = pageWithText(2, 'İnce bir membran gibi görünen tabaka')
  const options = {
    query: 'Zar benzeri katman neredeydi?',
    stem: '',
    notes: [note],
    similarities: { '2.0': 0.62 },
  }
  const [hit] = rank([page], options)
  assert.equal(hit.match?.kind, 'semantic')
  assert.equal(hit.candidate, true)
  assert.equal(hit.block.text, page.blocks[0].original)
  assert.deepEqual(hit.match?.words, ['membran', 'tabaka'])
})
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
  assert.ok(similarity('midedeki', 'midede') > 0)
  assert.ok(similarity('gorntu', 'gorsel') > 0)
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

test('Aynı hizada sık satırlarda yalnızca çakışan kopya elenir', () => {
  const text = 'Yazılı belge'
  const line = (y: number, x = 0.2) => ({ text, r: { x, y, width: 0.11, height: 0.012 } })
  const spans = [line(0.1)]
  mergeRecognizedText(spans, [line(0.101), line(0.115), line(0.131), line(0.1, 0.7)])
  assert.equal(spans.length, 4)
})

test('Küçük yazı taraması yalnızca satırlar içeren alanları seçer', () => {
  const data = new Uint8ClampedArray(400 * 160 * 4).fill(255)
  for (let y = 0; y < 160; y++)
    for (let x = 0; x < 400; x++) {
      const k = (y * 400 + x) * 4
      if (x < 200 ? y % 12 < 5 && x % 8 < 3 : (x + y) % 3 === 1) data.fill(20, k, k + 3)
    }
  const left = { x: 0, y: 0, width: 0.5, height: 1 }
  const image = { data, width: 400, height: 160 } as ImageData
  assert.deepEqual(printColumns(image, [left, { ...left, x: 0.5 }]), [left])
  assert.deepEqual(printColumns(image, Array(100).fill(left)).length <= 12, true)
})

test('Önceki kaynakları değiştirmeden eksik satırları ekler ve tek görseldeki üç satırı bulur', () => {
  const page = picture(3, 0.3, 0.2)
  const image = page.blocks[0]
  image.rects = [{ x: 0.3, y: 0.2, width: 0.29, height: 0.6 }]
  const r = { x: 0.31, y: 0.21, width: 0.2, height: 0.014 }
  const old = {
    ...image,
    regionType: 'label' as const,
    evidenceId: 'saved',
    text: 'Kullanıcı düzeltmesi',
    corrected: true,
    rects: [r],
  }
  page.blocks.push(old)
  const lines = [
    'Eski metin',
    'III. Yüksek çözünürlükte',
    'küçük yazılı çizelge',
    'satırlarını okuyun.',
  ].map((text, i) => ({
    text,
    r: { ...r, y: r.y + i * 0.018 },
    confidence: 90,
  }))
  assert.equal(appendPrint(page, lines), 3)
  assert.equal(appendPrint(page, lines), 0)
  assert.equal(page.blocks[1].text, 'Kullanıcı düzeltmesi')
  assert.equal(page.blocks[1].evidenceId, 'saved')
  assert.equal(page.blocks.length, 5)
  const partial = find('yüksek çözünürlükte satırlarını okuyun', page)[0]
  assert.equal(partial.block.rects.length, 3)
  assert.equal(partial.match?.kind, 'lines')
  page.blocks[3].text = 'IV. Başka madde'
  assert.equal(find('yüksek çözünürlükte satırlarını okuyun', page)[0].block.rects.length, 1)
})

test('Bir cümledeki görsel sözcüğü, ilgisiz şekli eşleşmenin önüne taşımaz', () => {
  const text = pageWithText(2, 'Bu görüntü zamanla kaybolur')
  assert.equal(find('bu görüntü kaybolur', picture(1, 0.1, 0.2), text)[0].block.pageNumber, 2)
})

test('Konum belirtilince açıklama yerine o konumdaki görseli seçer', () => {
  const page = picture(1, 0.08, 0.7)
  const image = page.blocks[0]
  image.context = 'Şekil A · Mercan'
  page.blocks.push({
    ...image,
    evidenceId: 'caption',
    context: '',
    regionType: 'caption',
    text: image.context,
    normalized: normalize(image.context),
  })
  assert.equal(find('sol alt görsel Mercan', page)[0].block.regionType, 'picture')
})
