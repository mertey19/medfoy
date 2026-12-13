import { z } from 'zod'
import type { Block, Note, Box } from './types'
import { normalize } from './terms'
const s = z.string(),
  id = z.uuid(),
  hash = z.string().regex(/^[a-f0-9]{64}$/),
  number = z.number().finite(),
  positive = z.int().positive(),
  unit = number.min(0).max(1)
export const rect = z
  .object({ x: unit, y: unit, width: unit.positive(), height: unit.positive() })
  .refine((r) => r.x + r.width <= 1.0001 && r.y + r.height <= 1.0001)
export const reference = z.object({
  doc: id,
  hash,
  page: positive,
  region: s.optional(),
  boxes: z.array(rect).optional(),
})
export type Source = z.infer<typeof reference>
export const linkSchema = z.object({
  id,
  source: reference,
  quote: s,
  author: z.enum(['device', 'student', 'import']),
  kind: z.enum(['note', 'figure', 'table']),
  review: z.enum(['candidate', 'approved', 'rejected']),
  effect: z.enum(['yes', 'no', 'unknown']),
  word: s,
  old: s.optional(),
  replacement: s.optional(),
  updated: number,
})
export type Evidence = z.infer<typeof linkSchema>
export const optionSchema = z.object({ letter: s, text: s, links: z.array(linkSchema) })
export type Option = z.infer<typeof optionSchema>
const keySchema = z.object({ letter: s, authority: z.enum(['official', 'student']), time: number })
export const questionSchema = z.object({
  id,
  created: number,
  stem: s,
  options: z.array(optionSchema),
  kind: z.enum(['archive', 'personal', 'generated']),
  origin: reference.optional(),
  year: s,
  board: s,
  course: s,
  teacher: s,
  exam: s,
  num: s,
  sourceName: s,
  keys: z.array(keySchema),
  scope: z.array(id).optional(),
  figure: reference.optional(),
})
export type Question = z.infer<typeof questionSchema>
export const confidence = ['Biliyordum', 'Emin değildim', 'Salladım', 'Atla'] as const
export const attemptSchema = z.object({
  id,
  created: number,
  question: id.optional(),
  station: id.optional(),
  response: s,
  confidence: z.enum(confidence),
  source: reference.optional(),
  other: reference.optional(),
  chosen: s,
  expected: s,
  correct: z.boolean().nullable(),
  basis: s,
  duration: number,
  review: z.boolean(),
  exercise: s.optional(),
  labels: z.array(s).optional(),
})
export type Attempt = z.infer<typeof attemptSchema>
export const stationSchema = z.object({
  id,
  created: number,
  title: s,
  source: reference,
  labels: z.array(
    z.object({ id, box: rect, answer: s, aliases: z.array(s), verified: z.boolean() }),
  ),
  mode: z.enum(['type', 'point']),
  seconds: number,
  index: z.int().min(0),
  round: id,
  start: number,
  attempts: z.array(id),
  opened: z.array(s),
  done: z.boolean(),
})
export type Station = z.infer<typeof stationSchema>
export const segmentSchema = z
  .object({
    id,
    start: number.min(0),
    end: number.positive(),
    text: s,
    source: reference.optional(),
    manual: z.boolean(),
    weak: z.boolean(),
    important: z.boolean(),
  })
  .refine((x) => x.end > x.start)
export type Segment = z.infer<typeof segmentSchema>
export const audioSchema = z.object({
  id,
  doc: id,
  hash,
  name: s,
  size: positive,
  mime: s,
  duration: number.positive(),
  created: number,
  lang: s,
  cursor: number,
  segments: z.array(segmentSchema),
  store: z.enum(['chunks', 'opfs', 'missing']),
  method: z.enum(['subtitles', 'voice']),
})
export type Recording = z.infer<typeof audioSchema>
export const planSchema = z.object({
  id,
  budget: positive,
  breaks: z.int().nonnegative(),
  minutes: positive,
  deadline: number,
  exclude: z.array(s),
  pins: z.array(s),
  start: number,
  active: s,
  since: number.optional(),
  log: z.array(
    z.object({
      id: s,
      title: s,
      mins: number.min(0),
      state: z.enum(['done', 'skip', 'late']),
      at: number,
    }),
  ),
})
export type Plan = z.infer<typeof planSchema>
export const changeSchema = z.object({
  old: positive.optional(),
  next: positive.optional(),
  changes: z.array(s),
  confidence: number,
  approved: z.boolean(),
  before: reference.optional(),
  after: reference.optional(),
})
export const versionSchema = z.object({
  id,
  older: id,
  newer: id,
  created: number,
  changes: z.array(changeSchema),
})
export type Version = z.infer<typeof versionSchema>
export type Change = z.infer<typeof changeSchema>
export const pinSchema = z.object({ id, created: number, source: reference, text: s, from: s })
export type Pin = z.infer<typeof pinSchema>
export const studySchema = z.object({
  questions: z.array(questionSchema),
  attempts: z.array(attemptSchema),
  stations: z.array(stationSchema),
  recordings: z.array(audioSchema),
  plans: z.array(planSchema),
  versions: z.array(versionSchema),
  pins: z.array(pinSchema),
})
export const uid = () => crypto.randomUUID()
export const refOf = (b: Block): Source => ({
  doc: b.documentId,
  hash: b.versionHash,
  page: b.pageNumber,
  region: b.evidenceId,
  boxes: b.rects,
})
export const pageRef = (n: Note, page: number, boxes?: Box[]): Source => ({
  doc: n.id,
  hash: n.hash,
  page,
  boxes,
})
export const hasSource = (ref: Source, notes: Note[]) =>
  notes.some(
    (n) => n.id === ref.doc && n.hash === ref.hash && n.total >= ref.page && n.store !== 'missing',
  )
