import { uid, type Question, type Attempt, mainLink, resolution, type Source } from './study'
export function attempt(
  q: Question,
  choice: string,
  confidence: Attempt['confidence'],
  start: number,
  id = uid(),
): Attempt {
  const r = resolution(q)
  const by = (letter: string) => q.options.find((o) => o.letter === letter)
  const opt = by(choice),
    target = by(r.graded)
  return {
    id,
    created: Date.now(),
    question: q.id,
    response: choice,
    chosen: opt?.text ?? choice,
    expected: target?.text ?? '',
    confidence,
    correct: r.graded ? r.graded === choice : null,
    basis: r.conflict
      ? 'Anahtar ve notlar çelişiyor'
      : r.key?.authority === 'official'
        ? 'Doğrulanmış anahtar'
        : r.key
          ? 'Öğrenci anahtarı'
          : r.answer
            ? 'Ders notu'
            : 'Puanlanamadı',
    duration: Math.max(0, Date.now() - start),
    source: mainLink(opt)?.source,
    other: mainLink(target)?.source,
    review: confidence === 'Emin değildim' || confidence === 'Salladım' || choice !== r.graded,
  }
}
export function resolveAttempt(a: Attempt, qs: Question[]) {
  if (!a.question) return a
  const q = qs.find((t) => t.id === a.question)
  if (!q) return { ...a, correct: null }
  const fresh = attempt(q, a.response, a.confidence, a.created, a.id)
  return {
    ...a,
    correct: fresh.correct,
    expected: fresh.expected,
    basis: fresh.basis,
    other: fresh.other ?? a.other,
  }
}
export const concepts = (a: Attempt) => a.labels ?? [a.chosen, a.expected]
export function summary(attempts: Attempt[]) {
  const graded = attempts.filter((a) => a.correct !== null),
    errors = graded.filter((a) => !a.correct)
  const groups = new Map<string, Attempt[]>()
  for (const a of errors) {
    const key = JSON.stringify(
      concepts(a)
        .map((s) => s.trim().toLocaleLowerCase('tr'))
        .sort(),
    )
    groups.set(key, [...(groups.get(key) ?? []), a])
  }
  return {
    graded,
    errors,
    confident: errors.filter((a) => a.confidence === 'Biliyordum'),
    uncertain: graded.filter(
      (a) => a.correct && (a.confidence === 'Salladım' || a.confidence === 'Emin değildim'),
    ),
    guessed: graded.filter((a) => a.correct && a.confidence === 'Salladım'),
    repeated: [...groups.values()].filter((v) => v.length > 1),
  }
}
export function selfCheck(
  source: Source,
  chosen: string,
  expected: string,
  correct: boolean | null,
  confidence: Attempt['confidence'],
  start: number,
  id: string,
  station?: string,
): Attempt {
  return {
    id,
    station,
    created: Date.now(),
    response: chosen,
    chosen,
    expected,
    confidence,
    correct,
    source,
    other: source,
    basis: station ? 'Onaylanan istasyon' : 'Ders notundan alıştırma',
    duration: Math.max(0, Date.now() - start),
    review: correct !== true || confidence === 'Emin değildim' || confidence === 'Salladım',
  }
}
