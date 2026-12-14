import { test } from 'node:test'
import assert from 'node:assert/strict'
import { gzipSync } from 'node:zlib'
import { readLayout } from '../lib/remote-scan'

const layout = {
  width: 600,
  height: 800,
  rotation: 0,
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
