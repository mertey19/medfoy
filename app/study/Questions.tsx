import { useState, useRef } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Check, ArrowRight, FilePlus2, BookOpen, Link2, Save, Pencil } from 'lucide-react'
import { db, digest, forget } from '@/lib/storage'
import { addNote, pause, enqueue } from '@/lib/ingest'
import { all, blank, pageKey, type Note, type Box } from '@/lib/types'
import { normalize } from '@/lib/terms'
import { paint } from '@/lib/pdf'
import { readText } from '@/lib/ocr'
import {
  columns,
  inside,
  findEvidence,
  newQuestion,
  parseQuestion,
  validateQuestion,
  cloze,
  check,
} from '@/lib/questions'
import { attempt, selfCheck } from '@/lib/attempts'
import {
  type Evidence,
  type Question,
  type Option,
  type Attempt,
  uid,
  confidence,
  outcome,
  decisionLabels,
  againstStem,
  resolution,
  mainLink,
  pageRef,
  liveQuestion,
  eventId,
} from '@/lib/study'
import {
  Citation,
  Heading,
  problem,
  Surface,
  DocSelect,
  PageSelect,
  coords,
  useDesk,
  type Screen,
} from './Desk'
import { Explain } from '../Explain'
import { classroomEnabled, claudeEnabled } from '@/lib/features'
import { Modal } from '../Common'

export function Confidence({
  value,
  change,
}: {
  value: Attempt['confidence'] | ''
  change: (s: Attempt['confidence']) => void
}) {
  return (
    <fieldset className="confidence">
      <legend>Yanıtından ne kadar eminsin?</legend>
      {confidence.map((c) => (
        <button type="button" key={c} aria-pressed={c === value} onClick={() => change(c)}>
          {c}
        </button>
      ))}
    </fieldset>
  )
}
export function QuickDrill({ evidence, close }: { evidence: Evidence; close: () => void }) {
  const { notify } = useDesk()
  const exercise = cloze(evidence)
  const [response, setResponse] = useState('')
  const [confidence, setConfidence] = useState<Attempt['confidence'] | ''>('')
  const [isCorrect, setIsCorrect] = useState<boolean>()
  const [startedAt] = useState(Date.now)
  const [attemptId] = useState(uid)
  async function grade() {
    if (!confidence || !response.trim()) return
    const sourcePage = await db.pages.get(pageKey(evidence.source.doc, evidence.source.page))
    if (
      !sourcePage?.blocks.some(
        (t) => t.evidenceId === evidence.source.region && t.text === evidence.quote,
      )
    ) {
      notify('Özgün kanıt değişmiş. Yeniden incele.')
      return
    }
    const correct = normalize(response) === normalize(exercise.answer)
    await db.attempts.put({
      ...selfCheck(
        evidence.source,
        response,
        exercise.answer,
        correct,
        confidence,
        startedAt,
        attemptId,
      ),
      exercise: exercise.question,
    })
    setIsCorrect(correct)
  }
  return (
    <Modal title="Üretilmiş alıştırma" close={close}>
      <small>Notundaki boşluğu tamamla. Sınav sayacına eklenmez.</small>
      <p>{exercise.question}</p>
      {isCorrect === undefined ? (
        <>
          <label>
            Eksik sözcük
            <input value={response} onChange={(e) => setResponse(e.target.value)} />
          </label>
          <Confidence value={confidence} change={setConfidence} />
          <button className="primary" disabled={!confidence || !response.trim()} onClick={grade}>
            Kontrol et
          </button>
        </>
      ) : (
        <>
          <strong>
            {isCorrect ? 'Eşleşti' : 'Özgün ifade'} · {exercise.answer}
          </strong>
          <Citation source={evidence.source} />
        </>
      )}
    </Modal>
  )
}

