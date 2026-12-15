import { db, room } from './storage'
import { vectorPage } from './database'
import { paint } from './pdf'
import type { Note } from './types'
export const models = {
  text: { name: 'Çok dilli MiniLM', size: 137 },
  vision: { name: 'Görsel CLIP', size: 160 },
}
export type Model = keyof typeof models
let w: Worker | undefined,
  seq = 0
let idleTimer: ReturnType<typeof setTimeout> | undefined
const waiting = new Map<
  number,
  {
    resolve: (value: unknown) => void
    reject: (error: Error) => void
    progress?: (v: string) => void
  }
>()
function closeWorker(message: string) {
  clearTimeout(idleTimer)
  for (const p of waiting.values()) p.reject(Error(message))
  waiting.clear()
  w?.terminate()
  w = undefined
}

function job<T = Record<string, number>>(
  data: Record<string, unknown>,
  progress?: (v: string) => void,
) {
  return new Promise<T>((resolve, reject) => {
    clearTimeout(idleTimer)
    if (!w) {
      w = new Worker('/runtime/vectors.js', { type: 'module' })
      w.onmessage = ({ data }) => {
        const p = waiting.get(data.job)
        if (data.progress) {
          p?.progress?.(data.progress)
          return
        }
        waiting.delete(data.job)
        if (data.error) p?.reject(Error(data.error))
        else p?.resolve(data.value)
        // Release the WASM heap on idle phones. Weights stay in the browser cache.
        if (!waiting.size) idleTimer = setTimeout(() => closeWorker('Model kapatıldı.'), 90000)
      }
      w.onerror = () =>
        closeWorker(
          navigator.onLine
            ? 'Model başlatılamadı. Sayfayı yenileyip tekrar dene.'
            : 'Çevrimdışı kurulum tamamlanmadı. İnternete bağlanıp yeniden dene.',
        )
    }
    const id = ++seq
    waiting.set(id, { resolve: (value) => resolve(value as T), reject, progress })
    w.postMessage({ ...data, job: id })
  })
}
// A resumed quiz may have cached weights but no controlling service worker
// yet. Load the runtime while online in that short window. Never fetch weights.
export async function warmQuizWorker() {
  if (w || !navigator.onLine || navigator.serviceWorker?.controller) return
  try {
    await job({ kind: 'text', warm: true })
  } catch {
    // Opening a saved quiz doesn't depend on the model. A new quiz retries it.
    return
  }
}

// Installation is independent of the search index. A quiz must never start
// indexing other documents or put any user text in a download request.
export async function prepareQuizModel(progress: (v: string) => void) {
  if ((await db.prefs.get('text')) || (await db.prefs.get('quiz-model'))) return
  if (!navigator.onLine) throw Error('İlk sınavda MiniLM modelini indirmek için internete bağlan.')
  await room(models.text.size * 1e6)
  progress('MiniLM indiriliyor…')
  await job({ kind: 'text', download: true }, progress)
  await db.prefs.put({ key: 'quiz-model', value: 'on' })
}

export async function embedQuizBatch(phrases: string[]) {
  if (!phrases.length || phrases.length > 6) throw Error('Geçersiz metin grubu.')
  const values = await job<Float32Array>({ kind: 'text', phrases })
  if (
    !(values instanceof Float32Array) ||
    !values.length ||
    values.length % phrases.length !== 0 ||
    !values.every(Number.isFinite)
  )
    throw Error('Model yanıtı okunamadı. Sayfayı yenileyip tekrar dene.')
  const width = values.length / phrases.length
  return phrases.map((_, i) => values.subarray(i * width, (i + 1) * width))
}
async function indexText(progress: (v: string) => void, signal?: AbortSignal) {
  const notes = (await db.notes.toArray()).filter(
    (n) => !n.exam && n.store !== 'missing' && n.state === 'ready',
  )
  const total = notes.reduce((sum, n) => sum + n.ready, 0)
  let count = 0
  for (const n of notes) {
    signal?.throwIfAborted()
    const keys = await db.pages.where('documentId').equals(n.id).primaryKeys()
    const indexed = new Set(
      await db.vectors
        .where('id')
        .startsWith(vectorPage(n.id + '.'))
        .primaryKeys(),
    )
    // Old one-vector-per-line entries cannot represent wrapped passages.
    await db.vectors
      .where('id')
      .startsWith('text:' + n.id + '.')
      .delete()
    for (const key of keys) {
      signal?.throwIfAborted()
      if (!indexed.has(vectorPage(key))) {
        if (!(await db.prefs.get('text'))) throw Error('Model kapatıldı.')
        const current = await db.notes.get(n.id)
        if (!current || current.hash !== n.hash || current.textRevision !== n.textRevision) break
        progress(count + '/' + total + ' sayfa hazırlanıyor')
        await job({ kind: 'text', doc: n.id, page: key, hash: n.hash, revision: n.textRevision })
      }
      count++
    }
  }
  return count
}

export async function buildVectors(
  kind: Model,
  progress: (v: string) => void,
  options: { automatic?: boolean; signal?: AbortSignal } = {},
) {
  const first = !(await db.prefs.get(kind))
  if (options.automatic) {
    if (kind !== 'text' || first) return 0
  } else {
    if (first) await room(models[kind].size * 1e6)
    progress(first ? 'Model indiriliyor…' : 'Model denetleniyor…')
    await job({ kind, download: true }, progress)
    if (first) await db.prefs.put({ key: kind, value: 'on' })
  }
  if (kind === 'text') return indexText(progress, options.signal)
  let count = 0
  for (const n of await db.notes.toArray()) {
    if (n.store === 'missing' || n.exam) continue
    for (const key of await db.pages.where('documentId').equals(n.id).primaryKeys()) {
      const page = await db.pages.get(key)
      if (!page) continue
      for (const b of page.blocks) {
        if (b.regionType !== 'picture') continue
        const id = b.evidenceId
        if (!(await db.vectors.get(kind + ':' + id))) {
          const c = await paint(n, page.pageNumber, 320, b.rects[0], 0)
          const blob = await new Promise<Blob>((resolve, reject) =>
            c.toBlob((b) => (b ? resolve(b) : reject(Error('Görsel okunamadı.'))), 'image/png'),
          )
          c.width = 0
          await job({ kind, id, doc: n.id, blob })
        }
        progress(++count + ' bölge hazır')
      }
    }
  }
  return count
}
export async function clearModel(kind: Model) {
  if (kind === 'text') await db.prefs.delete('quiz-model')
  await db.prefs.delete(kind)
  await db.vectors
    .where('id')
    .startsWith(kind + ':')
    .delete()
  closeWorker('Model kapatıldı.')
  const cache = await caches.open('transformers-cache')
  for (const req of await cache.keys())
    if (req.url.includes(kind === 'text' ? 'paraphrase-multilingual' : 'clip-vit-base'))
      await cache.delete(req)
}
export async function modelScores(kind: Model, notes: Note[], query: string) {
  const ids = notes.filter((n) => !n.exam && n.store !== 'missing').map((n) => n.id)
  if (!ids.length || !(await db.prefs.get(kind))) return undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      job({ kind, query, ids }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(Error('Model yanıt vermedi.')), 8000)
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}
