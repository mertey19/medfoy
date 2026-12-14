import { getDocument, Util, OPS } from 'npm:unpdf@3.1.0/pdfjs'
import { positionText } from './coordinates.ts'
import { frameSize, maxBodyBytes, unpackFrames } from '../_shared/frames.ts'
import { credential as service, signPage } from '../_shared/page-auth.ts'

// Supabase provides this global in addition to Deno's web APIs.
declare const EdgeRuntime: { waitUntil(task: Promise<unknown>): void }

const site = 'https://medfoy.vercel.app'
const clients = new Set([site, 'http://127.0.0.1:3110'])
const base = Deno.env.get('SUPABASE_URL')
const encode = (value: string) => new TextEncoder().encode(value)
const hash = async (bytes: Uint8Array<ArrayBuffer>) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (x) =>
    x.toString(16).padStart(2, '0'),
  ).join('')

async function rpc(
  op: string,
  ticket: string,
  bytes_in = 0,
  packed?: string,
): Promise<{ code: number; data?: string }> {
  if (!service || !base) throw Error('config')
  const r = await fetch(base + '/rest/v1/rpc/medfoy_scan', {
    method: 'POST',
    headers: {
      apikey: service,
      ...(service.startsWith('sb_secret_') ? {} : { Authorization: 'Bearer ' + service }),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ op, ticket, bytes_in, packed }),
    signal: AbortSignal.timeout(8000),
  })
  if (!r.ok) throw Error('quota ledger')
  return r.json()
}

async function encrypt(body: Blob, token: string) {
  const compressed = await new Response(
    body.stream().pipeThrough(new CompressionStream('gzip')),
  ).arrayBuffer()
  if (compressed.byteLength > 1_000_000) throw Error('output')
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await crypto.subtle.importKey(
    'raw',
    await crypto.subtle.digest('SHA-256', encode('result:' + token)),
    'AES-GCM',
    false,
    ['encrypt'],
  )
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, compressed)
  const bytes = new Uint8Array(12 + encrypted.byteLength)
  bytes.set(iv)
  bytes.set(new Uint8Array(encrypted), 12)
  let binary = ''
  for (let i = 0; i < bytes.length; i += 16384)
    binary += String.fromCharCode(...bytes.subarray(i, i + 16384))
  return btoa(binary)
}

async function scan(data: Uint8Array<ArrayBuffer>, token: string, id: string) {
  const checksum = await hash(data)
  const task = getDocument({
    data,
    stopAtErrors: true,
    useWorkerFetch: false,
    isOffscreenCanvasSupported: false,
    isImageDecoderSupported: false,
    verbosity: 0,
    enableXfa: false,
    maxImageSize: 22_000_000,
  })
  try {
    const doc = await task.promise
    if (doc.numPages < 1 || doc.numPages > 2000) throw Error('pages')
    const pages: BlobPart[] = []
    let length = 0
    for (let index = 1; index <= doc.numPages; index++) {
      const p = await doc.getPage(index)
      try {
        const vp = p.getViewport({ scale: 1 })
        const { items, styles } = await p.getTextContent()
        const spans = []
        for (const item of items) {
          if (!('str' in item) || !item.str.trim()) continue
          const m = Util.transform(vp.transform, item.transform)
          const r = positionText(
            m,
            item.width,
            item.height,
            p.userUnit,
            styles[item.fontName],
            vp.width,
            vp.height,
          )
          if (r.width > 0 && r.height > 0) spans.push({ r, text: item.str })
        }
        // OCR and embedded figures use the existing full-fidelity on-device scanner.
        const visual =
          !spans.length ||
          (await p.getOperatorList()).fnArray.some(
            (f) =>
              f === OPS.paintImageXObject ||
              f === OPS.paintImageXObjectRepeat ||
              f === OPS.paintInlineImageXObject,
          )
        const page = new Blob([
          index === 1 ? '' : ',',
          JSON.stringify(
            visual
              ? null
              : {
                  width: vp.width,
                  height: vp.height,
                  rotation: vp.rotation,
                  spans,
                  images: [],
                },
          ),
        ])
        length += page.size
        if (length > 23_999_850) throw Error('output')
        pages.push(page)
      } finally {
        p.cleanup()
      }
    }
    const payload = new Blob(['{"hash":"', checksum, '","pages":[', ...pages, ']}'])
    const status = await rpc('finish', id, 0, await encrypt(payload, token))
    if (status.code !== 204) throw Error('closed')
  } finally {
    await task.destroy()
  }
}