export function ExamExtract({
  note,
  initial,
  accept,
}: {
  note: Note
  initial: number
  accept: (raw: string, page: number, selection: Box, warning: boolean) => void
}) {
  const [pageNumber, setPageNumber] = useState(initial)
  const [selection, setSelection] = useState<Box>(all)
  const [isExtracting, setIsExtracting] = useState(false)
  const [error, setError] = useState('')
  const scan = useLiveQuery(() => db.pages.get(pageKey(note.id, pageNumber)), [note.id, pageNumber])
  async function extract() {
    setIsExtracting(true)
    setError('')
    try {
      const textBlocks =
        scan?.blocks.filter((b) => b.confidence === null && b.text && inside(b, selection)) ?? []
      if (textBlocks.length >= 2) {
        const text = columns(textBlocks.map((b) => ({ text: b.text, r: b.rects[0] })))
        if (parseQuestion(text).options.length >= 2) {
          accept(text, pageNumber, selection, false)
          return
        }
      }
      const canvas = await paint(note, pageNumber, 1700, selection, 0)
      const { text, spans } = await readText(canvas)
      canvas.width = 0
      const raw = spans.length ? columns(spans) : text
      if (!raw.trim()) throw Error('Metin okunamadı. Seçimi genişlet veya metni elle gir.')
      accept(
        raw,
        pageNumber,
        selection,
        spans.some((t) => (t.confidence ?? 0) < 75),
      )
    } catch (e) {
      setError(problem(e))
    } finally {
      setIsExtracting(false)
    }
  }
  return (
    <section className="vPanel">
      <div className="row between wrap">
        <div className="grow">
          <strong>{note.name}</strong>
          <small>
            {note.ready}/{note.total} sayfa hazır · Sorunun çevresini çiz veya tüm sayfayı oku.
          </small>
        </div>
        <PageSelect
          note={note}
          pageNumber={pageNumber}
          onChange={(p) => {
            setSelection(all)
            setPageNumber(p)
          }}
        />
      </div>
      <Surface note={note} pageNumber={pageNumber} onBox={setSelection}>
        {selection.width !== 1 && <span className="selection" style={coords(selection)} />}
      </Surface>
      {error && <p role="alert">{error}</p>}
      <div className="actions">
        <button onClick={() => setSelection(all)}>Tüm sayfa</button>
        <button className="primary" disabled={isExtracting || !note.total} onClick={extract}>
          {isExtracting ? 'Okunuyor…' : 'Soruyu ayır'}
        </button>
      </div>
    </section>
  )
}

