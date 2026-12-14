import Dexie, { type Table } from 'dexie'
import type { Question, Attempt, Plan, Station, Recording, Version, Pin } from './study'
import { type Note, type Scan, type Study } from './types'
export const db = new Dexie('medfoy-1') as Dexie & {
  questions: Table<Question, string>
  attempts: Table<Attempt, string>
  stations: Table<Station, string>
  recordings: Table<Recording, string>
  plans: Table<Plan, string>
  versions: Table<Version, string>
  pins: Table<Pin, string>
  jobs: Table<{ id: string; value: unknown }, string>
  outbox: Table<{ id: string; user: string; team: string; body: string; error?: string }, string>
  notes: Table<Note, string>
  pages: Table<Scan, string>
  parts: Table<{ hash: string; seq: number; data: Blob }, [string, number]>
  history: Table<Study, string>
  saved: Table<Study, string>
  prefs: Table<{ key: string; value: string }, string>
  vectors: Table<{ id: string; documentId: string; value: Float32Array }, string>
}
db.version(1).stores({
  notes: 'id,&hash,created',
  pages: 'key,documentId',
  parts: '[hash+seq],hash',
  history: 'id,created',
  saved: 'id,created',
  prefs: 'key',
  vectors: 'id,documentId',
})
db.version(2).stores({
  questions: 'id,created,kind',
  attempts: 'id,created,question,station',
  stations: 'id,created',
  recordings: 'id,&hash,doc,created',
  plans: 'id',
  versions: 'id,older,newer',
  pins: 'id',
  jobs: 'id',
  outbox: 'id,user,team',
})
export async function room(bytes: number) {
  const s = await navigator.storage?.estimate?.()
  if (s?.quota && s.quota - (s.usage ?? 0) < bytes * 1.1 + 2 ** 20)
    throw new Error(
      'Yeterli alan yok. Yedek alın ve cihazda yer açın veya daha küçük bir belge seçin.',
    )
}
export function digest(file: Blob) {
  return new Promise<string>((resolve, reject) => {
    const w = new Worker('/runtime/digest.js', { type: 'module' })
    w.onmessage = ({ data }) => {
      w.terminate()
      if (data.hash) resolve(data.hash)
      else reject(Error(data.error))
    }
    w.onerror = () => {
      w.terminate()
      reject(Error('Dosya özeti hesaplanamadı.'))
    }
    w.postMessage(file)
  })
}
async function directory() {
  return (await navigator.storage.getDirectory()).getDirectoryHandle('medfoy', { create: true })
}
export async function store(file: Blob, hash: string): Promise<Note['store']> {
  await room(file.size)
  const folder = await directory().catch(() => null)
  if (folder) {
    const handle = await folder.getFileHandle(hash, { create: true })
    if (typeof handle.createWritable === 'function') {
      try {
        const output = await handle.createWritable()
        try {
          // Hand the Blob to OPFS directly instead of crossing into JS for each stream chunk.
          await output.write(file)
          await output.close()
          if ((await handle.getFile()).size !== file.size)
            throw Error('Dosya eksik kaydedildi. Boş alanı kontrol edip tekrar deneyin.')
        } catch (err) {
          await output.abort().catch(() => {})
          throw err
        }
        return 'opfs'
      } catch (err) {
        await folder.removeEntry(hash).catch(() => {})
        throw err
      }
    }
  }
  try {
    for (let i = 0; i < file.size; i += 2 ** 22) {
      const data = new Blob([await file.slice(i, i + 2 ** 22).arrayBuffer()])
      await db.parts.put({ hash, seq: i, data })
    }
    return 'chunks'
  } catch (err) {
    await db.parts.where('hash').equals(hash).delete()
    throw err
  }
}
export async function original(n: Pick<Note, 'hash' | 'size' | 'store'>) {
  if (n.store === 'opfs') {
    const file = await (await (await directory()).getFileHandle(n.hash)).getFile()
    if (file.size === n.size) return file
  }
  if (n.store === 'chunks') {
    const data = await db.parts.where('hash').equals(n.hash).sortBy('seq')
    const blob = new Blob(data.map((d) => d.data))
    if (blob.size === n.size) return blob
  }
  throw Error('Orijinali yeniden seçin. İçerik özeti aynı olmalı.')
}
export async function discard(n: Pick<Note, 'hash' | 'store'>) {
  if (n.store === 'opfs')
    await (await directory()).removeEntry(n.hash).catch((e) => {
      if (e.name !== 'NotFoundError') throw e
    })
  if (n.store === 'chunks') await db.parts.where('hash').equals(n.hash).delete()
}
export async function forget(n: Note) {
  if (n.transfer) {
    const { releaseRemote } = await import('./remote-scan')
    await releaseRemote(n.id)
  }
  await db.transaction('rw', [db.notes, db.pages, db.vectors, db.jobs], async () => {
    await db.jobs.delete('scan:' + n.id)
    await db.jobs
      .where('id')
      .startsWith('pixels:' + n.id + ':')
      .delete()
    await db.jobs
      .where('id')
      .startsWith('signature:' + n.id + ':')
      .delete()
    await db.notes.delete(n.id)
    await db.pages.where('documentId').equals(n.id).delete()
    await db.vectors.where('documentId').equals(n.id).delete()
  })
  await discard(n)
}
