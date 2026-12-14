import { db } from './database'
import type { Note } from './types'
import { scanService, supportsScan } from './features'
import { maxBatches, maxBodyBytes } from '../supabase/functions/_shared/frames'

export const jobId = (id: string) => 'scan:' + id
export const uploadLock = (id: string) => 'medfoy:upload:' + id
export const tokenPattern = /^[a-f0-9-]{72}$/
export class CapacityError extends Error {}

export async function send(
  path: string,
  token?: string,
  signal?: AbortSignal,
  headers: Record<string, string> = {},
  body?: Blob,
) {
  if (!supportsScan() || !navigator.onLine) throw Error('offline')
  const timeout = AbortSignal.timeout(body ? 120000 : 16000)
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

export type Upload = {
  type: 'medfoy:upload'
  id: string
  uploadId: string
  bodies: Blob[]
}

type Pending = {
  uploadId: string
  hash: string
  at: number
  prepared?: { parts?: { length: number }[] }
}

// Both the page and its service worker use this code under the same Web Lock.
// Only the explicit picker creates an uploadId. Consume it before requesting
// capacity, so a late message or a returning tab cannot repeat the request.
async function claim({ id, uploadId }: Upload, background: boolean) {
  return db.transaction('rw', db.notes, db.jobs, async () => {
    const note = await db.notes.get(id)
    if (note?.state !== 'indexing' || note.transfer !== 'upload') return
    const pending = (await db.jobs.get(jobId(id)))?.value as Pending | undefined
    if (!pending || pending.uploadId !== uploadId || pending.hash !== note.hash) return
    await db.jobs.update(jobId(id), { value: { ...pending, uploadId: undefined } })
    if (background) await db.notes.update(id, { transfer: 'background' })
    return pending
  })
}

export async function upload(request: Upload, signal: AbortSignal, onClaimed?: () => void) {
  const { id, bodies } = request
  if (
    !supportsScan() ||
    !request.uploadId ||
    !Array.isArray(bodies) ||
    !bodies.length ||
    bodies.length > maxBatches ||
    bodies.some((body) => !(body instanceof Blob) || !body.size)
  )
    return
  const sizes = bodies.map((body) => body.size)
  const size = sizes.reduce((a, b) => a + b, 0)
  if (size > maxBodyBytes) return
  const pending = await claim(request, !!onClaimed)
  if (!pending) return
  const { hash, prepared } = pending
  const stage = onClaimed ? 'background' : 'upload'
  let token: string | undefined
  let saved = false
  // Pausing or deleting a note withdraws permission for every remaining part.
  const active = (n: Note | undefined) =>
    n?.state === 'indexing' && n.hash === hash && n.transfer === stage
  const update = (transfer: Note['transfer'], count?: number) =>
    db.notes.where('id').equals(id).and(active).modify({ transfer, prepared: count })
  try {
    onClaimed?.()
    signal.throwIfAborted()
    if ((prepared?.parts?.length ?? 1) !== bodies.length || Date.now() - pending.at > 60_000)
      throw Error('expired')
    const manifest: Record<string, string> = { 'x-size': String(size) }
    if (sizes.length > 1) manifest['x-parts'] = sizes.join(',')
    const res = await send('reserve', undefined, signal, manifest)
    const result = await res.json()
    if (res.status !== 201 || typeof result?.token !== 'string' || !tokenPattern.test(result.token))
      throw Error('reservation')
    token = result.token
    signal.throwIfAborted()
    saved = !!(await db.jobs.update(jobId(id), {
      value: { hash, at: pending.at, prepared, token },
    }))
    if (!saved) throw Error('cancelled')
    let count = 0
    for (const [i, body] of bodies.entries()) {
      signal.throwIfAborted()
      if (!active(await db.notes.get(id))) throw Error('cancelled')
      const headers: Record<string, string> = { 'x-size': String(body.size) }
      if (prepared?.parts) headers['x-part'] = String(i + 1)
      const accepted = await send(prepared ? 'frames' : 'start', token, signal, headers, body)
      if (accepted.status !== 202) throw Error('start')
      if (prepared?.parts && i + 1 < bodies.length) {
        count += prepared.parts[i].length
        if (!(await update(stage, count))) throw Error('cancelled')
      }
    }
    if (!(await update('accepted'))) throw Error('cancelled')
  } catch (err) {
    const changed = await db.transaction('rw', db.notes, db.jobs, async () => {
      if (!(await update(err instanceof CapacityError ? 'quota' : 'unavailable'))) return false
      await db.jobs.delete(jobId(id))
      return true
    })
    // releaseRemote handles explicit cancellation once the ticket is stored.
    if (token && (changed || !saved)) await send('cancel', token).catch(() => {})
  }
}
