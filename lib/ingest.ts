import { db, room, store, digest, original, discard } from './storage'
import { type Note, type Place, blank, errorText, pageKey } from './types'
import { identify, openPdf } from './pdf'
import { analyze } from './analyze'

let work = Promise.resolve()
const stopped = new Set<string>()
async function exclusive<T>(key: string, run: () => Promise<T>): Promise<T> {
  if (navigator.locks) return await navigator.locks.request('medfoy:' + key, run)
  return run()
}
export async function pause(id: string) {
  stopped.add(id)
  await db.notes.update(id, { state: 'paused' })
}
export function enqueue(n: Note, only?: number) {
  stopped.delete(n.id)
  work = work
    .then(() =>
      exclusive('index', async () => {
        const latest = await db.notes.get(n.id)
        if (stopped.has(n.id) || !latest || (latest.state === 'ready' && !only)) return
        n = latest
        await db.notes.update(n.id, { state: 'indexing', error: undefined })
        const blob = await original(n)
        const pdf = n.kind === 'pdf' ? await openPdf(blob) : null
        const total = pdf?.numPages ?? 1
        let ready = await db.pages.where('documentId').equals(n.id).count()
        const failures = { ...n.failures }
        await db.notes.update(n.id, { total, ready })
        try {
          for (let i = only ?? 1; i <= (only ?? total); i++) {
            if (stopped.has(n.id)) break
            const exists = await db.pages.get(pageKey(n.id, i))
            if (exists && !only) continue
            try {
              const scan = await analyze(n, i, pdf, blob)
              await db.transaction('rw', db.notes, db.pages, async () => {
                const current = await db.notes.get(n.id)
                if (!current || current.hash !== n.hash || current.state === 'paused') {
                  stopped.add(n.id)
                  return
                }
                if (stopped.has(n.id)) return
                await db.pages.put(scan)
                if (!exists) ready++
                delete failures[i]
                await db.notes.update(n.id, { ready, failures })
              })
            } catch (err) {
              failures[i] = errorText(err).includes('maximum allowed')
                ? 'Görsel 22 megapiksel sınırını aşıyor. Sayfa atlandı.'
                : errorText(err)
              await db.notes.update(n.id, { failures })
            }
            if (i % 5 === 0) await new Promise((r) => setTimeout(r, 0))
          }
          if (!stopped.has(n.id))
            await db.notes.update(n.id, {
              state: ready === total ? 'ready' : Object.keys(failures).length ? 'error' : 'paused',
            })
        } finally {
          await pdf?.loadingTask.destroy()
        }
      }),
    )
    .catch(async (e) => {
      await db.notes.update(n.id, { state: 'error', error: errorText(e) })
    })
  return work
}
export async function resume() {
  for (const n of await db.notes.toArray())
    if (n.state === 'indexing' && n.store !== 'missing') void enqueue(n)
}
export async function addNote(
  file: File,
  place: Place = blank,
  replace?: Note,
  exam = false,
  restoreId?: string,
) {
  const kind = await identify(file)
  await room(file.size)
  const hash = await digest(file)
  return exclusive(hash, async () => {
    const same = await db.notes.where('hash').equals(hash).first()
    if (same && same.store !== 'missing') throw Error('Bu dosya zaten ekli · ' + same.name)
    if (replace?.store === 'missing' && hash !== replace.hash)
      throw Error('İçerik özeti eşleşmedi. Yedekteki orijinali seçin.')
    if (restoreId && !same && (await db.notes.get(restoreId)))
      throw Error('Belge kimliği başka bir sürümle kullanılıyor.')
    const where = await store(file, hash)
    const n: Note = same
      ? { ...same, store: where }
      : {
          ...place,
          exam,
          previous: replace?.id,
          id: restoreId ?? crypto.randomUUID(),
          name: file.name,
          hash,
          kind,
          size: file.size,
          store: where,
          total: 0,
          ready: 0,
          state: 'indexing',
          created: Date.now(),
          failures: {},
        }
    try {
      await db.notes.put(n)
    } catch (err) {
      if (!(await db.notes.where('hash').equals(hash).count())) await discard(n)
      throw err
    }
    if (n.ready < n.total || !n.total) void enqueue(n)
    return n
  })
}
