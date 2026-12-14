import { z } from 'zod'
import { db } from './storage'
import type { Note } from './types'
import {
  maxPackedBytes,
  maxPages,
  maxPdfBytes,
  maxResultBytes,
  resultLifetime,
} from './scan-limits'
import { scanService, supportsScan } from './features'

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
})
const tokenFormat = z.string().regex(/^[a-f0-9-]{72}$/)
const ticket = z.object({ token: tokenFormat, hash: z.string(), at: z.number() })
const controllers = new Map<string, AbortController>()
const jobId = (id: string) => 'scan:' + id
type Stage = NonNullable<Note['transfer']>
class CapacityError extends Error {}

async function send(
  path: string,
  token?: string,
  signal?: AbortSignal,
  headers: Record<string, string> = {},
  body?: Blob,
) {
  if (!supportsScan() || !navigator.onLine) throw Error('offline')
  const timeout = AbortSignal.timeout(path === 'start' ? 120000 : 16000)
  const response = await fetch(scanService + '/' + path, {
    method: 'POST',
    headers: token ? { 'x-scan': token, ...headers } : headers,
    body,
    cache: 'no-store',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    redirect: 'error',
    signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
  })
  if (response.status === 429) throw new CapacityError()
  if (!response.ok) throw Error('scan')
  return response
}

async function progress(n: Note, transfer: Stage) {
  const ok = await db.notes
    .where('id')
    .equals(n.id)
    .and((row) => row.hash === n.hash && row.state === 'indexing')
    .modify({ transfer })
  if (!ok) throw Error('cancelled')
}
async function current(id: string) {
  return ticket.safeParse((await db.jobs.get(jobId(id)))?.value).data
}
export async function releaseRemote(id: string) {
  controllers.get(id)?.abort()
  const active = await current(id)
  await db.jobs.delete(jobId(id))
  if (active) void send('cancel', active.token).catch(() => {})
}

async function localAfterFailure(n: Note, err: unknown) {
  await releaseRemote(n.id)
  await progress(n, err instanceof CapacityError ? 'quota' : 'unavailable').catch(() => {})
}

// Only called from an explicit file picker, never from restore/reload or a saved preference.
export async function submit(n: Note, file: File) {
  if (n.kind !== 'pdf' || file.size > maxPdfBytes) return progress(n, 'large')
  const controller = new AbortController()
  controllers.set(n.id, controller)
  const { signal } = controller
  try {
    if (!('DecompressionStream' in window)) throw Error('unsupported')
    await progress(n, 'upload')
    const res = await send('reserve', undefined, signal, { 'x-size': String(file.size) })
    const token = tokenFormat.parse((await res.json()).token)
    await db.jobs.put({ id: jobId(n.id), value: { token, hash: n.hash, at: Date.now() } })
    signal.throwIfAborted()
    const live = await db.notes.get(n.id)
    if (!live || live.state !== 'indexing' || live.hash !== n.hash) throw Error('cancelled')
    const accepted = await send(
      'start',
      token,
      signal,
      { 'x-size': String(file.size) },
      file.slice(0, file.size, 'application/pdf'),
    )
    if (accepted.status !== 202) throw Error('start')
    await progress(n, 'accepted')
  } catch (err) {
    await localAfterFailure(n, err)
  } finally {
    controllers.delete(n.id)
  }
}

export async function readLayout(response: Response, hash: string, total: number) {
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
  return z
    .object({ hash: z.literal(hash), pages: z.array(layout.nullable()).length(total) })
    .parse(await new Response(stream).json()).pages
}

export async function retrieve(n: Note, total: number) {
  if (n.transfer !== 'accepted' && n.transfer !== 'upload' && n.transfer !== 'syncing') return
  const controller = new AbortController()
  controllers.set(n.id, controller)
  try {
    const job = await current(n.id)
    if (!job || job.hash !== n.hash || total > maxPages) throw Error('missing')
    const { signal } = controller
    let attempts = 0
    const started = Date.now()
    while (Date.now() - started < 150_000 && Date.now() - job.at < resultLifetime + 10 * 60_000) {
      const active = await db.notes.get(n.id)
      if (active?.state !== 'indexing' || active.hash !== n.hash) throw Error('cancelled')
      const res = await send('status', job.token, signal)
      if (res.status === 200) {
        const { data } = await res.json()
        if (typeof data !== 'string' || data.length > 1_400_000) throw Error('output')
        const packed = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
        const digest = await crypto.subtle.digest(
          'SHA-256',
          new TextEncoder().encode('result:' + job.token),
        )
        const key = await crypto.subtle.importKey('raw', digest, 'AES-GCM', false, ['decrypt'])
        const decoded = await crypto.subtle.decrypt(
          { name: 'AES-GCM', iv: packed.slice(0, 12) },
          key,
          packed.subarray(12),
        )
        const pages = await readLayout(new Response(decoded), n.hash, total)
        await progress(n, 'syncing')
        return pages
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
    await localAfterFailure(n, err)
  } finally {
    controllers.delete(n.id)
  }
}