async function scanFrames(data: Uint8Array<ArrayBuffer>, token: string, id: string) {
  const frames = unpackFrames(data)
  const hashValue = await hash(data)
  const results: (unknown[] | null)[] = Array(frames.length).fill(null)
  // Each bounded page gets a separate CPU budget. Keep the fan-out under
  // Supabase's nested-call limit, including when every page needs OCR.
  const pending = frames.entries()
  async function consume() {
    for (const [i, frame] of pending) {
      if (!frame) {
        results[i] = []
        continue
      }
      try {
        frameSize(frame)
        const response = await fetch(base + '/functions/v1/scan-page', {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(18000),
          headers: { 'Content-Type': 'image/jpeg', 'x-page-signature': await signPage(frame) },
          body: frame,
        })
        if (!response.ok) {
          await response.body?.cancel()
          console.warn('Page recognition unavailable', response.status)
          continue
        }
        const spans = await response.json()
        if (Array.isArray(spans)) results[i] = spans
      } catch {
        // A null entry requires local OCR. Never make a missing page searchable as blank.
        console.warn('Page recognition interrupted')
      }
    }
  }
  await Promise.all([consume(), consume(), consume()])
  const payload = new Blob([JSON.stringify({ hash: hashValue, recognized: results })])
  await rpc('finish', id, 0, await encrypt(payload, token))
}

Deno.serve(async (req) => {
  const from = req.headers.get('origin')
  if (!from || !clients.has(from)) return new Response(null, { status: 403 })
  const headers = {
    'Access-Control-Allow-Origin': from,
    'Access-Control-Allow-Headers': 'content-type, x-scan, x-size',
    'Access-Control-Allow-Methods': 'POST',
    'Access-Control-Max-Age': '3600',
    'Cache-Control': 'no-store',
    Vary: 'Origin',
    'Content-Type': 'application/json',
  }
  const reply = (status: number, data?: unknown) =>
    new Response(data === undefined ? null : JSON.stringify(data), { status, headers })
  if (req.method === 'OPTIONS') return reply(204)
  if (req.method !== 'POST') return reply(405)
  const op = new URL(req.url).pathname.split('/').pop()
  if (!op || !['reserve', 'start', 'frames', 'status', 'cancel'].includes(op)) return reply(404)
  const opening = op === 'start' || op === 'frames'
  // Each job is authorized by its own random 244-bit capability. Neither it nor the
  // encryption key is stored in Postgres. No identifiers or file names in URLs/logs.
  const token =
    op === 'reserve' ? crypto.randomUUID() + crypto.randomUUID() : req.headers.get('x-scan')
  if (!token || !/^[a-f0-9-]{72}$/.test(token)) return reply(403)
  const id = await hash(encode(token))
  const size = Number(req.headers.get('x-size') ?? 0)
  if (
    (op === 'reserve' || opening) &&
    (!Number.isSafeInteger(size) || size < 1 || size > maxBodyBytes)
  )
    return reply(413)
  try {
    const { code, data } = await rpc(opening ? 'start' : op, id, size)
    if (op === 'reserve' && code === 201) return reply(201, { token })
    if (op === 'status' && code === 200) return reply(200, { data })
    if (opening && code === 202) {
      if (!req.body || Number(req.headers.get('content-length') ?? size) !== size)
        throw Error('size')
      const buffer = new Uint8Array(size)
      let offset = 0
      for await (const chunk of req.body) {
        if (offset + chunk.byteLength > size) throw Error('excess')
        buffer.set(chunk, offset)
        offset += chunk.byteLength
      }
      if (offset !== size) throw Error('size')
      if (op === 'frames') unpackFrames(buffer)
      else if (!new TextDecoder().decode(buffer.subarray(0, 1024)).includes('%PDF-'))
        throw Error('pdf')
      const processDocument = op === 'frames' ? scanFrames : scan
      EdgeRuntime.waitUntil(
        processDocument(buffer, token, id)
          .catch(() => rpc('cancel', id))
          .catch(() => {}),
      )
    }
    return reply(code)
  } catch {
    if (opening) await rpc('cancel', id).catch(() => {})
    return reply(503)
  }
})
