import { db, room, store, digest, original, discard } from './storage'
import { type Note, type Place, type Scan, blank, errorText, pageKey } from './types'
import { identify, openPdf } from './pdf'
import { createAnalyzer } from './analyze'
import { mergeRecognizedText, readColumns } from './ocr'
import { regions } from './regions'
import { submit, retrieve, releaseRemote } from './remote-scan'
import { maxPdfBytes } from './scan-limits'

type Job = { note: Note; only?: number; prepare?: boolean }
const waiting: Job[] = []
const active = new Map<string, Job>()
let lastCreated = 0

async function exclusive<T>(key: string, run: () => Promise<T>): Promise<T> {
  if (navigator.locks) return await navigator.locks.request('medfoy:' + key, run)
  return run()
}

export async function pause(id: string) {
  for (let i = waiting.length - 1; i >= 0; i--) if (waiting[i].note.id === id) waiting.splice(i, 1)
  await db.notes.update(id, { state: 'paused', transfer: undefined, prepared: undefined })
  await releaseRemote(id)
}

// PDF.js can reserve the whole file length even with range reads. A single
// oversized document must still be allowed to run when the queue is empty.
function drain() {
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 4
  const cores = navigator.hardwareConcurrency || 4
  const slots = memory <= 2 || cores <= 2 ? 1 : cores < 6 || memory < 4 ? 2 : 3
  const budget = Math.min(256, memory * 32) * 2 ** 20
  while (active.size < slots && waiting.length) {
    const bytes = Array.from(active.values()).reduce((sum, job) => sum + job.note.size, 0)
    const index = waiting.findIndex(
      ({ note }) => !active.has(note.id) && (!active.size || bytes + note.size <= budget),
    )
    if (index < 0) break
    const [job] = waiting.splice(index, 1)
    const id = job.note.id
    active.set(id, job)
    void exclusive('index:' + id, () => indexDocument(job))
      .catch(async (err) => {
        const changed = await db.notes
          .where('id')
          .equals(id)
          .and((n) => n.hash === job.note.hash && n.state === 'indexing')
          .modify({ state: 'error', error: errorText(err), transfer: undefined })
        if (changed) await releaseRemote(id)
      })
      .finally(() => {
        active.delete(id)
        drain()
      })
  }
}

function schedule(note: Note, only?: number, prepare = false) {
  if (waiting.some((job) => job.note.id === note.id && job.only === only)) return
  waiting.push({ note, only, prepare })
  drain()
}

export async function enqueue(note: Note, only?: number) {
  const changed = await db.notes
    .where('id')
    .equals(note.id)
    .and((n) => n.hash === note.hash && n.store !== 'missing')
    .modify({ state: 'indexing', error: undefined })
  if (changed) schedule(note, only)
}

export async function resume() {
  for (const note of await db.notes.toArray())
    if (note.state === 'indexing' && note.store !== 'missing' && !active.has(note.id))
      schedule(note)
}

