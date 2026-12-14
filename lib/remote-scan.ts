import { z } from 'zod'
import { maxBatches, packetLimit } from '../supabase/functions/_shared/frames'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { db, digest } from './storage'
import type { Note } from './types'
import { preparePages, LocalScanRequired } from './scan-pages'
import { mergeRecognizedText } from './ocr'
import {
  maxPackedBytes,
  maxBodyBytes,
  maxPages,
  maxPdfBytes,
  maxResultBytes,
  resultLifetime,
} from './scan-limits'
import { supportsScan } from './features'
import {
  CapacityError,
  jobId,
  send,
  tokenPattern,
  upload,
  uploadLock,
  type Upload,
} from './scan-upload'

const unit = z.number().min(0).max(1)
const rect = z
  .object({ x: unit, y: unit, width: unit, height: unit })
  .refine((r) => r.x + r.width <= 1.000001 && r.y + r.height <= 1.000001)
const span = z.object({
  text: z.string().min(1).max(64000),
  r: rect,
  confidence: z.int().min(0).max(100).optional(),
})
const layout = z.object({
  width: z.number().positive(),
  height: z.number().positive(),
  rotation: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]),
  spans: z.array(span).max(50000),
  images: z.array(rect).max(4096),
  columns: z.array(rect).max(12).optional(),
})
const tokenFormat = z.string().regex(tokenPattern)
const checksum = z.string().regex(/^[a-f0-9]{64}$/)
const prepared = z.object({
  digest: checksum,
  parts: z
    .array(z.object({ digest: checksum, length: z.int().positive().max(maxPages) }))
    .min(2)
    .max(maxBatches)
    .optional(),
  layouts: z.array(layout.extend({ visual: z.boolean() })).max(maxPages),
})
const ticket = z.object({
  token: tokenFormat,
  hash: z.string(),
  at: z.number(),
  prepared: prepared.optional(),
})
const controllers = new Map<string, AbortController>()
const uploadWorkers = new Map<string, ServiceWorker>()
type Stage = NonNullable<Note['transfer']>
async function progress(n: Note, transfer: Stage, count?: number) {
  const ok = await db.notes
    .where('id')
    .equals(n.id)
    .and((row) => row.hash === n.hash && row.state === 'indexing')
    .modify({ transfer, prepared: count })
  if (!ok) throw Error('cancelled')
}
async function current(id: string) {
  return ticket.safeParse((await db.jobs.get(jobId(id)))?.value).data
}
export async function releaseRemote(id: string) {
  controllers.get(id)?.abort()
  try {
    const assigned = uploadWorkers.get(id) ?? navigator.serviceWorker?.controller
    assigned?.postMessage({ type: 'medfoy:cancel', id })
  } catch {
    // A replaced worker still checks the saved state before each packet.
  }
  const token = await db.transaction('rw', db.jobs, async () => {
    const job = await db.jobs.get(jobId(id))
    if (!job) return
    await db.jobs.delete(job.id)
    return z.object({ token: tokenFormat }).safeParse(job.value).data?.token
  })
  if (token) void send('cancel', token).catch(() => {})
}

async function localAfterFailure(n: Note, err: unknown) {
  await releaseRemote(n.id)
  await progress(
    n,
    err instanceof CapacityError
      ? 'quota'
      : err instanceof LocalScanRequired
        ? 'local'
        : 'unavailable',
  ).catch(() => {})
}

// A first visit can spend longer downloading offline assets than preparing
// the PDF. An installing worker can already receive a message. Only a real
// claim in IndexedDB changes the UI to "Arka planda yükleniyor".
async function uploadWorker(workers: ServiceWorkerContainer) {
  if (workers.controller) return workers.controller
  const registration = await workers.getRegistration().catch(() => undefined)
  const available = registration?.active ?? registration?.waiting ?? registration?.installing
  if (available) return available
  if (process.env.NODE_ENV === 'production') {
    const ready = await Promise.race([
      workers.ready.catch(() => undefined),
      new Promise<undefined>((resolve) => setTimeout(resolve, 1500)),
    ])
    return ready?.active ?? workers.controller
  }
}

