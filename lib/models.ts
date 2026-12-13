import { db, room } from './storage'
import { paint } from './pdf'
import type { Note } from './types'
export const models = {
  text: { name: 'Çok dilli MiniLM', size: 137 },
  vision: { name: 'Görsel CLIP', size: 160 },
}
export type Model = keyof typeof models
let w: Worker | undefined,
  seq = 0
const waiting = new Map<
  number,
  { resolve: (value: Record<string, number>) => void; reject: (error: Error) => void }
>()
function job(data: Record<string, unknown>) {
  return new Promise<Record<string, number>>((resolve, reject) => {
    if (!w) {
      w = new Worker('/runtime/vectors.js', { type: 'module' })
      w.onmessage = ({ data }) => {
        const p = waiting.get(data.job)
        waiting.delete(data.job)
        if (data.error) p?.reject(Error(data.error))
        else p?.resolve(data.value)
      }
      w.onerror = () => {
        for (const p of waiting.values()) p.reject(Error('Model işçisi kapandı.'))
        waiting.clear()
        w?.terminate()
        w = undefined
      }
    }
    const id = ++seq
    waiting.set(id, { resolve, reject })
    w.postMessage({ ...data, job: id })
  })
}
export async function buildVectors(kind: Model, progress: (v: string) => void) {
  const first = !(await db.prefs.get(kind))
  if (first) {
    await room(models[kind].size * 1e6)
    progress('Model indiriliyor…')
    await job({ kind, download: true })
    await db.prefs.put({ key: kind, value: 'on' })
  }
  let count = 0
  for (const n of await db.notes.toArray()) {
    if (n.store === 'missing' || n.exam) continue
    for (const key of await db.pages.where('documentId').equals(n.id).primaryKeys()) {
      const page = await db.pages.get(key)
      if (!page) continue
      for (const b of page.blocks) {
        if ((b.regionType === 'picture') !== (kind === 'vision') || (kind === 'text' && !b.text))
          continue
        const id = b.evidenceId
        if (!(await db.vectors.get(kind + ':' + id))) {
          let blob: Blob | undefined
          if (kind === 'vision') {
            const c = await paint(n, page.pageNumber, 320, b.rects[0], 0)
            blob = await new Promise<Blob>((resolve, reject) =>
              c.toBlob((b) => (b ? resolve(b) : reject(Error('Görsel okunamadı.'))), 'image/png'),
            )
            c.width = 0
          }
          await job({ kind, id, doc: n.id, text: b.text + ' ' + b.tags.join(' '), blob })
        }
        progress(++count + ' bölge hazır')
      }
    }
  }
  return count
}
export async function clearModel(kind: Model) {
  await db.prefs.delete(kind)
  await db.vectors
    .where('id')
    .startsWith(kind + ':')
    .delete()
  w?.terminate()
  w = undefined
  for (const p of waiting.values()) p.reject(Error('Model kapatıldı.'))
  waiting.clear()
  const cache = await caches.open('transformers-cache')
  for (const req of await cache.keys())
    if (req.url.includes(kind === 'text' ? 'paraphrase-multilingual' : 'clip-vit-base'))
      await cache.delete(req)
}
export async function boosts(notes: Note[], query: string) {
  const out: Record<string, number> = {}
  for (const kind of ['text', 'vision'])
    if (await db.prefs.get(kind)) {
      const values = await job({ kind, query, ids: notes.map((n) => n.id) })
      for (const [id, v] of Object.entries(values)) out[id] = (out[id] ?? 0) + v
    }
  return out
}