async function indexDocument({ note, only, prepare }: Job) {
  const latest = await db.notes.get(note.id)
  if (!latest || latest.hash !== note.hash || latest.store === 'missing') return
  if (latest.state !== 'indexing') {
    if (!only || latest.state !== 'error' || !latest.failures[only]) return
    await db.notes.update(note.id, { state: 'indexing', error: undefined })
  }
  const blob = await original(latest)
  const prepareForOcr = !!prepare && latest.transfer === 'preparing'
  let pdf = latest.kind === 'pdf' ? await openPdf(blob, { prepareForOcr }) : null
  try {
    const total = pdf?.numPages ?? 1
    // Read only keys once on restart. Never load full scans or replace corrected pages.
    const saved = new Set(await db.pages.where('documentId').equals(note.id).primaryKeys())
    const failures = { ...latest.failures }
    const batch: Scan[] = []
    // Only count pages actually present in this edition, including on resume.
    let ready = 0
    for (let page = 1; page <= total; page++) if (saved.has(pageKey(note.id, page))) ready++
    let lastWrite = performance.now()
    let blockCount = 0

    async function flush(final: boolean) {
      return db.transaction('rw', db.notes, db.pages, async () => {
        const current = await db.notes.get(note.id)
        if (!current || current.hash !== note.hash || current.state !== 'indexing') return false
        if (batch.length) {
          await db.pages.bulkPut(batch)
          ready += batch.length
          batch.length = 0
          blockCount = 0
        }
        const state = !final
          ? 'indexing'
          : ready === total
            ? 'ready'
            : Object.keys(failures).length
              ? 'error'
              : 'paused'
        await db.notes.update(note.id, { total, ready, failures, state })
        lastWrite = performance.now()
        return true
      })
    }

    if (!(await flush(false))) return
    // Only a new explicit upload may prepare and send page images. A reload can
    // retrieve an accepted job, but cannot silently start another transfer.
    let source = latest
    if (prepareForOcr && pdf) {
      await submit(latest, blob, pdf)
      const updated = await db.notes.get(note.id)
      if (!updated || updated.hash !== note.hash || updated.state !== 'indexing') return
      source = updated
      if (source.transfer === 'accepted') {
        // Release PDF.js buffers before the phone sleeps. Successful OCR
        // resumes from the saved geometry without rendering a second time.
        await pdf.loadingTask.destroy()
        pdf = null
      }
    }
    const remote = !only && latest.kind === 'pdf' ? await retrieve(source, total) : undefined
    const layouts = remote?.pages
    if (!pdf && latest.kind === 'pdf' && (!layouts || layouts.some((l) => !l || l.columns?.length)))
      pdf = await openPdf(blob)
    const analyze = createAnalyzer(latest, pdf, blob)
    for (let page = only ?? 1; page <= (only ?? total); page++) {
      if (saved.has(pageKey(note.id, page))) continue
      try {
        const layout = layouts?.[page - 1]
        if (layout?.columns?.length && pdf) {
          const sourcePage = await pdf.getPage(page)
          try {
            const spans = layout.spans.filter((s) => s.confidence === undefined)
            mergeRecognizedText(spans, await readColumns(sourcePage, layout.columns))
            mergeRecognizedText(
              spans,
              layout.spans.filter((s) => s.confidence !== undefined),
            )
            layout.spans = spans
          } finally {
            sourcePage.cleanup()
          }
        }
        const scan = layout
          ? regions(latest, page, layout, layout.spans, layout.images)
          : await analyze(page)
        batch.push(scan)
        blockCount += scan.blocks.length
        delete failures[page]
      } catch (err) {
        failures[page] = errorText(err).includes('maximum allowed')
          ? 'Görsel 22 megapiksel sınırını aşıyor. Sayfa atlandı.'
          : errorText(err)
      }
      // Show the first result immediately. Small transactions yield to the UI
      // without depending on throttled timers or waiting for the next paint.
      if (only || page === total) break
      if (
        !ready ||
        batch.length >= 12 ||
        blockCount >= 400 ||
        performance.now() - lastWrite >= 160
      ) {
        if (!(await flush(false))) return
      }
    }
    if ((await flush(true)) && layouts) {
      await db.notes
        .where('id')
        .equals(note.id)
        .and((n) => n.hash === note.hash && n.state === 'ready')
        .modify({
          transfer: layouts.every(Boolean)
            ? remote?.ocr
              ? 'ocr'
              : 'synced'
            : layouts.some(Boolean)
              ? remote?.ocr
                ? 'partial'
                : 'mixed'
              : 'visual',
        })
      await releaseRemote(note.id)
    }
  } finally {
    await pdf?.loadingTask.destroy()
  }
}

export async function addNote(
  file: File,
  place: Place = blank,
  {
    replace,
    exam = false,
    restoreId,
    background = false,
    reuseLesson = false,
  }: {
    replace?: Note
    exam?: boolean
    restoreId?: string
    background?: boolean
    reuseLesson?: boolean
  } = {},
) {
  // Preserve selection order for version comparisons even if the smaller file finishes first.
  const created = Math.max(Date.now(), lastCreated + 1)
  lastCreated = created
  const kind = await identify(file)
  await room(file.size)
  const hash = await digest(file)
  return exclusive(hash, async () => {
    const same = await db.notes.where('hash').equals(hash).first()
    if (reuseLesson && !exam && same && !same.exam && same.store !== 'missing') return same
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
          created,
          failures: {},
        }
    try {
      const requested = background && !same && !exam && !replace && !restoreId && n.kind === 'pdf'
      if (requested) n.transfer = file.size <= maxPdfBytes ? 'preparing' : 'large'
      await db.notes.put(n)
    } catch (err) {
      if (!(await db.notes.where('hash').equals(hash).count())) await discard(n)
      throw err
    }
    if (n.state === 'indexing') schedule(n, undefined, n.transfer === 'preparing')
    else if (n.ready < n.total || !n.total) await enqueue(n)
    return n
  })
}