async function handOff(request: Upload, signal: AbortSignal) {
  if (!navigator.locks || !navigator.serviceWorker) return upload(request, signal)
  const worker = await uploadWorker(navigator.serviceWorker)
  if (worker && !signal.aborted) {
    uploadWorkers.set(request.id, worker)
    const { port1, port2 } = new MessageChannel()
    await new Promise<void>((resolve) => {
      const finish = () => {
        clearTimeout(timer)
        port1.close()
        resolve()
      }
      const timer = setTimeout(finish, 1500)
      port1.onmessage = finish
      try {
        worker.postMessage(request, [port2])
      } catch {
        finish()
      }
    })
  }
  // Acknowledgement means the worker already holds this lock. Wait for
  // the final 202 before polling. A timeout never authorizes a second POST.
  await navigator.locks.request(uploadLock(request.id), { signal }, () => upload(request, signal))
}

// Only called from an explicit file picker, never from restore/reload or a saved preference.
export async function submit(n: Note, file: Blob, pdf?: PDFDocumentProxy) {
  if (n.kind !== 'pdf' || file.size > maxPdfBytes) return progress(n, 'large')
  const controller = new AbortController()
  controllers.set(n.id, controller)
  const { signal } = controller
  try {
    if (!('DecompressionStream' in window) || !supportsScan() || !navigator.onLine)
      throw Error('unsupported')
    let bodies = [file.slice(0, file.size, 'application/pdf')]
    let local: z.infer<typeof prepared> | undefined
    if (file.size > maxBodyBytes || (pdf && pdf.numPages > packetLimit)) {
      if (!pdf) throw new LocalScanRequired()
      const scan = await preparePages(pdf, signal, (page) => progress(n, 'preparing', page))
      if (scan) {
        bodies = scan.packets.map(({ body }) => body)
        const parts = []
        for (const { body, length } of scan.packets) {
          signal.throwIfAborted()
          parts.push({ digest: await digest(body), length })
        }
        local = prepared.parse({
          layouts: scan.layouts,
          digest: parts[0].digest,
          parts: parts.length > 1 ? parts : undefined,
        })
      } else if (file.size > maxBodyBytes) throw new LocalScanRequired()
    }
    const uploadId = crypto.randomUUID()
    await db.transaction('rw', db.notes, db.jobs, async () => {
      signal.throwIfAborted()
      await progress(n, 'upload')
      await db.jobs.put({
        id: jobId(n.id),
        value: { uploadId, hash: n.hash, at: Date.now(), prepared: local },
      })
    })
    await handOff({ type: 'medfoy:upload', id: n.id, uploadId, bodies }, signal)
  } catch (err) {
    if (!signal.aborted) await localAfterFailure(n, err)
  } finally {
    uploadWorkers.delete(n.id)
    controllers.delete(n.id)
  }
}

export async function readLayout(
  response: Response,
  hash: string,
  total: number,
  local?: z.infer<typeof prepared>,
) {
  if (!response.body || !total || total > maxPages) throw Error('pages')
  let packed = 0,
    length = 0
  const stream = response.body
    .pipeThrough(
      new TransformStream({
        transform(chunk: Uint8Array, controller) {
          packed += chunk.length
          if (packed > maxPackedBytes) throw Error('packed')
          controller.enqueue(chunk)
        },
      }),
    )
    .pipeThrough(new DecompressionStream('gzip'))
    .pipeThrough(
      new TransformStream({
        transform(chunk: Uint8Array, controller) {
          length += chunk.length
          if (length > maxResultBytes) throw Error('length')
          controller.enqueue(chunk)
        },
      }),
    )
  const output: unknown = await new Response(stream).json()
  if (local) {
    if (local.layouts.length !== total) throw Error('layout')
    const { recognized } = z
      .object({
        hash: z.literal(local.digest),
        recognized: z.array(z.array(span).max(5000).nullable()).length(total),
      })
      .parse(output)
    return local.layouts.map((page, i) => {
      const lines = recognized[i]
      if (!lines) return null
      if (!page.visual && lines.length) throw Error('unexpected OCR')
      const spans = page.spans.slice()
      mergeRecognizedText(spans, lines)
      return { ...page, spans }
    })
  }
  return z
    .object({ hash: z.literal(hash), pages: z.array(layout.nullable()).length(total) })
    .parse(output).pages
}

