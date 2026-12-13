import test from 'node:test'
import assert from 'node:assert/strict'
import {
  againstStem,
  events,
  liveQuestion,
  outcome,
  resolution,
  uid,
  type Plan,
} from '../lib/study'
import { newQuestion, check, parseQuestion, cloze } from '../lib/questions'
import { attempt, summary, resolveAttempt } from '../lib/attempts'
import { topics, schedule } from '../lib/planner'
import { type Block, type Note } from '../lib/types'
const n = {
  id: uid(),
  name: 'Ders',
  hash: 'a'.repeat(64),
  ready: 1850,
  total: 1850,
  store: 'opfs',
  failures: {},
} as Note
const block = (text: string) =>
  ({
    text,
    evidenceId: uid(),
    versionHash: n.hash,
    documentId: n.id,
    confidence: null,
    rects: [],
    pageNumber: 1,
  }) as unknown as Block
function exam() {
  const q = newQuestion(
    'Hangisi yanlıştır?\nA) Mor halkalar görülür.\nB) Yeşil kareler bulunmaz.',
    'archive',
  )
  q.year = '2025'
  q.exam = 'Sınav'
  q.num = '1'
  for (const o of q.options)
    o.links = [
      { ...check(o.text, block(o.text.replace('bulunmaz', 'bulunur'))), review: 'approved' },
    ]
  return q
}
test('Olumsuz kök, sıralama, eksik kanıt, çelişki ve destekli düzeltme', () => {
  const q = exam(),
    o = q.options[1]
  assert.equal(outcome(o), 'no')
  assert.equal(againstStem(q, o), true)
  assert.equal(resolution(q).graded, 'B')
  assert.equal(cloze(o.links[0]).answer, 'bulunur')
  q.stem = 'Hangisi doğrudur?'
  assert.equal(outcome(o), 'no')
  assert.equal(againstStem(q, o), false)
  assert.equal(resolution(q).graded, 'A')
  q.stem = 'En sık hangisi görülür?'
  assert.equal(resolution(q).graded, '')
  q.stem = 'Hangisi doğrudur?'
  o.links[0].review = 'rejected'
  assert.equal(resolution(q).graded, '')
  assert.throws(() => cloze(o.links[0]))
  o.links[0].review = 'candidate'
  o.links.push(check(o.text, block(o.text)))
  assert.equal(outcome(o), 'conflict')
  assert.equal(resolution(q).graded, '')
  assert.equal(resolution(liveQuestion(q, [])).graded, '')
  const r = parseQuestion('I. Bir\nII. İki\nIII. Üç\nHangisi?\nA) Tek satır\ndevamı\nC) Diğer')
  assert.ok(r.stem.includes('III.'))
  assert.equal(r.options.length, 2)
  assert.equal(r.options[1].letter, 'C')
})
test('Sınav tekilleştirme, ret, yıl ve üretilmiş soru', () => {
  const q = exam(),
    copy = { ...q, id: uid() },
    next = { ...q, id: uid(), year: '2026' }
  assert.equal(events([q, copy, next, { ...q, kind: 'generated', year: '2000' }]).length, 2)
  assert.equal(events([{ ...q, kind: 'generated' }]).length, 0)
  for (const o of q.options) o.links[0].review = 'rejected'
  assert.equal(events([q]).length, 0)
})
test('Dört puanlı, bir belirsiz, düzeltme, silme ve tahmin', () => {
  const q = exam(),
    r = exam()
  r.options[1].links = []
  const attempts = [
    attempt(q, 'A', 'Biliyordum', 0),
    attempt(q, 'B', 'Salladım', 0),
    attempt(q, 'B', 'Atla', 0),
    attempt(q, 'B', 'Biliyordum', 0),
    attempt(r, 'B', 'Atla', 0),
  ]
  const s = summary(attempts)
  assert.deepEqual(
    [s.errors.length, s.graded.length, s.guessed.length, s.confident.length, s.repeated.length],
    [1, 4, 1, 1, 0],
  )
  assert.equal(summary(attempts.slice(1)).errors.length, 0)
  q.keys.push({ letter: 'A', authority: 'student', time: 1 })
  assert.equal(summary(attempts.map((a) => resolveAttempt(a, [q, r]))).graded.length, 0)
})
test('1850 sayfa, 360 dk, 30 mola, 20 gecikme, sabit çakışması', () => {
  const p: Plan = {
    id: uid(),
    budget: 360,
    breaks: 30,
    minutes: 10,
    deadline: 360 * 60000,
    exclude: [],
    pins: [],
    start: 0,
    active: '',
    log: [],
  }
  const tasks = topics([n], [], [], [], [], [], 10, 0),
    s = schedule(p, tasks, 0)
  assert.equal(tasks.length, 1850)
  assert.equal(s.work, 330)
  assert.equal(s.rest, 30)
  assert.equal(s.end, p.deadline)
  p.log.push({ id: s.timeline[0].id, title: 'İlk', mins: 30, state: 'late', at: 30 * 60000 })
  const after = schedule(p, tasks, 30 * 60000)
  assert.equal(after.work, 300)
  assert.equal(after.end, p.deadline)
  p.pins = tasks.slice(1, 40).map((t) => t.id)
  assert.equal(schedule(p, tasks, 30 * 60000).conflict.length, 9)
  assert.throws(() => schedule({ ...p, budget: 29 }, tasks, 0))
})

test('Birebir eşleşmede son sözcük, değişen ifade olarak işaretlenmez', () => {
  const text = 'Koruda beş mor yıldız görülür.'
  const match = check(text, block(text))
  assert.equal(match.effect, 'yes')
  assert.equal(match.word, '')
  const opposite = check('Koruda beş mor yıldız görülmez.', block(text))
  assert.equal(opposite.word, 'görülmez')
  assert.equal(opposite.replacement, 'görülür')
})

test('Sıralama sorusunda “ilkbahar” kelimesi “ilk” için kanıt sayılmaz', () => {
  const q = exam()
  q.stem = 'İlk hangisi görülür?'
  for (const option of q.options) {
    const [link] = option.links
    link.quote = 'İlkbahar için ' + link.quote
    assert.equal(againstStem(q, option), null)
    link.quote = 'İlk örnek ' + link.quote
    assert.equal(againstStem(q, option), link.effect === 'yes')
  }
})
