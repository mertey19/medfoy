import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  FileUp,
  LoaderCircle,
  LockKeyhole,
  RotateCcw,
  X,
} from 'lucide-react'
import { db } from '@/lib/database'
import { addNote, enqueue } from '@/lib/ingest'
import { clearModel, models, warmQuizWorker } from '@/lib/models'
import { errorText, pageKey, type Note } from '@/lib/types'
import { grade, maxQuestions, questionView, validCount } from '@/lib/quiz'
import { verifyFragment } from '@/lib/quiz-source'
import {
  matchesSession,
  newSession,
  prepareQuiz,
  questionSource,
  saveSession,
  sessionKey,
  type FeedbackTiming,
  type QuizSession,
} from '@/lib/quiz-session'
import { DocSelect, Heading, useDesk, type Screen } from './Desk'
import styles from './Quiz.module.css'

function watchOfflineSetup(update: () => void) {
  navigator.serviceWorker?.addEventListener('controllerchange', update)
  window.addEventListener('online', update)
  window.addEventListener('offline', update)
  return () => {
    navigator.serviceWorker?.removeEventListener('controllerchange', update)
    window.removeEventListener('online', update)
    window.removeEventListener('offline', update)
  }
}

function offlineStatus() {
  if (navigator.serviceWorker?.controller) return 'Çevrimdışı bileşenler hazır.'
  if (!navigator.serviceWorker) return 'Bu tarayıcıda çevrimdışı kurulum desteklenmiyor.'
  return navigator.onLine
    ? 'Çevrimdışı kurulum bitene kadar bağlantını açık tut.'
    : 'Çevrimdışı kurulumu tamamlamak için internete bağlan.'
}