export function Archive({ screen }: { screen: Screen }) {
  const { documents, openTool, openReader, notify } = useDesk()
  const exams = documents.filter((n) => n.exam)
  const [examId, setExamId] = useState(screen.source?.doc ?? '')
  const [isImporting, setIsImporting] = useState(false)
  const examInput = useRef<HTMLInputElement>(null)
  const selectedExam = exams.find((t) => t.id === examId)
  const questions = useLiveQuery(() => db.questions.orderBy('created').reverse().toArray()) ?? []
  async function importExam(file: File) {
    setIsImporting(true)
    try {
      const exam = await addNote(file, blank, undefined, true)
      setExamId(exam.id)
    } catch (e) {
      notify(problem(e))
    } finally {
      setIsImporting(false)
    }
  }
  return (
    <>
      <Heading title="Soru arşivi">
        <button className="outline" onClick={() => openTool({ name: 'question' })}>
          Metinle başla
        </button>
      </Heading>
      <div className="vPanel">
        <p>Sınav dosyaları ayrı saklanır. Şıklar yalnızca ders notlarında aranır.</p>
        <input
          type="file"
          hidden
          aria-label="Sınav dosyası"
          accept=".pdf,.png,.jpg,.jpeg"
          ref={examInput}
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) void importExam(f)
            e.target.value = ''
          }}
        />
        <div className="row wrap">
          <button
            className="primary"
            disabled={isImporting}
            onClick={() => examInput.current?.click()}
          >
            <FilePlus2 />
            {isImporting ? 'Ekleniyor…' : 'Çıkmış sınav ekle'}
          </button>
          {exams.length > 0 && (
            <DocSelect
              notes={exams}
              id={examId}
              change={(t) => setExamId(t.id)}
              label="Sınav belgesi"
            />
          )}
          {selectedExam && (
            <>
              <button
                disabled={!selectedExam.total || selectedExam.store === 'missing'}
                onClick={() =>
                  openReader({ id: selectedExam.id, hash: selectedExam.hash, page: 1 })
                }
              >
                Belgeyi aç
              </button>
              {selectedExam.state === 'indexing' && (
                <button onClick={() => pause(selectedExam.id)}>Durdur</button>
              )}
              {(selectedExam.state === 'paused' || selectedExam.state === 'error') && (
                <button onClick={() => enqueue(selectedExam)}>Devam et</button>
              )}
              <button
                className="danger"
                onClick={async () => {
                  if (confirm('Sınav dosyası silinsin mi? Düzenlenmiş soru kayıtları korunur.')) {
                    await pause(selectedExam.id)
                    await forget(selectedExam)
                    setExamId('')
                  }
                }}
              >
                Belgeyi kaldır
              </button>
            </>
          )}
        </div>
      </div>
      {selectedExam && selectedExam.total > 0 && (
        <ExamExtract
          key={selectedExam.id}
          note={selectedExam}
          initial={screen.source?.page ?? 1}
          accept={(raw, page, region, weak) => {
            const question = newQuestion(raw, 'archive')
            question.origin = pageRef(selectedExam, page, [region])
            question.sourceName = selectedExam.name
            openTool({ name: 'question', question, draft: weak ? 'weak' : 'scan' })
          }}
        />
      )}
      {selectedExam?.state === 'error' && (
        <p role="alert">{selectedExam.error || 'Bazı sayfalar okunamadı.'}</p>
      )}
      <h2>Kayıtlı sorular</h2>
      {!questions.length && <p>Soruyu incelediğinde kaydın burada görünür.</p>}
      {questions.map((question) => (
        <button
          className="vList"
          key={question.id}
          onClick={() => openTool({ name: 'question', id: question.id })}
        >
          <span>
            <small>
              {question.kind === 'archive'
                ? question.exam + ' · ' + question.year + ' / ' + question.num
                : 'Kişisel soru'}
            </small>
            {question.stem}
          </span>
          <ArrowRight />
        </button>
      ))}
    </>
  )
}

function MatchPicker({
  question,
  option,
  done,
  close,
}: {
  question: Question
  option: Option
  done: (l: Evidence) => void
  close: () => void
}) {
  const { notes } = useDesk()
  const [noteId, setNoteId] = useState(question.scope?.[0] ?? notes[0]?.id ?? '')
  const [pageNumber, setPageNumber] = useState(1)
  const selectedNote = notes.find((n) => n.id === noteId)
  const scan = useLiveQuery(() => db.pages.get(pageKey(noteId, pageNumber)), [noteId, pageNumber])
  return (
    <Modal title={option.letter + ' · Kanıtı değiştir'} close={close}>
      <DocSelect
        notes={notes}
        id={noteId}
        change={(n) => {
          setNoteId(n.id)
          setPageNumber(1)
        }}
      />
      {selectedNote && (
        <PageSelect note={selectedNote} pageNumber={pageNumber} onChange={setPageNumber} />
      )}
      {scan?.blocks.map((block) => (
        <button
          key={block.evidenceId}
          className="vList"
          onClick={() =>
            done({ ...check(option.text, block), author: 'student', review: 'approved' })
          }
        >
          {block.text || block.context || 'Görsel'}
          <Link2 />
        </button>
      ))}
    </Modal>
  )
}
function explainMatch(effect: ReturnType<typeof outcome>, relation: boolean | null) {
  if (effect === 'conflict')
    return 'Notlarda bu ifadeyi hem destekleyen hem de çürüten bölümler var.'
  if (effect === 'unknown') return 'Bu şıkkı değerlendirmek için notlarda yeterli bilgi yok.'
  if (relation === null) return 'Bu bilgiyle sorunun istediği seçeneği belirleyemiyoruz.'
  if (effect === 'no' && relation) return 'Soru yanlış ifadeyi arıyor. Bu şık notla çelişiyor.'
  if (effect === 'yes' && !relation) return 'Bu ifade notta geçiyor ama soru yanlış olanı arıyor.'
  return relation
    ? 'Bu ifade notla ve soru köküyle uyumlu.'
    : 'Bu şık notla çeliştiği için soruya uymuyor.'
}

