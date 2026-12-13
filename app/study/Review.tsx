import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '@/lib/storage'
import { concepts, resolveAttempt, summary } from '@/lib/attempts'
import { liveQuestion, type Source, type Attempt, type Evidence } from '@/lib/study'
import { check } from '@/lib/questions'
import { Citation, Heading, useDesk, useSource } from './Desk'
import { QuickDrill } from './Questions'

export function useHistory() {
  const { notes } = useDesk()
  const storedQuestions = useLiveQuery(() => db.questions.toArray()) ?? []
  const questions = storedQuestions.map((q) => liveQuestion(q, notes))
  const attempts = (
    useLiveQuery(() => db.attempts.orderBy('created').reverse().toArray()) ?? []
  ).map((t) => resolveAttempt(t, questions))
  const saved = useLiveQuery(() => db.saved.toArray()) ?? []
  return { questions, attempts, saved }
}
function Concept({
  label,
  source,
  startDrill,
}: {
  label: string
  source: Source
  startDrill: (e: Evidence) => void
}) {
  const { block } = useSource(source)
  const { openTool } = useDesk()
  return (
    <div className="stack">
      <h3>{label}</h3>
      <Citation source={source} />
      {block?.text && (
        <>
          <p>{block.text}</p>
          {block.text.trim().split(/\s+/).length > 1 && (
            <button className="outline" onClick={() => startDrill(check(block.text, block))}>
              Boşluğu tamamla
            </button>
          )}
        </>
      )}
      <button onClick={() => openTool({ name: 'practice', source })}>Bu sayfayla pratik yap</button>
    </div>
  )
}
function Comparison({ attempt }: { attempt: Attempt }) {
  const [labels, setLabels] = useState(concepts(attempt))
  const [drillEvidence, setDrillEvidence] = useState<Evidence>()
  const { notify, openTool } = useDesk()
  return (
    <article className="vPanel stack">
      {attempt.exercise && <p>Üretilmiş alıştırma · {attempt.exercise}</p>}
      <small>
        {new Date(attempt.created).toLocaleString('tr')} · {attempt.basis} · {attempt.confidence} ·{' '}
        {Math.round(attempt.duration / 1000)} sn
      </small>
      <div className="pair">
        {[attempt.source, attempt.other].map((s, i) => (
          <div className="stack" key={i}>
            <label>
              {i ? 'Beklenen kavram' : 'İşaretlediğim kavram'}
              <input
                value={labels[i] ?? ''}
                onChange={(t) => setLabels(labels.map((v, j) => (i === j ? t.target.value : v)))}
              />
            </label>
            {s ? (
              <Concept
                label={i ? 'Dayanak' : 'Yanıtın kaynağı'}
                source={s}
                startDrill={setDrillEvidence}
              />
            ) : (
              <p>Bu taraf için doğrulanabilir kesit yok.</p>
            )}
          </div>
        ))}
      </div>
      <div className="row wrap">
        <button
          className="primary"
          onClick={async () => {
            await db.attempts.update(attempt.id, { labels })
            notify('Kavramlar güncellendi.')
          }}
        >
          Eşleştirmeyi kaydet
        </button>
        {attempt.question && (
          <button
            className="outline"
            onClick={() => openTool({ name: 'question', id: attempt.question })}
          >
            Soruyu incele
          </button>
        )}
        {attempt.station &&
          attempt.correct === null &&
          [true, false].map((correct) => (
            <button
              key={String(correct)}
              onClick={() =>
                db.attempts.update(attempt.id, {
                  correct,
                  basis: 'Öğrenci kontrolü',
                  review: !correct,
                })
              }
            >
              {correct ? 'Doğru kabul et' : 'Yanlış kabul et'}
            </button>
          ))}
        <button
          className="danger"
          onClick={() => {
            if (confirm('Bu deneme silinsin mi?')) void db.attempts.delete(attempt.id)
          }}
        >
          Denemeyi sil
        </button>
      </div>
      {drillEvidence && (
        <QuickDrill evidence={drillEvidence} close={() => setDrillEvidence(undefined)} />
      )}
    </article>
  )
}
export function Review() {
  const { attempts, saved } = useHistory()
  const { openTool } = useDesk()
  const stats = summary(attempts)
  const [filterIndex, setFilterIndex] = useState(0)
  const [expandedAttemptId, setExpandedAttemptId] = useState('')
  const [displayLimit, setDisplayLimit] = useState(20)
  const groups = [
    { label: 'Tümü', items: attempts },
    { label: 'Emindim ama yanıldım', items: stats.confident },
    { label: 'Doğru ama kararsızdım', items: stats.uncertain },
    { label: 'Tekrar karıştırdım', items: stats.repeated.flat() },
    { label: 'Puanlanamadı', items: attempts.filter((a) => a.correct === null) },
    { label: 'Tekrara eklenenler', items: attempts.filter((a) => a.review) },
  ]
  const visibleAttempts = groups[filterIndex].items
  return (
    <>
      <Heading title="Karıştırma haritası">
        <button className="primary" onClick={() => openTool({ name: 'plan' })}>
          Final planı
        </button>
      </Heading>
      <div className="vGrid">
        <div className="vPanel">
          <small>Hata oranı</small>
          <div className="stat">
            {stats.errors.length}/{stats.graded.length} hata
          </div>
          {stats.graded.length > 0 && (
            <small>%{Math.round((100 * stats.errors.length) / stats.graded.length)}</small>
          )}
        </div>
        <div className="vPanel">
          <small>Tahminle doğru</small>
          <div className="stat">{stats.guessed.length}</div>
        </div>
        <div className="vPanel">
          <small>Tekrar karıştırdığım kavram çiftleri</small>
          <div className="stat">{stats.repeated.length}</div>
        </div>
      </div>
      <p>
        {saved.length > 0 && `Yanlışlarım listende ${saved.length} kayıt var. `}
        Puanlanamayan sorular hata oranına katılmaz. Bir yanıtı açarak iki kavramı yan yana
        inceleyebilirsin.
      </p>
      <div className="switches">
        {groups.map(({ label, items }, i) => (
          <button
            key={label}
            aria-pressed={filterIndex === i}
            onClick={() => {
              setFilterIndex(i)
              setDisplayLimit(20)
              setExpandedAttemptId('')
            }}
          >
            {label} · {items.length}
          </button>
        ))}
      </div>
      {!visibleAttempts.length && (
        <p>
          {attempts.length
            ? 'Bu filtreye uyan yanıt yok.'
            : 'İlk yanıtını Şık Otopsisi veya Pratik sınav ekranında kaydet.'}
        </p>
      )}
      {visibleAttempts.slice(0, displayLimit).map((attempt) => (
        <div className="stack" key={attempt.id}>
          <button
            className="vList"
            aria-expanded={expandedAttemptId === attempt.id}
            onClick={() => setExpandedAttemptId(expandedAttemptId === attempt.id ? '' : attempt.id)}
          >
            <span>
              <small>
                {attempt.confidence} · {attempt.basis}
              </small>
              {concepts(attempt).filter(Boolean).join(' ↔ ')}
            </span>
            <span className="pill">
              {attempt.correct === null ? 'Belirsiz' : attempt.correct ? 'Doğru' : 'Yanlış'}
            </span>
          </button>
          {expandedAttemptId === attempt.id && (
            <Comparison key={attempt.expected} attempt={attempt} />
          )}
        </div>
      ))}
      {visibleAttempts.length > displayLimit && (
        <button onClick={() => setDisplayLimit(displayLimit + 20)}>Daha fazla</button>
      )}
    </>
  )
}