export function Quiz({ screen }: { screen: Screen }) {
  const { notes, notify } = useDesk()
  const [selected, setSelected] = useState(screen.source?.doc ?? screen.id ?? notes[0]?.id)
  const [count, setCount] = useState('10')
  const [feedback, setFeedback] = useState<FeedbackTiming>('immediate')
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const [session, setSession] = useState<QuizSession>()
  const input = useRef<HTMLInputElement>(null)
  const task = useRef<AbortController | undefined>(undefined)
  const current = notes.find((n) => n.id === selected) ?? notes[0]
  const active = notes.find((n) => n.id === session?.doc)
  const cached = useLiveQuery(
    async () =>
      current
        ? ((await db.jobs.get(sessionKey(current.id)))?.value as QuizSession | undefined)
        : undefined,
    [current?.id],
  )
  const model = useLiveQuery(
    async () =>
      (await db.prefs.get('text')) ? 'search' : (await db.prefs.get('quiz-model')) ? 'quiz' : 'new',
    [],
  )
  const valid = validCount(Number(count))
  const availability = useSyncExternalStore(watchOfflineSetup, offlineStatus, () => '')
  useEffect(() => {
    if (session?.id && !session.done && model && model !== 'new') void warmQuizWorker()
  }, [session?.id, session?.done, model])
  useEffect(() => () => task.current?.abort(), [])
  function fail(e: unknown) {
    setError(errorText(e))
  }
  async function start(file?: File) {
    if (!valid || task.current || (!current && !file)) return
    const request = new AbortController()
    const { signal } = request
    task.current = request
    setError('')
    setProgress('Belge kontrol ediliyor…')
    try {
      let note = file ? await addNote(file, undefined, { reuseLesson: true }) : current!
      signal.throwIfAborted()
      setSelected(note.id)
      if (note.state === 'paused') {
        await enqueue(note)
        note = { ...note, state: 'indexing' }
      }
      while (note.state === 'indexing') {
        signal.throwIfAborted()
        setProgress(
          note.total
            ? 'Slayt taranıyor · ' + note.ready + ' / ' + note.total + ' sayfa'
            : 'Slayt açılıyor…',
        )
        await new Promise((resolve) => setTimeout(resolve, 450))
        const next = await db.notes.get(note.id)
        if (!next || next.hash !== note.hash) throw Error('Belge değişti. Yeniden seç.')
        note = next
      }
      signal.throwIfAborted()
      if (note.state !== 'ready')
        throw Error(note.error || 'Tarama bitmedi. Kütüphaneden taramayı tamamla.')
      const result = await prepareQuiz(
        note,
        Number(count),
        feedback,
        (message) => {
          if (!signal.aborted) setProgress(message)
        },
        signal,
      )
      if (!signal.aborted) setSession(result)
    } catch (e) {
      if (!signal.aborted) fail(e)
    } finally {
      if (task.current === request) {
        task.current = undefined
        setProgress('')
      }
    }
  }
  if (session)
    return (
      <>
        <Heading title={session.done ? 'Sınav sonucu' : 'Çoktan seçmeli sınav'}>
          <button className="outline" onClick={() => setSession(undefined)}>
            Sınavlarım
          </button>
        </Heading>
        {active && matchesSession(active, session) ? (
          <Round key={session.id} note={active} session={session} update={setSession} />
        ) : (
          <section className="vPanel stack">
            <p role="alert">Sınavın kaynağı değişti. Güncel nottan yeni bir sınav hazırla.</p>
            <button className="outline" onClick={() => setSession(undefined)}>
              Not seç
            </button>
          </section>
        )}
      </>
    )
  const previous = cached && matchesSession(current, cached) ? cached : undefined
  return (
    <>
      <Heading title="Sınav oluştur" />
      {progress ? (
        <section className={'vPanel ' + styles.busy}>
          <LoaderCircle className="spin" />
          <h2>Sınavın hazırlanıyor</h2>
          <p role="status">{progress}</p>
          <small>İşlem cihazında sürüyor. Bu ekranı açık tut.</small>
          <button
            className="outline"
            onClick={() => {
              task.current?.abort()
              task.current = undefined
              setProgress('')
            }}
          >
            Sınav hazırlığını iptal et
          </button>
        </section>
      ) : (
        <>
          {previous && (
            <section className={'vPanel ' + styles.saved}>
              <div>
                <strong>{previous.done ? 'Son sınavın' : 'Yarım kalan sınavın'}</strong>
                <small>
                  {current.name} · {previous.answers.filter((a) => a !== null).length} /{' '}
                  {previous.questions.length} yanıt
                  {!previous.done &&
                    (previous.feedback === 'immediate'
                      ? ' · Anında geri bildirim'
                      : ' · Cevaplar sınav sonunda')}
                </small>
              </div>
              <button
                className="outline"
                onClick={() => {
                  setError('')
                  setSession(previous)
                }}
              >
                {previous.done ? 'Sonucu aç' : 'Sınava devam et'} <ChevronRight />
              </button>
            </section>
          )}
          <section className={'vPanel ' + styles.setup}>
            <div>
              <h2>Slayttan çoktan seçmeli sınav</h2>
              <p>MiniLM, notundaki cümlelerden dört seçenekli sorular hazırlar.</p>
            </div>
            <div>
              <label htmlFor="quiz-count">Soru sayısı</label>
              <div className={styles.counts}>
                {[5, 10, 20, 30].map((n) => (
                  <button
                    key={n}
                    aria-pressed={Number(count) === n}
                    onClick={() => setCount(String(n))}
                  >
                    {n}
                  </button>
                ))}
                <input
                  type="number"
                  inputMode="numeric"
                  id="quiz-count"
                  min={1}
                  max={maxQuestions}
                  value={count}
                  onChange={(e) => setCount(e.target.value)}
                  aria-invalid={!valid}
                />
              </div>
              <small>
                {valid
                  ? '1–50 arasında bir sayı yazabilirsin. Kaynak yetersizse daha az soru hazırlanır.'
                  : '1 ile 50 arasında bir tam sayı gir.'}
              </small>
            </div>
            <fieldset className={styles.feedback}>
              <legend>Doğru cevaplar</legend>
              <div>
                <label className="row">
                  <input
                    type="radio"
                    name="feedback"
                    checked={feedback === 'immediate'}
                    onChange={() => setFeedback('immediate')}
                  />
                  Hemen göster
                </label>
                <label className="row">
                  <input
                    type="radio"
                    name="feedback"
                    checked={feedback === 'end'}
                    onChange={() => setFeedback('end')}
                  />
                  Sınav sonunda
                </label>
              </div>
              <small>
                {feedback === 'immediate'
                  ? 'İlk seçimin kilitlenir. Doğru şıkkı ve slayttaki kaynağını hemen görürsün.'
                  : 'Sınavı bitirene kadar yanıtlarını değiştirebilir veya geri alabilirsin.'}
              </small>
            </fieldset>
            <div className={styles.info}>
              <LockKeyhole />
              <div>
                <strong>Ücretsiz · Bu cihazda</strong>
                <small>
                  {model === 'new'
                    ? 'İlk sınav için Hugging Face üzerinden yaklaşık ' +
                      models.text.size +
                      ' MB model indirilir. '
                    : ''}
                  Notun ve yanıtların cihazında kalır. Her not için son sınav saklanır.
                </small>
                {model && model !== 'new' && <small role="status">{availability}</small>}
                {model === 'quiz' && (
                  <button
                    onClick={async () => {
                      try {
                        await clearModel('text')
                        notify('Sınav modeli kaldırıldı.')
                      } catch (e) {
                        fail(e)
                      }
                    }}
                  >
                    Modeli kaldır
                  </button>
                )}
              </div>
            </div>
            {notes.length > 0 && (
              <>
                <DocSelect
                  notes={notes}
                  id={current.id}
                  change={(n) => {
                    setSelected(n.id)
                    setError('')
                  }}
                />
                <button
                  className="primary"
                  disabled={
                    !valid || !model || current.store === 'missing' || current.state === 'error'
                  }
                  onClick={() => void start()}
                >
                  {model === 'new' ? 'Modeli indir ve sınavı hazırla' : 'Sınavı hazırla'}
                </button>
                {current.state === 'error' && (
                  <small>Seçtiğin dosya açılamadı. Başka bir not seç.</small>
                )}
                {previous && !previous.done && (
                  <small>Yeni sınav hazır olduğunda bu nottaki yarım sınavın yerini alır.</small>
                )}
              </>
            )}
            <input
              type="file"
              accept="application/pdf,.pdf"
              hidden
              ref={input}
              aria-label="Sınav için slayt"
              onChange={(event) => {
                const file = event.target.files?.[0]
                event.target.value = ''
                if (file) void start(file)
              }}
            />
            <button
              className={notes.length ? 'outline' : 'primary'}
              disabled={!valid || !model}
              onClick={() => input.current?.click()}
            >
              <FileUp />
              Yeni slayt yükle ve başlat
            </button>
            <small>
              PDF’yi seçince kütüphanene eklenir. Tarama bitince sınav otomatik hazırlanır.
            </small>
            {error && (
              <p role="alert" className={styles.error}>
                {error}
              </p>
            )}
          </section>
        </>
      )}
    </>
  )
}