function Proof({
  option,
  question,
  update,
  drill,
}: {
  option: Option
  question: Question
  update: (o: Option) => void
  drill: (e: Evidence) => void
}) {
  const { openReader, notes, notify } = useDesk()
  const [showCorrection, setShowCorrection] = useState(false)
  const [showSourcePicker, setShowSourcePicker] = useState(false)
  const [showEvidence, setShowEvidence] = useState(false)
  const links = option.links.filter((e) => e.review !== 'rejected'),
    primaryEvidence = mainLink(option)
  const [hits, setHits] = useState<import('@/lib/types').Hit[]>([])
  async function loadSources() {
    const result = []
    for (const link of links.slice(0, 3)) {
      const matchedBlock = (
        await db.pages.get(pageKey(link.source.doc, link.source.page))
      )?.blocks.find(
        (block) =>
          block.evidenceId === link.source.region &&
          block.versionHash === link.source.hash &&
          block.text === link.quote,
      )
      if (matchedBlock) result.push({ block: matchedBlock, score: 0, candidate: true })
    }
    setHits(result)
  }
  const relation = againstStem(question, option),
    effect = outcome(option)
  const setEvidenceReview = (l: Evidence, review: Evidence['review']) =>
    update({
      ...option,
      links: option.links.map((t) => (t.id === l.id ? { ...t, review, updated: Date.now() } : t)),
    })
  return (
    <div className="proof">
      <div className="row wrap">
        <b className="letter">{option.letter}</b>
        <strong className="grow">{option.text}</strong>
        <span className="pill">{decisionLabels[effect]}</span>
      </div>
      <p>
        {explainMatch(effect, relation)}
        {effect === 'no' && primaryEvidence?.old && primaryEvidence.replacement && (
          <>
            {' '}
            Şıkta <strong>“{primaryEvidence.old}”</strong>, notta{' '}
            <strong>“{primaryEvidence.replacement}”</strong> yazıyor.
          </>
        )}
      </p>
      {primaryEvidence && <Citation source={primaryEvidence.source} compact />}
      <div className="row wrap">
        <button onClick={() => setShowEvidence(!showEvidence)}>
          {showEvidence ? 'Kanıtları gizle' : 'Kanıtları incele'} ({links.length})
        </button>
        <button onClick={() => setShowSourcePicker(true)}>Kaynak bağla</button>
        {primaryEvidence?.replacement && effect === 'no' && (
          <button onClick={() => setShowCorrection(!showCorrection)}>
            Hangi durumda doğru olurdu?
          </button>
        )}
        {primaryEvidence &&
          effect !== 'unknown' &&
          effect !== 'conflict' &&
          primaryEvidence.quote.split(/\s+/).length > 1 && (
            <button onClick={() => drill(primaryEvidence)}>Benzerini çöz</button>
          )}
      </div>
      {showCorrection && effect === 'no' && primaryEvidence?.replacement && (
        <p className="diffText">
          <del>{primaryEvidence.old}</del> <ins>{primaryEvidence.replacement}</ins> ·{' '}
          {primaryEvidence.quote}
        </p>
      )}
      {showEvidence && (
        <div className="evidenceList">
          {option.links.map((l) => (
            <div className="linked" key={l.id}>
              <Citation source={l.source} />
              <p>{l.quote}</p>
              <div className="row wrap">
                <small>{decisionLabels[l.effect]}</small>
                <button
                  aria-pressed={l.review === 'approved'}
                  onClick={() => setEvidenceReview(l, 'approved')}
                >
                  Onayla
                </button>
                <button
                  aria-pressed={l.review === 'rejected'}
                  onClick={() => setEvidenceReview(l, 'rejected')}
                >
                  Reddet
                </button>
                <button onClick={() => setEvidenceReview(l, 'candidate')}>Adaya döndür</button>
              </div>
            </div>
          ))}
          {claudeEnabled && !!links.length && !hits.length && (
            <button onClick={() => loadSources().catch((e) => notify(problem(e)))}>
              Bu şıkkı Claude ile incele
            </button>
          )}
          {claudeEnabled &&
            hits.length > 0 &&
            hits.every((h) => links.some((l) => l.source.region === h.block.evidenceId)) && (
              <Explain
                hits={hits}
                index={0}
                mode="option"
                question={option.text}
                stem={question.stem}
                hint={false}
                notes={notes}
                select={(i) => {
                  const b = hits[i].block
                  openReader({
                    id: b.documentId,
                    page: b.pageNumber,
                    hash: b.versionHash,
                    block: b,
                  })
                }}
              />
            )}
        </div>
      )}
      {showSourcePicker && (
        <MatchPicker
          question={question}
          option={option}
          close={() => setShowSourcePicker(false)}
          done={(l) => {
            update({
              ...option,
              links: [l, ...option.links.filter((t) => t.source.region !== l.source.region)],
            })
            setShowSourcePicker(false)
          }}
        />
      )}
    </div>
  )
}

