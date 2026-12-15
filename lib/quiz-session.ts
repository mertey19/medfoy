import type { Note, Scan } from './types'
import { pageKey } from './types'
import { db } from './database'
import { embedQuizBatch, prepareQuizModel } from './models'
import { candidatesForPage, verifyFragment, type Candidate } from './quiz-source'
import { composeQuiz, embeddingInputs, validCount, type QuizQuestion } from './quiz'

export type FeedbackTiming = 'immediate' | 'end'

export type QuizSession = {
  id: string
  doc: string
  hash: string
  revision: number
  requested: number
  // Older saved exams only revealed the key after the last question.
  feedback?: FeedbackTiming
  questions: QuizQuestion[]
  answers: (number | null)[]
  current: number
  done: boolean
}
export const sessionKey = (id: string) => 'quiz:' + id
export function newSession(
  note: Note,
  questions: QuizQuestion[],
  requested: number,
  feedback: FeedbackTiming,
): QuizSession {
  return {
    id: crypto.randomUUID(),
    doc: note.id,
    hash: note.hash,
    revision: note.textRevision ?? 0,
    requested,
    feedback,
    questions,
    answers: Array(questions.length).fill(null),
    current: 0,
    done: false,
  }
}
export function matchesSession(note: Note | undefined, session: QuizSession) {
  return (
    note &&
    !note.exam &&
    note.store !== 'missing' &&
    note.id === session.doc &&
    note.hash === session.hash &&
    note.state === 'ready' &&
    (note.textRevision ?? 0) === session.revision
  )
}

const changed = 'Not değişti veya silindi. Güncel nottan yeni bir sınav hazırla.'

async function checkSources(note: Note, questions: QuizQuestion[]) {
  const options = questions.flatMap((q) => q.choices)
  const numbers = [...new Set(options.map((c) => c.page))]
  for (let i = 0; i < numbers.length; i += 12) {
    const keys = numbers.slice(i, i + 12)
    const scans = await db.pages.bulkGet(keys.map((n) => pageKey(note.id, n)))
    for (const [j, p] of keys.entries()) {
      for (const c of options.filter((o) => o.page === p)) {
        if (
          c.quote.slice(c.offset, c.offset + c.text.length) !== c.text ||
          !verifyFragment(note, scans[j], c)
        )
          throw Error(changed)
      }
    }
  }
}

// Read the latest session within the same transaction. Two tabs must not
// overwrite a finished exam or write a deleted document's contents back.
export async function saveSession(session: QuizSession, create = false) {
  await db.transaction('rw', db.notes, db.pages, db.jobs, async () => {
    const key = sessionKey(session.doc)
    const note = await db.notes.get(session.doc)
    if (!note || !matchesSession(note, session)) throw Error(changed)
    const saved = (await db.jobs.get(key))?.value as QuizSession | undefined
    if (
      !create &&
      (saved?.id !== session.id ||
        saved.done ||
        saved.feedback !== session.feedback ||
        (saved.feedback === 'immediate' &&
          saved.answers.some((answer, i) => answer !== null && answer !== session.answers[i])))
    )
      throw Error('Bu sınav başka bir sekmede değişti. Kayıtlı sınavı yeniden aç.')
    if (create || session.done) await checkSources(note, session.questions)
    await db.jobs.put({ id: key, value: session })
  })
}

async function selectPassages(
  note: Note,
  count: number,
  progress: (t: string) => void,
  signal: AbortSignal,
) {
  // Sample throughout the document, including its last pages. A 500-page PDF
  // should not require 500 pages of text or thousands of embeddings in RAM.
  const limit = Math.min(125, Math.max(18, count * 3))
  const bands = Math.min(limit, note.total)
  const groups: Candidate[][] = Array.from({ length: bands }, () => [])
  const perBand = Math.ceil(limit / bands) + 3
  for (let start = 1; start <= note.total; start += 8) {
    signal.throwIfAborted()
    progress('Sayfalar inceleniyor · ' + start + ' / ' + note.total)
    const pages = await db.pages.bulkGet(
      Array.from({ length: Math.min(8, note.total - start + 1) }, (_, j) =>
        pageKey(note.id, start + j),
      ),
    )
    for (const page of pages) {
      if (!page || page.pageNumber < 1 || page.pageNumber > note.total) continue
      const list = groups[Math.floor(((page.pageNumber - 1) * bands) / note.total)]
      list.push(...candidatesForPage(note, page).slice(0, perBand))
      list.sort((a, b) => b.quality - a.quality)
      list.length = Math.min(perBand, list.length)
    }
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
  const seen = new Set<string>(),
    selected: Candidate[] = []
  for (let i = 0; i < perBand; i++)
    for (const list of groups) {
      const candidate = list[i]
      if (!candidate || seen.has(candidate.quote)) continue
      seen.add(candidate.quote)
      selected.push(candidate)
      if (selected.length === limit) return selected
    }
  return selected
}
export async function prepareQuiz(
  note: Note,
  count: number,
  feedback: FeedbackTiming,
  progress: (t: string) => void,
  signal: AbortSignal,
) {
  if (!validCount(count)) throw Error('Geçerli bir soru sayısı seç.')
  if (note.exam || note.state !== 'ready' || note.store === 'missing' || !note.total)
    throw Error('Önce ders notunun taranması gerekiyor.')
  const samples = await selectPassages(note, count, progress, signal)
  const insufficient =
    'Dört farklı seçenek oluşturacak kadar okunaklı ders cümlesi bulunamadı. Daha uzun bir ders notu seç veya OCR metnini düzelt.'
  if (samples.length < 4) throw Error(insufficient)
  signal.throwIfAborted()
  await prepareQuizModel(progress)
  const vectors = new Map<string, Float32Array>()
  const input = embeddingInputs(samples)
  for (let i = 0; i < input.length; i += 6) {
    signal.throwIfAborted()
    progress('MiniLM kavramları karşılaştırıyor · %' + Math.floor((i * 100) / input.length))
    const batch = input.slice(i, i + 6)
    const values = await embedQuizBatch(batch)
    batch.forEach((text, j) => vectors.set(text, values[j]))
  }
  signal.throwIfAborted()
  progress('Cevaplar ve kaynak sayfalar kontrol ediliyor…')
  const questions = composeQuiz(samples, vectors, count)
  if (!questions.length) throw Error(insufficient)
  const session = newSession(note, questions, count, feedback)
  signal.throwIfAborted()
  await saveSession(session, true)
  return session
}

export function questionSource(page: Scan, question: QuizQuestion) {
  const correct = question.choices[question.correct]
  const blocks = page.blocks.filter((b) => correct.ids.includes(b.evidenceId))
  if (!blocks.length) return
  return { ...blocks[0], rects: blocks.flatMap((b) => b.rects) }
}