function Round({
  note,
  session,
  update,
}: {
  note: Note
  session: QuizSession
  update: (value: QuizSession) => void
}) {
  const { openReader, notify } = useDesk()
  const [saving, setSaving] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [review, setReview] = useState(0)
  const { questions, answers, done, requested, feedback = 'end' } = session
  const i = done ? review : session.current
  const q = questions[i]
  const instant = feedback === 'immediate'
  const revealed = done || (instant && answers[i] !== null)
  const key = q.choices[q.correct]
  const view = questionView(q)
  const score = grade(questions, answers)
  const top = useRef<HTMLDivElement>(null)
  const verdict = useRef<HTMLDivElement>(null)
  function scroll() {
    requestAnimationFrame(() => top.current?.scrollIntoView({ block: 'nearest' }))
  }
  async function commit(next: QuizSession, create = false) {
    if (saving) return
    setSaving(true)
    try {
      await saveSession(next, create)
      setConfirm(false)
      update(next)
      if (next.done || next.current !== session.current || create) scroll()
      else if (instant)
        requestAnimationFrame(() => verdict.current?.scrollIntoView({ block: 'nearest' }))
    } catch (e) {
      notify(errorText(e))
    } finally {
      setSaving(false)
    }
  }
  function goTo(index: number) {
    if (done) {
      setReview(index)
      scroll()
    } else void commit({ ...session, current: index })
  }
  async function show() {
    const page = await db.pages.get(pageKey(note.id, key.page))
    if (!page || !verifyFragment(note, page, key)) {
      notify('Kaynak metin değişti. Yeni bir sınav hazırla.')
      return
    }
    openReader({ id: note.id, hash: note.hash, page: key.page, block: questionSource(page, q) })
  }
  return (
    <div className={styles.round}>
      <div ref={top} className={styles.top}>
        {requested > questions.length && (
          <p role="status">
            Seçtiğin {requested} sorudan {questions.length} tanesi için yeterli kaynak bulundu.
          </p>
        )}
        {done && (
          <section className={'vPanel ' + styles.summary}>
            <div>
              <b>
                {score.correct} / {questions.length}
              </b>
              <span>Doğru</span>
            </div>
            <div>
              <b>{score.wrong}</b>
              <span>Yanlış</span>
            </div>
            <div>
              <b>{score.blank}</b>
              <span>Boş</span>
            </div>
            {score.retry.length > 0 && (
              <button
                className="outline"
                disabled={saving}
                onClick={() =>
                  void commit(newSession(note, score.retry, score.retry.length, feedback), true)
                }
              >
                <RotateCcw /> Yanlış ve boşları çöz
              </button>
            )}
          </section>
        )}
        <small>{note.name}</small>
      </div>
      <section className={'vPanel ' + styles.question}>
        <div className="row between wrap">
          <strong>
            Soru {i + 1} / {questions.length}
          </strong>
          <small>
            {done
              ? answers[i] === null
                ? 'Boş'
                : answers[i] === q.correct
                  ? 'Doğru'
                  : 'Yanlış'
              : questions.length - score.blank + ' yanıtlandı'}
          </small>
        </div>
        <progress
          value={done ? i + 1 : questions.length - score.blank}
          max={questions.length}
          aria-label="Sınav ilerlemesi"
        />
        <h2>{view.title}</h2>
        <div className={styles.stem}>{view.body}</div>
        <div key={i} className={styles.options} role="group" aria-label="Seçenekler">
          {view.options.map((answer, j) => {
            const selected = answers[i] === j
            const correct = revealed && q.correct === j
            const incorrect = revealed && selected && !correct
            return (
              <button
                key={j}
                aria-pressed={selected}
                disabled={saving || revealed}
                data-result={correct ? 'correct' : incorrect ? 'wrong' : undefined}
                onClick={() => {
                  const updated = answers.slice()
                  updated[i] = selected ? null : j
                  void commit({ ...session, answers: updated })
                }}
              >
                <span>{'ABCD'[j]}</span>
                <span>{answer}</span>
                {correct ? (
                  <Check aria-label="Doğru cevap" />
                ) : incorrect ? (
                  <X aria-label="Yanlış cevap" />
                ) : null}
              </button>
            )
          })}
        </div>
        {revealed && (
          <div className={styles.source}>
            <div ref={verdict} className={styles.verdict} role="status">
              {answers[i] === null ? null : answers[i] === q.correct ? (
                <Check aria-label="Doğru" />
              ) : (
                <span>
                  <X /> Yanlış
                </span>
              )}
              <strong>Doğru cevap · {'ABCD'[q.correct]}</strong>
            </div>
            <p>
              {key.quote.slice(0, key.offset)}
              <mark>{key.text}</mark>
              {key.quote.slice(key.offset + key.text.length)}
            </p>
            <button className="outline" onClick={() => void show()}>
              <BookOpen />
              Kaynağı aç · s. {key.page}
            </button>
          </div>
        )}
        <div className="row between wrap">
          <button className="outline" disabled={!i || saving} onClick={() => goTo(i - 1)}>
            <ChevronLeft />
            Önceki
          </button>
          {i + 1 < questions.length ? (
            <button className="primary" disabled={saving} onClick={() => goTo(i + 1)}>
              Sonraki
              <ChevronRight />
            </button>
          ) : (
            !done && (
              <button
                className="primary"
                disabled={saving}
                onClick={() =>
                  score.blank ? setConfirm(true) : void commit({ ...session, done: true })
                }
              >
                Sınavı bitir
              </button>
            )
          )}
        </div>
        {confirm && (
          <div className={styles.info}>
            <div>
              <strong>{score.blank} soruyu boş bıraktın.</strong>
              <div className="row wrap">
                <button disabled={saving} onClick={() => goTo(answers.indexOf(null))}>
                  Boşlara dön
                </button>
                <button
                  className="primary"
                  disabled={saving}
                  onClick={() => void commit({ ...session, done: true })}
                >
                  Boşlarla bitir
                </button>
              </div>
            </div>
          </div>
        )}
      </section>
      <nav className={styles.numbers} aria-label="Soru seç">
        {questions.map((item, j) => (
          <button
            key={j}
            disabled={saving}
            aria-label={j + 1 + '. soru'}
            aria-current={i === j ? 'step' : undefined}
            data-result={
              answers[j] === null
                ? 'empty'
                : done || instant
                  ? answers[j] === item.correct
                    ? 'correct'
                    : 'wrong'
                  : 'chosen'
            }
            onClick={() => goTo(j)}
          >
            {j + 1}
          </button>
        ))}
      </nav>
    </div>
  )
}
