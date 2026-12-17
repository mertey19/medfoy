import { test } from 'node:test'
import assert from 'node:assert/strict'
import { gzipSync } from 'node:zlib'
import {
  framePacket,
  groupFrames,
  packetLimit,
  unpackFrames,
  frameSize,
  maxFrames,
  maxFrameBytes,
  pageLimit,
} from '../supabase/functions/_shared/frames'
import { renderedImages } from '../lib/scan-pages'
import { readLayout, readResult } from '../lib/remote-scan'
import { isScanOrigin, siteOrigin } from '../supabase/functions/_shared/origins'

test('Tarama yalnızca ana adres, önceki kurulum ve yerel test adresinde çalışır', () => {
  const official = new URL('https://www.medföy.com.tr').origin
  assert.equal(siteOrigin, official)
  for (const origin of [official, 'https://medfoy.vercel.app', 'http://127.0.0.1:3110'])
    assert.equal(isScanOrigin(origin), true, origin)
  for (const origin of [
    'null',
    'https://www.medfoy.com.tr',
    official + '.example.org',
    official + ':3110',
    official.replace('https:', 'http:'),
    'https://another.vercel.app',
  ])
    assert.equal(isScanOrigin(origin), false, origin)
})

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
  assert.throws(() => framePacket(Array(packetLimit + 1).fill(frame)))
  assert.throws(() => framePacket([frame, ...Array(pageLimit).fill(null)]))
  assert.throws(() => framePacket([new Blob([new Uint8Array(maxFrameBytes + 1)])]))
  const oversized = new Uint8Array(8 + 5 * (packetLimit + 1))
  const view = new DataView(oversized.buffer)
  view.setUint32(0, 0x4d463031)
  view.setUint32(4, packetLimit + 1)
  for (let i = 0; i <= packetLimit; i++) view.setUint32(8 + i * 4, 1)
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
  const columns = [{ x: 0.1, y: 0.22, width: 0.21, height: 0.4 }]
  const local = {
    digest,
    layouts: [
      { ...layout, visual: false },
      { ...layout, visual: true, columns },
      { ...layout, visual: true },
    ],
  }
  const line = { text: 'Kobalt', confidence: 93, r: { x: 0.3, y: 0.4, width: 0.2, height: 0.1 } }
  const results = (recognized: unknown[], hash = digest) =>
    new Response(new Uint8Array(gzipSync(JSON.stringify({ hash, recognized }))))
  const pages = await readLayout(results([[], [...layout.spans, line], null]), 'original', 3, local)
  assert.deepEqual(pages[0]?.spans, layout.spans)
  assert.deepEqual(pages[1]?.spans, [...layout.spans, line])
  assert.deepEqual(pages[1]?.columns, columns)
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

test('100 görsel tek belge olarak beş pakete ayrılır, metin sayfalarının konumu değişmez', async () => {
  const images = Array.from({ length: maxFrames }, (_, i) => new Blob([new Uint8Array([i + 1])]))
  const frames = [null, ...images.slice(0, 20), null, ...images.slice(20), null]
  const packets = groupFrames(frames)
  assert.deepEqual(
    packets.map((p) => p.length),
    [22, 20, 20, 20, 21],
  )
  const restored = []
  for (const { body } of packets) {
    const group = unpackFrames(new Uint8Array(await body.arrayBuffer()))
    assert.equal(group.filter(Boolean).length, 20)
    restored.push(...group.map((b) => b?.[0] ?? null))
  }
  assert.deepEqual(restored, [
    null,
    ...Array.from({ length: 20 }, (_, i) => i + 1),
    null,
    ...Array.from({ length: 80 }, (_, i) => i + 21),
    null,
  ])
  assert.deepEqual(
    groupFrames(images.slice(0, 24)).map((p) => p.length),
    [24],
  )
  assert.deepEqual(
    groupFrames(images.slice(0, 25)).map((p) => p.length),
    [20, 5],
  )
  assert.throws(() => groupFrames([...images, images[0]]))
  const large = new Blob([new Uint8Array(330_000)])
  assert.throws(() => groupFrames(Array(100).fill(large)))
})
test('Şifreli gruplar yalnızca doğru özette ve doğru sayfa sayısında birleşir', async () => {
  const token = crypto.randomUUID() + crypto.randomUUID()
  const key = await crypto.subtle.importKey(
    'raw',
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode('result:' + token)),
    'AES-GCM',
    false,
    ['encrypt'],
  )
  const parts = [
    { length: 1, digest: 'a'.repeat(64) },
    { length: 2, digest: 'b'.repeat(64) },
  ]
  async function encrypt(index: number, recognized: unknown[]) {
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const msg = gzipSync(JSON.stringify({ hash: parts[index].digest, recognized }))
    const buf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new Uint8Array(msg))
    return Buffer.concat([iv, new Uint8Array(buf)]).toString('base64')
  }
  const lines = ['ilk', 'son'].map((text) => ({
    text,
    confidence: 88,
    r: { x: 0.3, y: 0.4, width: 0.2, height: 0.1 },
  }))
  const first = await encrypt(0, [[lines[0]]])
  const last = await encrypt(1, [null, [lines[1]]])
  const local = {
    parts,
    digest: parts[0].digest,
    layouts: Array.from({ length: 3 }, () => ({ ...layout, visual: true })),
  }
  const read = (data: unknown) => readResult(JSON.stringify(data), token, 'source', 3, local)
  const pages = await read({ 2: last, 1: first })
  assert.deepEqual(
    pages.map((p) => p?.spans.at(-1)?.text),
    ['ilk', undefined, 'son'],
  )
  await assert.rejects(read({ 1: first }))
  await assert.rejects(read({ 1: last, 2: first }))
  await assert.rejects(read({ 1: first, 2: last.slice(3) }))
  await assert.rejects(read({ 1: first, 3: last }))
})