export const emptyMeta = {
  year: '',
  board: '',
  course: '',
  teacher: '',
  exam: '',
  num: '',
  sourceName: '',
}
export const decisionLabels = {
  yes: 'Destekleniyor',
  no: 'Çürütülüyor',
  unknown: 'Kanıt yetersiz',
  conflict: 'Kaynaklar çelişiyor',
}
export function outcome(option: Option) {
  const effects = new Set(
    option.links
      .filter((link) => link.review !== 'rejected' && link.quote)
      .map((link) => link.effect),
  )
  if (effects.has('yes') && effects.has('no')) return 'conflict'
  if (effects.has('yes')) return 'yes'
  if (effects.has('no')) return 'no'
  return 'unknown'
}

export function againstStem(question: Question, option: Option) {
  const result = outcome(option)
  if (result === 'unknown' || result === 'conflict') return null
  const stem = normalize(question.stem)
  if (!/\b(hangi\w*|dogru\w*|yanlis\w*|degil\w*|beklenme\w*)\b/.test(stem)) return null

  // “İlk” veya “en sık” gibi bir koşul, şıkkı destekleyen ya da çürüten alıntıda da geçmeli.
  const qualifier = stem.match(/\b(en sik|en az|ilk|en cok|en fazla|en yaygin)\b/)?.[0]
  if (qualifier) {
    const hasQualifier = option.links.some(
      (link) =>
        link.review !== 'rejected' &&
        link.effect === result &&
        (' ' + normalize(link.quote) + ' ').includes(' ' + qualifier + ' '),
    )
    if (!hasQualifier) return null
  }

  const negative = /\b(yanlis\w*|degil\w*|beklenme\w*|gorulme\w*|olamaz|yoktur|bulunma\w*)\b/.test(
    stem,
  )
  return result === (negative ? 'no' : 'yes')
}

export function resolution(q: Question) {
  const relations = q.options.map((o) => againstStem(q, o))
  const certain =
    !!q.stem.trim() &&
    q.options.length >= 2 &&
    !relations.includes(null) &&
    relations.filter(Boolean).length === 1
  const answer = certain ? q.options[relations.indexOf(true)]?.letter : ''
  const key = q.keys.at(-1)?.letter ? q.keys.at(-1) : undefined
  const index = q.options.findIndex((o) => o.letter === key?.letter)
  const conflict =
    !!(key && (index < 0 || relations[index] === false || (answer && key.letter !== answer))) ||
    q.options.some((o) => outcome(o) === 'conflict')
  return { key, answer, conflict, graded: conflict ? '' : key?.letter || answer }
}
export const mainLink = (o?: Option) =>
  o?.links.find((l) => l.review === 'approved') ?? o?.links.find((l) => l.review === 'candidate')
export function eventId(q: Question) {
  return JSON.stringify([
    q.year.trim(),
    q.exam.trim().normalize('NFC').toLocaleLowerCase('tr'),
    q.num.trim(),
  ])
}
export function events(
  questions: Question[],
  ref?: Source,
  review: 'approved' | 'candidate' | 'rejected' = 'approved',
) {
  const map = new Map<string, Question>()
  for (const q of questions)
    if (
      q.kind === 'archive' &&
      q.options.some((o) =>
        o.links.some(
          (l) =>
            l.review === review &&
            (!ref ||
              (l.source.hash === ref.hash &&
                l.source.doc === ref.doc &&
                l.source.page === ref.page)),
        ),
      )
    )
      map.set(eventId(q), q)
  return [...map.values()]
}
export function liveQuestion(q: Question, notes: Note[]): Question {
  return {
    ...q,
    options: q.options.map((o) => ({
      ...o,
      links: o.links.filter((l) => hasSource(l.source, notes)),
    })),
  }
}
