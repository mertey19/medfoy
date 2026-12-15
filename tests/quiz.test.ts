import assert from 'node:assert/strict'
import { test } from 'node:test'
import { regions } from '../lib/regions'
import { candidatesForPage, verifyFragment } from '../lib/quiz-source'
import { validCount, grade, questionView, masked, type QuizQuestion } from '../lib/quiz'
import type { Note } from '../lib/types'

const note = { id: 'ders', hash: 'v1', store: 'opfs', failures: {} } as Note
function slide(lines: string[]) {
  return regions(
    note,
    1,
    { width: 800, height: 600, rotation: 0 },
    lines.map((text, i) => ({
      text,
      r: { x: 0.1, y: 0.3 + i * 0.04, width: 0.7, height: 0.03 },
    })),
  )
}
const sentence = 'Pusula, denizcilerin yön tayininde kullandığı manyetik araçtır.'

test('Sınav uzunluğu pozitif tam sayı olmalı', () => {
  for (const n of [1, 5, 13, 50]) assert.ok(validCount(n))
  for (const n of [0, NaN, Infinity, 51, 1.3, -9]) assert.ok(!validCount(n))
})

test('Yan yana sütun, kirli OCR, eski sürüm, iletişim bilgisi ve sınav sayfaları elenir', () => {
  const page = slide([sentence])
  assert.ok(candidatesForPage(note, page).length)
  for (const n of [
    { ...note, exam: true },
    { ...note, hash: 'yeni' },
    { ...note, failures: { 1: 'Eksik' } },
  ])
    assert.deepEqual(candidatesForPage(n, page), [])
  for (const lines of [
    [sentence, 'A) Ev', 'B) Yelken', 'C) Pusula'],
    ['Çıkmış sorular', sentence],
    ['Laboratuvar ile iletişim için kullanilan adres test@example.com.'],
    ['Gökyüzünde görülen cisimler büyü8me ile incelenir.'],
  ])
    assert.deepEqual(candidatesForPage(note, slide(lines)), [])
  page.blocks[0].confidence = 49
  assert.deepEqual(candidatesForPage(note, page), [])
  const different = slide(['Mermer kadran üzerinde', 'gölge çizgileri bulunur.'])
  different.blocks[1].rects[0].x = 0.54
  assert.deepEqual(candidatesForPage(note, different), [])
})

test('Sınavda satır devamı kaynaktan doğrulanır, metin değiştiğinde reddedilir', () => {
  const page = slide(['Pusula, denizcilerin yön tayininde', 'kullandığı manyetik araçtır.'])
  const [fragment] = candidatesForPage(note, page)
  assert.equal(fragment.quote, sentence)
  assert.equal(fragment.ids.length, 2)
  assert.equal(verifyFragment(note, page, fragment), true)
  page.blocks[1].text = 'Değişti.'
  assert.equal(verifyFragment(note, page, fragment), false)
})

test('Sıfat tek başına cevap olmaz ve bağlı cümleler özgün biçimini korur', () => {
  const line = 'Manyetik pusula, kuzeyi gösterir fakat yönü dış etkilerle değişebilir.'
  const [passage] = candidatesForPage(note, slide([line]))
  assert.ok(passage.terms.some((t) => t.text === 'Manyetik pusula'))
  assert.ok(!passage.terms.some((t) => t.text === 'Manyetik'))
  const choice = { ...passage, text: 'Manyetik pusula', offset: 0 }
  const view = questionView({ choices: [choice], correct: 0, reverse: false })
  assert.equal(view.body, masked(choice))
  const compound = { ...choice, text: 'Pusula', quote: 'Pusula ibresi manyetik alana duyarlıdır.' }
  assert.equal(
    questionView({ choices: [compound], correct: 0, reverse: false }).body,
    masked(compound),
  )
  assert.deepEqual(
    candidatesForPage(note, slide(['Pusula farklı yönlerde sapma gösterir ve 1.'])),
    [],
  )
})

test('Doğru yanıt yalnızca kaynakta seçilen aralıktan gelir. Sınav puanı ve tekrar listesi ayrıdır', () => {
  const choice = { page: 1, quote: sentence, ids: ['ders.1.0'], text: 'Pusula', offset: 0 }
  const question: QuizQuestion = { choices: [choice], correct: 0, reverse: false }
  assert.equal(masked(choice).replace('____', choice.text), sentence)
  assert.equal(
    questionView(question).body,
    'Aşağıdakilerden hangisi denizcilerin yön tayininde kullandığı manyetik araçtır?',
  )
  assert.equal(questionView({ ...question, reverse: true }).body, choice.text)
  const result = grade([question, question, question], [null, 0, 2])
  assert.deepEqual([result.blank, result.correct, result.wrong, result.retry.length], [1, 1, 1, 2])
})
