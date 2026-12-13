import assert from 'node:assert/strict'
import { test } from 'node:test'
import { rank } from '../lib/rank'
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
