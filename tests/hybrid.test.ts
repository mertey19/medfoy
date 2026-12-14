import { test } from 'node:test'
import assert from 'node:assert/strict'
import { gzipSync } from 'node:zlib'
import {
  framePacket,
  unpackFrames,
  frameSize,
  maxFrames,
  maxFrameBytes,
  pageLimit,
} from '../supabase/functions/_shared/frames'
import { renderedImages } from '../lib/scan-pages'
import { readLayout } from '../lib/remote-scan'

const layout = {
  width: 600,
  height: 800,
  rotation: 0 as const,
  spans: [{ text: 'sayfa', r: { x: 0, y: 0, width: 1, height: 1 } }],
  images: [],
}
function packet(pages: unknown[], hash = 'original') {
  return new Response(new Uint8Array(gzipSync(JSON.stringify({ hash, pages }))))
}
test('Yarım, fazla, yanlış sürüm veya bozuk konum içeren uzak dizinler reddedilir', async () => {
  await assert.rejects(readLayout(packet([layout]), 'original', 2))
  await assert.rejects(readLayout(packet([layout, layout]), 'original', 1))
  await assert.rejects(readLayout(packet([layout], 'other'), 'original', 1))
  await assert.rejects(
    readLayout(
      packet([{ ...layout, images: [{ x: 0.6, y: 0, width: 0.5, height: 1 }] }]),
      'original',
      1,
    ),
  )
  await assert.rejects(readLayout(new Response('invalid'), 'original', 1))
})
test('Sayfa sırası ve görsel taraması gereken sayfalar korunur', async () => {
  const pages = [layout, null, layout]
  assert.deepEqual(await readLayout(packet(pages), 'original', 3), pages)
})

test('Görsel paketi yalnızca taranacak sayfaları taşır ve sıralarını korur', async () => {
  const image = new Uint8Array([1, 2, 3])
  const frame = new Blob([image])
  const packet = framePacket([null, frame, null, frame])
  const bytes = new Uint8Array(await packet.arrayBuffer())
  assert.deepEqual(unpackFrames(bytes), [null, image, null, image])
  assert.throws(() => unpackFrames(bytes.slice(0, -1)))
  assert.throws(() => unpackFrames(new Uint8Array([...bytes, 0])))
  bytes[0] = 0
  assert.throws(() => unpackFrames(bytes))
  assert.throws(() => framePacket([null]))
  assert.throws(() => framePacket(Array(maxFrames + 1).fill(frame)))
  assert.throws(() => framePacket([frame, ...Array(pageLimit).fill(null)]))
  assert.throws(() => framePacket([new Blob([new Uint8Array(maxFrameBytes + 1)])]))
  const oversized = new Uint8Array(8 + 5 * (maxFrames + 1))
  const view = new DataView(oversized.buffer)
  view.setUint32(0, 0x4d463031)
  view.setUint32(4, maxFrames + 1)
  for (let i = 0; i <= maxFrames; i++) view.setUint32(8 + i * 4, 1)
  assert.throws(() => unpackFrames(oversized))
})
test('JPEG boyutu, eksik başlık ve aşırı piksel alanı OCR öncesinde denetlenir', () => {
  const head = new Uint8Array([
    255, 216, 255, 224, 0, 2, 255, 192, 0, 11, 8, 3, 32, 4, 0, 1, 1, 17, 0, 255, 217,
  ])
  assert.deepEqual(frameSize(head), { width: 1024, height: 800 })
  assert.throws(() => frameSize(head.slice(0, -2)))
  head[11] = 12
  assert.throws(() => frameSize(head))
  head[11] = 0
  head[12] = 0
  assert.throws(() => frameSize(head))
})

test('Görsel sonuçlar doğru sürümle birleşir, eksikler yerel okuyucuya bırakılır', async () => {
  const digest = 'f'.repeat(64)
  const local = {
    digest,
    layouts: [
      { ...layout, visual: false },
      { ...layout, visual: true },
      { ...layout, visual: true },
    ],
  }
  const line = { text: 'Kobalt', confidence: 93, r: { x: 0.3, y: 0.4, width: 0.2, height: 0.1 } }
  const results = (recognized: unknown[], hash = digest) =>
    new Response(new Uint8Array(gzipSync(JSON.stringify({ hash, recognized }))))
  const pages = await readLayout(results([[], [...layout.spans, line], null]), 'original', 3, local)
  assert.deepEqual(pages[0]?.spans, layout.spans)
  assert.deepEqual(pages[1]?.spans, [...layout.spans, line])
  assert.equal(pages[2], null)
  assert.equal(local.layouts[1].spans.length, 1)
  await assert.rejects(readLayout(results([[line], [], []]), 'original', 3, local))
  await assert.rejects(readLayout(results([[], [], []], 'e'.repeat(64)), 'original', 3, local))
  await assert.rejects(readLayout(results([[], []]), 'original', 3, local))
  await assert.rejects(readLayout(results([[], []]), 'original', 2, local))
  await assert.rejects(
    readLayout(results([[], [{ ...line, confidence: 101 }], null]), 'original', 3, local),
  )
})

test('Tek geçişte döndürülmüş görsellerin dördüncü köşesi ve sayfa sınırı korunur', () => {
  const rectangle = [0.75, 0.25, 0.25, 0.25, 0.75, 0.75]
  const clipped = [0.75, 0, 0.5, 0.25, 1.25, 0.5]
  assert.deepEqual(renderedImages([...rectangle, ...rectangle, ...clipped]), [
    { x: 0.25, y: 0.25, width: 0.5, height: 0.5 },
    { x: 0.5, y: 0, width: 0.5, height: 0.75 },
  ])
  assert.deepEqual(renderedImages([0, 1, 2]), [])
})