export function Autopsy({ screen }: { screen: Screen }) {
  const stored = useLiveQuery(() => db.questions.get(screen.id ?? ''), [screen.id])
  const allQuestions = useLiveQuery(() => db.questions.toArray()) ?? []
  if (screen.id && stored === undefined)
    return (
      <>
        <Heading title="Soru arşivi" />
        <p>Kayıt yükleniyor veya kaldırıldı.</p>
      </>
    )
  return (
    <QuestionForm
      key={screen.id ?? screen.question?.id ?? screen.raw}
      screen={screen}
      item={stored ?? screen.question ?? newQuestion(screen.raw)}
      stored={!!stored}
      allQuestions={allQuestions}
    />
  )
}
function QuestionForm({
  screen,
  item,
  stored,
  allQuestions,
}: {
  screen: Screen
  item: Question
  stored: boolean
  allQuestions: Question[]
}) {
  const { notes, scope, openTool, notify, closeTool } = useDesk()
  const [question, setQuestion] = useState(item)
  const [isEditing, setIsEditing] = useState(!stored)
  const [rawText, setRawText] = useState(screen.raw ?? '')
  const [isAnalyzing, setIsAnalyzing] = useState(false)
  const [error, setError] = useState('')
  const [answerKey, setAnswerKey] = useState(item.keys.at(-1)?.letter ?? '')
  const [isOfficialKey, setIsOfficialKey] = useState(item.keys.at(-1)?.authority === 'official')
  const [selectedOption, setSelectedOption] = useState('')
  const [confidence, setConfidence] = useState<Attempt['confidence'] | ''>('')
  const [hintOnly, setHintOnly] = useState(false)
  const [isSubmitted, setIsSubmitted] = useState(false)
  const [drillEvidence, setDrillEvidence] = useState<Evidence>()
  const [startedAt, setStartedAt] = useState(Date.now)
  const [attemptId, setAttemptId] = useState(uid)
  const snapshot = !isEditing
    ? (allQuestions.find((t) => t.id === question.id) ?? question)
    : question
  const currentQuestion = liveQuestion(snapshot, notes),
    answerResolution = resolution(currentQuestion),
    revealed = isSubmitted && !hintOnly
  const selected = currentQuestion.options.find((option) => option.letter === selectedOption)
  const mapSource = mainLink(selected ?? currentQuestion.options[0])?.source
  const classSource = mapSource ?? currentQuestion.options.map(mainLink).find(Boolean)?.source
  const similarQuestions = allQuestions.filter(
    (t) =>
      t.id !== question.id &&
      t.kind === 'archive' &&
      question.kind === 'archive' &&
      (eventId(question) === eventId(t) || normalize(t.stem) === normalize(question.stem)),
  )
  const updateOption = (option: Option) => {
    const next = {
      ...currentQuestion,
      options: currentQuestion.options.map((existingOption) =>
        existingOption.letter === option.letter ? option : existingOption,
      ),
    }
    setQuestion(next)
    void db.questions.put(next)
  }
  async function analyzeQuestion() {
    setIsAnalyzing(true)
    setError('')
    try {
      const draft = { ...question, keys: question.keys.slice(), scope: scope.map((n) => n.id) }
      if (
        answerKey &&
        (answerKey !== draft.keys.at(-1)?.letter ||
          isOfficialKey !== (draft.keys.at(-1)?.authority === 'official'))
      )
        draft.keys.push({
          letter: answerKey,
          authority: isOfficialKey ? 'official' : 'student',
          time: Date.now(),
        })
      if (!answerKey && draft.keys.at(-1)?.letter)
        draft.keys.push({ letter: '', authority: 'student', time: Date.now() })
      validateQuestion(draft)
      const result = await findEvidence(draft, notes)
      if (screen.capture && !result.origin) {
        const hash = await digest(screen.capture)
        const existingNote = await db.notes.where('hash').equals(hash).first()
        if (existingNote && !existingNote.exam)
          throw Error('Aynı görsel ders notu olarak kayıtlı. Soru kendi kanıtı olamaz.')
        const examImage = existingNote ?? (await addNote(screen.capture, blank, undefined, true))
        result.origin = pageRef(examImage, 1, [all])
        result.figure = result.origin
      }
      await db.questions.put(result)
      setQuestion(result)
      setIsEditing(false)
      setIsSubmitted(false)
      setSelectedOption('')
      setConfidence('')
      setStartedAt(Date.now())
      setAttemptId(uid())
    } catch (e) {
      setError(problem(e))
    } finally {
      setIsAnalyzing(false)
    }
  }
  async function submitAttempt() {
    if (!confidence || !selectedOption) return
    const submittedAttempt = attempt(
      currentQuestion,
      selectedOption,
      confidence,
      startedAt,
      attemptId,
    )
    await db.attempts.put(submittedAttempt)
    setIsSubmitted(true)
    notify(!hintOnly && submittedAttempt.review ? 'Tekrar listene eklendi.' : 'Deneme kaydedildi.')
  }
  return (
    <>
      <Heading title="Şık Otopsisi">
        <button className="outline" onClick={() => openTool({ name: 'archive' })}>
          <BookOpen />
          Soru arşivi
        </button>
      </Heading>
      {isEditing ? (
        <section className="vPanel stack">
          <div className="row between wrap">
            <strong>Kök ve seçenekler</strong>
            <label className="row">
              <input
                type="checkbox"
                checked={question.kind === 'archive'}
                onChange={(e) =>
                  setQuestion({ ...question, kind: e.target.checked ? 'archive' : 'personal' })
                }
              />
              Çıkmış soru
            </label>
          </div>
          {screen.capture && !question.origin && (
            <small>Seçtiğin soru görseli bu cihazdaki arşive kaydedilecek.</small>
          )}
          {!question.origin && (
            <label>
              Soru metnini yapıştır
              <textarea
                value={rawText}
                placeholder="Kök ve A) B) C) seçenekleri"
                onChange={(e) => {
                  const v = e.target.value
                  setRawText(v)
                  setQuestion({ ...question, ...parseQuestion(v) })
                }}
              />
            </label>
          )}
          {question.origin && <Citation source={question.origin} compact />}
          {screen.draft && (
            <small>
              {screen.draft === 'weak' && 'Bazı kelimeler yanlış okunmuş olabilir. '}
              Soru kökünü ve şıkları asıl sayfayla karşılaştır. Eksik şık varsa aşağıdan ekle.
            </small>
          )}
          <label>
            Soru kökü
            <textarea
              value={question.stem}
              onChange={(e) => setQuestion({ ...question, stem: e.target.value })}
            />
          </label>
          {question.options.map((o, i) => (
            <div key={i} className="row">
              <select
                aria-label={'Harf ' + (i + 1)}
                className="letterSelect"
                value={o.letter}
                onChange={(e) =>
                  setQuestion({
                    ...question,
                    options: question.options.map((t, j) =>
                      j === i ? { ...t, letter: e.target.value } : t,
                    ),
                  })
                }
              >
                {'ABCDE'.split('').map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
              <textarea
                aria-label={o.letter + ' seçeneği'}
                className="short"
                value={o.text}
                onChange={(e) =>
                  setQuestion({
                    ...question,
                    options: question.options.map((t, j) =>
                      j === i ? { ...t, text: e.target.value, links: [] } : t,
                    ),
                  })
                }
              />
              <button
                aria-label={o.letter + ' seçeneğini sil'}
                onClick={() =>
                  setQuestion({ ...question, options: question.options.filter((_, j) => i !== j) })
                }
              >
                ×
              </button>
            </div>
          ))}
          {question.options.length < 5 && (
            <button
              className="outline"
              onClick={() =>
                setQuestion({
                  ...question,
                  options: [
                    ...question.options,
                    {
                      letter: [...'ABCDE'].find(
                        (l) => !question.options.some((o) => o.letter === l),
                      )!,
                      text: '',
                      links: [],
                    },
                  ],
                })
              }
            >
              Seçenek ekle
            </button>
          )}
          {question.kind === 'archive' && (
            <div className="vGrid">
              {(['year', 'exam', 'num', 'board', 'course', 'teacher', 'sourceName'] as const).map(
                (k, i) => (
                  <label key={k}>
                    {
                      [
                        'Sınav yılı',
                        'Sınav kimliği',
                        'Soru numarası',
                        'Kurul',
                        'Ders',
                        'Öğretim üyesi',
                        'Sınav kaynağı',
                      ][i]
                    }
                    <input
                      value={question[k]}
                      onChange={(e) => setQuestion({ ...question, [k]: e.target.value })}
                    />
                  </label>
                ),
              )}
            </div>
          )}
          {similarQuestions.length > 0 && (
            <p>
              Arşivde benzer bir soru var. Yıl, sınav kimliği ve soru numarası aynıysa haritada bu
              soru bir kez sayılır.
            </p>
          )}
          <div className="row wrap">
            <label>
              Cevap anahtarı
              <select value={answerKey} onChange={(e) => setAnswerKey(e.target.value)}>
                <option value="">Bilinmiyor</option>
                {question.options.map((o, i) => (
                  <option key={i}>{o.letter}</option>
                ))}
              </select>
            </label>
            {answerKey && (
              <label className="row">
                <input
                  type="checkbox"
                  checked={isOfficialKey}
                  onChange={(e) => setIsOfficialKey(e.target.checked)}
                />
                Resmî anahtarı doğruladım
              </label>
            )}
          </div>
          {error && <p role="alert">{error}</p>}
          <button className="primary" disabled={isAnalyzing} onClick={analyzeQuestion}>
            <Save />
            {isAnalyzing ? 'Kanıtlar aranıyor…' : 'Kaydet ve incele'}
          </button>
        </section>
      ) : (
        <section className="stack">
          <div className="vPanel stack">
            <div className="row between wrap">
              <small>
                {question.kind === 'archive'
                  ? question.exam + ' · ' + question.year + ' · Soru ' + question.num
                  : 'Kişisel soru'}
              </small>
              <button
                onClick={() => {
                  setQuestion(snapshot)
                  setIsEditing(true)
                }}
              >
                <Pencil />
                Düzenle
              </button>
            </div>
            <h2 className="pre">{question.stem}</h2>
            {revealed &&
              question.options.some(
                (o, i) => o.links.length > currentQuestion.options[i].links.length,
              ) && <p>Bağlı bir eski sürüm eksik. Ders notunu yeniden ekleyip soruyu düzenle.</p>}
            {question.origin && !hintOnly && (
              <Citation source={question.origin} compact label="Soru görselini aç" />
            )}
            {!revealed &&
              question.options.map((o) => (
                <button
                  key={o.letter}
                  className="vList"
                  aria-pressed={o.letter === selectedOption}
                  disabled={isSubmitted}
                  onClick={() => setSelectedOption(o.letter)}
                >
                  <b className="letter">{o.letter}</b>
                  <span className="grow pre">{o.text}</span>
                </button>
              ))}
            {!isSubmitted && (
              <>
                <Confidence value={confidence} change={setConfidence} />
                <div className="row between wrap">
                  <label className="row">
                    <input
                      type="checkbox"
                      checked={hintOnly}
                      onChange={(e) => setHintOnly(e.target.checked)}
                    />
                    Yalnız ipucu
                  </label>
                  <button
                    disabled={!confidence || !selectedOption}
                    className="primary"
                    onClick={submitAttempt}
                  >
                    Yanıtı kaydet
                  </button>
                </div>
                <button
                  onClick={() => {
                    setIsSubmitted(true)
                    setHintOnly(false)
                  }}
                >
                  Puanlamadan kanıtları aç
                </button>
              </>
            )}
            {hintOnly && (
              <p>
                Soru doğru ifadeyi mi, yanlış olanı mı arıyor? Şıklardaki sayılara, birimlere ve “en
                sık” gibi ifadelere dikkat et.
              </p>
            )}
            {hintOnly && isSubmitted && (
              <button onClick={() => setHintOnly(false)}>İncelemeyi aç</button>
            )}
            {revealed && (
              <>
                <p>
                  {selectedOption && 'Yanıtın ' + selectedOption + ' · '}
                  {answerResolution.key
                    ? (answerResolution.key.authority === 'official' ? 'Resmî' : 'Öğrenci') +
                      ' anahtarı ' +
                      answerResolution.key.letter +
                      ' · '
                    : ''}
                  Notlara göre {answerResolution.answer || 'tek yanıt belirlenemiyor'}
                </p>
                {answerResolution.conflict && (
                  <strong role="alert">
                    Kaynak veya anahtar çelişkisi. Otomatik puanlama durduruldu.
                  </strong>
                )}
                {question.keys.length > 1 && (
                  <details>
                    <summary>Anahtar geçmişi</summary>
                    {question.keys.map((k) => (
                      <p key={k.time}>
                        {new Date(k.time).toLocaleString('tr')} · {k.letter || 'Anahtar kaldırıldı'}{' '}
                        · {k.authority === 'official' ? 'Resmî' : 'Öğrenci'}
                      </p>
                    ))}
                  </details>
                )}
              </>
            )}
          </div>
          {revealed &&
            currentQuestion.options.map((o) => (
              <Proof
                key={o.letter}
                question={currentQuestion}
                option={o}
                update={updateOption}
                drill={setDrillEvidence}
              />
            ))}
          {revealed && selectedOption && (
            <button
              className="outline"
              onClick={async () => {
                await db.attempts.update(attemptId, { review: true })
                notify('Tekrar listene eklendi.')
              }}
            >
              <Check />
              Tekrara ekle
            </button>
          )}
          {revealed && mapSource && (
            <button
              className="outline"
              onClick={() => openTool({ name: 'map', source: mapSource })}
            >
              Sınav haritasına git
            </button>
          )}
          {classroomEnabled && revealed && currentQuestion.kind === 'archive' && classSource && (
            <button
              className="outline"
              onClick={() =>
                openTool({
                  name: 'class',
                  question: currentQuestion,
                  source: classSource,
                })
              }
            >
              Soru bağlantısını sınıf için önizle
            </button>
          )}
          <button
            className="danger"
            onClick={async () => {
              if (confirm('Soru ve sınav bağlantıları silinsin mi?')) {
                await db.questions.delete(question.id)
                closeTool()
              }
            }}
          >
            Soruyu sil
          </button>
        </section>
      )}
      {drillEvidence && (
        <QuickDrill evidence={drillEvidence} close={() => setDrillEvidence(undefined)} />
      )}
    </>
  )
}
