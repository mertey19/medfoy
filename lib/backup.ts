import { z } from 'zod'
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import { db, original, store, digest, room, discard } from './storage'
import { type Note, type Scan, type Study, pageKey } from './types'
import { identify } from './pdf'
import { studySchema } from './study'
const magic = 'MEDFOY-1\n'
const id = z.uuid(),
  hash = z.string().regex(/^[a-f0-9]{64}$/),
  count = z.int().nonnegative(),
  unit = z.number().min(0).max(1)
const note = z.object({
  exam: z.boolean().optional(),
  previous: id.optional(),
  id,
  hash,
  name: z.string(),
  kind: z.enum(['pdf', 'jpeg', 'png']),
  term: z.string(),
  board: z.string(),
  course: z.string(),
  total: count,
  ready: count,
  size: count,
  created: count,
  failures: z.record(z.string(), z.string()),
  state: z.enum(['ready', 'error', 'paused', 'indexing']),
  store: z.enum(['opfs', 'chunks', 'missing']),
  error: z.string().optional(),
})
const block = z.object({
  documentId: id,
  versionHash: hash,
  evidenceId: z.string(),
  pageNumber: count,
  regionType: z.enum(['title', 'paragraph', 'row', 'table', 'picture', 'caption', 'label', 'page']),
  original: z.string(),
  text: z.string(),
  tags: z.array(z.string()),
  confidence: z.number().nullable(),
  normalized: z.string(),
  context: z.string(),
  rects: z.array(z.object({ x: unit, y: unit, width: unit.positive(), height: unit.positive() })),
  width: z.number().positive(),
  height: z.number().positive(),
  rotation: z.number(),
  indexVersion: z.literal(1),
  parentRegionId: z.string().nullable(),
  related: z.array(z.string()),
  corrected: z.boolean().optional(),
})
const scan = z.object({
  documentId: id,
  key: z.string(),
  pageNumber: count.positive(),
  blocks: z.array(block).min(1),
})
const study = z.object({
  id,
  query: z.string(),
  stem: z.string(),
  mode: z.int().min(0).max(2),
  scope: z.string(),
  created: count,
  source: z.string().optional(),
  candidate: z.boolean().optional(),
  semantic: z.boolean().optional(),
  version: hash.optional(),
  documentId: id.optional(),
  page: count.optional(),
  answer: z.string().optional(),
})
const header = z.object({
  version: z.union([z.literal(1), z.literal(2)]),
  study: studySchema.optional(),
  full: z.boolean(),
  notes: z.array(note),
  history: z.array(study),
  saved: z.array(study),
})
const invalid = () => Error('Yedek eksik, bozuk veya farklı bir sürüme ait.')
function record(value: unknown) {
  const bytes = new TextEncoder().encode(JSON.stringify(value))
  if (bytes.length > 64 * 1024 ** 2) throw Error('Tek bir kayıt 64 MB sınırını aşıyor.')
  return new Blob([String(bytes.length).padStart(9, '0'), bytesToHex(sha256(bytes)), bytes])
}
async function* parts(full: boolean) {
  const notes = await db.notes.toArray()
  const study = studySchema.parse({
    questions: await db.questions.toArray(),
    attempts: await db.attempts.toArray(),
    stations: await db.stations.toArray(),
    plans: await db.plans.toArray(),
    pins: await db.pins.toArray(),
    recordings: await db.recordings.toArray(),
    versions: await db.versions.toArray(),
  })
  if (full && study.recordings.some((a) => a.store === 'missing'))
    throw Error('Tam yedek için ses dosyalarını yeniden seç.')
  if (full && notes.some((n) => n.store === 'missing'))
    throw Error('Tam yedek için eksik orijinalleri yeniden seçin.')
  yield new Blob([
    magic,
    record({
      version: 2,
      study,
      full,
      notes,
      history: await db.history.toArray(),
      saved: await db.saved.toArray(),
    }),
  ])
  for (const n of notes) {
    const keys = await db.pages.where('documentId').equals(n.id).primaryKeys()
    if (keys.length !== n.ready) throw Error('Dizin değişti. İşlemeyi duraklatıp yeniden dene.')
    for (const key of keys) yield record(await db.pages.get(key))
    if (full) yield await original(n)
  }
  if (full) for (const a of study.recordings) yield await original(a)
}
type SaveWindow = Window & {
  showSaveFilePicker?: (opts: { suggestedName: string }) => Promise<FileSystemFileHandle>
}
export async function backup(full: boolean) {
  const name =
    'MedFoy-' + (full ? 'tam' : 'dizin') + '-' + new Date().toISOString().slice(0, 10) + '.mfy'
  const save = (window as SaveWindow).showSaveFilePicker
  if (save) {
    const writer = await (await save.call(window, { suggestedName: name })).createWritable()
    try {
      for await (const part of parts(full)) await writer.write(part)
      await writer.close()
    } catch (e) {
      await writer.abort().catch(() => {})
      throw e
    }
  } else {
    const blobs: Blob[] = []
    for await (const part of parts(full)) blobs.push(part)
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob(blobs, { type: 'application/octet-stream' }))
    a.download = name
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 60000)
  }
}
export async function restoreBackup(file: File) {
  let offset = 0
  function take(length: number) {
    if (!Number.isSafeInteger(length) || length < 0 || offset + length > file.size) throw invalid()
    const blob = file.slice(offset, offset + length)
    offset += length
    return blob
  }
  if ((await take(magic.length).text()) !== magic) throw invalid()
  async function read() {
    const length = Number(await take(9).text())
    if (length > 64 * 1024 ** 2) throw invalid()
    const digest = await take(64).text()
    const bytes = new Uint8Array(await take(length).arrayBuffer())
    if (bytesToHex(sha256(bytes)) !== digest) throw invalid()
    return JSON.parse(new TextDecoder().decode(bytes)) as unknown
  }
  const parsed = header.safeParse(await read())
  if (!parsed.success) throw invalid()
  const data = parsed.data
  await room(file.size)
  const notes: Note[] = [],
    pages: Scan[] = [],
    seen = new Set<string>()
  const blobs = new Map<string, Blob>()
  for (const entry of data.notes) {
    if (seen.has(entry.id) || seen.has(entry.hash) || entry.ready > entry.total) throw invalid()
    seen.add(entry.id)
    seen.add(entry.hash)
    if ((await db.notes.get(entry.id)) || (await db.notes.where('hash').equals(entry.hash).first()))
      throw Error(
        'Bu yedekte zaten bulunan belgeler var. Mevcut kayıtların korunması için boş bir profilde geri yükle.',
      )
    const n: Note = {
      ...entry,
      store: 'missing',
      state: entry.ready === entry.total && entry.total > 0 ? 'ready' : 'paused',
    }
    for (let i = 0; i < n.ready; i++) {
      const p = scan.parse(await read())
      if (
        p.key !== pageKey(n.id, p.pageNumber) ||
        p.pageNumber > n.total ||
        p.documentId !== n.id ||
        p.blocks.some(
          (b) =>
            b.documentId !== n.id ||
            b.versionHash !== n.hash ||
            b.pageNumber !== p.pageNumber ||
            !b.evidenceId.startsWith(p.key + '.'),
        )
      )
        throw invalid()
      pages.push(p)
    }
    if (data.full) {
      const blob = take(n.size)
      if ((await identify(blob)) !== n.kind || (await digest(blob)) !== n.hash) throw invalid()
      blobs.set(n.id, blob)
    }
    notes.push(n)
  }
  const study = data.study
  if (data.version === 2 && !study) throw invalid()
  for (const a of study?.recordings ?? []) {
    a.store = 'missing'
    if (
      seen.has(a.hash) ||
      seen.has(a.id) ||
      (await db.recordings.where('hash').equals(a.hash).first())
    )
      throw invalid()
    seen.add(a.id)
    seen.add(a.hash)
    if (data.full) {
      const blob = take(a.size)
      if ((await digest(blob)) !== a.hash) throw invalid()
      blobs.set(a.id, blob)
    }
  }
  if (offset !== file.size) throw invalid()
  try {
    for (const n of notes) if (data.full) n.store = await store(blobs.get(n.id)!, n.hash)
    if (data.full)
      for (const a of study?.recordings ?? []) a.store = await store(blobs.get(a.id)!, a.hash)
    await db.transaction(
      'rw',
      [
        db.notes,
        db.pages,
        db.history,
        db.saved,
        db.questions,
        db.attempts,
        db.stations,
        db.plans,
        db.recordings,
        db.versions,
        db.pins,
      ],
      async () => {
        if (study) {
          await db.questions.bulkAdd(study.questions)
          await db.attempts.bulkAdd(study.attempts)
          await db.stations.bulkAdd(study.stations)
          await db.plans.bulkAdd(study.plans)
          await db.recordings.bulkAdd(study.recordings)
          await db.versions.bulkAdd(study.versions)
          await db.pins.bulkAdd(study.pins)
        }
        await db.notes.bulkAdd(notes)
        await db.pages.bulkAdd(pages)
        await db.history.bulkAdd(data.history as Study[])
        await db.saved.bulkAdd(data.saved as Study[])
      },
    )
  } catch (e) {
    for (const a of study?.recordings ?? [])
      if (a.store !== 'missing' && !(await db.recordings.where('hash').equals(a.hash).count()))
        await discard(a)
    for (const n of notes)
      if (n.store !== 'missing' && !(await db.notes.where('hash').equals(n.hash).count()))
        await discard(n)
    throw e
  }
  return data.full
    ? 'Tam yedek geri yüklendi.'
    : 'Dizin geri yüklendi. Orijinalleri Ders notu ekle ile yeniden seç.'
}