export async function readResult(
  data: string,
  token: string,
  hash: string,
  total: number,
  local?: z.infer<typeof prepared>,
) {
  if (typeof data !== 'string' || data.length > 1_400_000) throw Error('output')
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('result:' + token))
  const key = await crypto.subtle.importKey('raw', digest, 'AES-GCM', false, ['decrypt'])
  async function decrypt(value: string) {
    const packed = Uint8Array.from(atob(value), (c) => c.charCodeAt(0))
    return new Response(
      await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: packed.slice(0, 12) },
        key,
        packed.subarray(12),
      ),
    )
  }
  if (!local?.parts) return readLayout(await decrypt(data), hash, total, local)
  const results = z.record(z.string(), z.string()).parse(JSON.parse(data))
  if (Object.keys(results).length !== local.parts.length || local.layouts.length !== total)
    throw Error('parts')
  const pages = []
  for (const [i, part] of local.parts.entries()) {
    const value = results[String(i + 1)]
    if (!value || pages.length + part.length > total) throw Error('part')
    const layouts = local.layouts.slice(pages.length, pages.length + part.length)
    const chunk = await readLayout(await decrypt(value), hash, part.length, {
      digest: part.digest,
      layouts,
    })
    pages.push(...chunk)
  }
  if (pages.length !== total) throw Error('incomplete')
  return pages
}

// A screen lock can suspend timers or interrupt a status request for minutes.
// Let the server expire the running job. A ready result remains valid for six
// hours, even if the tab slept through the entire scan.
function waitForResume(signal: AbortSignal) {
  signal.throwIfAborted()
  if (!document.hidden) return
  return new Promise<void>((resolve, reject) => {
    const resume = () => {
      if (document.hidden && !signal.aborted) return
      document.removeEventListener('visibilitychange', resume)
      signal.removeEventListener('abort', resume)
      if (signal.aborted) reject(signal.reason)
      else resolve()
    }
    document.addEventListener('visibilitychange', resume)
    signal.addEventListener('abort', resume)
  })
}

async function status(token: string, signal: AbortSignal) {
  try {
    return await send('status', token, signal)
  } catch (err) {
    if (err instanceof CapacityError || signal.aborted) throw err
    // Give a waking phone one opportunity to reconnect. Never resend input.
    await waitForResume(signal)
    await new Promise<void>((resolve) => setTimeout(resolve, 1800))
    signal.throwIfAborted()
    return send('status', token, signal)
  }
}

export async function retrieve(n: Note, total: number) {
  if ((n.transfer === 'background' || n.transfer === 'upload') && navigator.locks) {
    // The original tab may have gone away before the last acknowledgement.
    // Wait for its worker, then use the persisted outcome without resending.
    const live = await navigator.locks.request(uploadLock(n.id), () => db.notes.get(n.id))
    if (!live || live.state !== 'indexing' || live.hash !== n.hash) return
    n = live
    if (n.transfer === 'background') {
      await localAfterFailure(n, new LocalScanRequired())
      return
    }
  }
  if (n.transfer === 'preparing') {
    await progress(n, 'local')
    return
  }
  if (n.transfer !== 'accepted' && n.transfer !== 'upload' && n.transfer !== 'syncing') return
  const controller = new AbortController()
  controllers.set(n.id, controller)
  try {
    const job = await current(n.id)
    if (!job || job.hash !== n.hash || total > maxPages) throw Error('missing')
    if (n.transfer === 'upload' && job.prepared?.parts) throw new LocalScanRequired()
    const { signal } = controller
    let attempts = 0
    while (attempts < 34 && Date.now() - job.at < resultLifetime + 10 * 60_000) {
      const active = await db.notes.get(n.id)
      if (active?.state !== 'indexing' || active.hash !== n.hash) throw Error('cancelled')
      const res = await status(job.token, signal)
      if (res.status === 200) {
        const { data } = await res.json()
        const pages = await readResult(data, job.token, n.hash, total, job.prepared)
        await progress(n, 'syncing')
        return { pages, ocr: !!job.prepared }
      }
      if (res.status !== 202) throw Error('job')
      if (!attempts && n.transfer === 'upload') await progress(n, 'accepted')
      await new Promise<void>((resolve) =>
        setTimeout(resolve, Math.min(5000, 1500 + attempts++ * 500)),
      )
      signal.throwIfAborted()
    }
    throw Error('expired')
  } catch (err) {
    if (!controller.signal.aborted) await localAfterFailure(n, err)
  } finally {
    controllers.delete(n.id)
  }
}
