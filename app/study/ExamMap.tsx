import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '@/lib/storage'
import { eventId, type Evidence } from '@/lib/study'
import { type Screen, Heading, DocSelect, Thumb, selectDoc, useDesk, Citation } from './Desk'
export const reviews = { approved: 'Onaylandı', candidate: 'Aday', rejected: 'Reddedildi' }
type Status = Evidence['review']
export function ExamMap({ screen }: { screen: Screen }) {
  const { notes, openTool, openReader } = useDesk()
  const [noteId, setNoteId] = useState(selectDoc(notes, screen)?.id)
  const selectedNote = notes.find((note) => note.id === noteId)
  const [pageNumber, setPageNumber] = useState(screen.source?.page ?? 1)
  const [pageOffset, setPageOffset] = useState(Math.floor((pageNumber - 1) / 24) * 24)
  const [filters, setFilters] = useState({ year: '', course: '', board: '' })
  const [reviewStatus, setReviewStatus] = useState<Status>('approved')
  const archivedQuestions =
    useLiveQuery(() => db.questions.where('kind').equals('archive').toArray()) ?? []
  const fields = ['year', 'board', 'course'] as const
  const filteredQuestions = archivedQuestions.filter((question) =>
    fields.every((field) => !filters[field] || question[field] === filters[field]),
  )
  const links = filteredQuestions.flatMap((question) =>
    question.options.flatMap((option) =>
      option.links
        .filter(
          (link) =>
            link.source.doc === selectedNote?.id &&
            link.source.hash === selectedNote.hash &&
            link.review === reviewStatus,
        )
        .map((link) => ({ question, link, letter: option.letter, event: eventId(question) })),
    ),
  )
  // Multiple options in one exam question can cite the same page.
  const eventsByPage = new Map<number, Set<string>>()
  for (const { link, event } of links) {
    const { page } = link.source
    if (!eventsByPage.has(page)) eventsByPage.set(page, new Set())
    eventsByPage.get(page)!.add(event)
  }
  const examCount = new Set(links.map(({ event }) => event)).size
  const pageLinks = links.filter(({ link }) => link.source.page === pageNumber)
  const pageEvents = [...(eventsByPage.get(pageNumber) ?? [])]
  const peakCount = Math.max(1, ...[...eventsByPage.values()].map((events) => events.size))
  async function reviewLinks(ids: string[], review: Status) {
    const matches = new Set(ids)
    await db.transaction('rw', db.questions, async () => {
      for (const question of filteredQuestions) {
        if (!question.options.some((option) => option.links.some((link) => matches.has(link.id))))
          continue
        await db.questions.update(question.id, (prev) => {
          for (const option of prev.options)
            for (const link of option.links)
              if (matches.has(link.id)) {
                link.review = review
                link.updated = Date.now()
              }
        })
      }
    })
  }
  return (
    <>
      <Heading title="Hocanın sınav haritası">
        <button className="outline" onClick={() => openTool({ name: 'archive' })}>
          Soru arşivi
        </button>
      </Heading>
      <section className="vPanel stack">
        <div className="vGrid">
          <DocSelect
            notes={notes}
            id={noteId ?? ''}
            change={(t) => {
              setNoteId(t.id)
              setPageNumber(1)
              setPageOffset(0)
            }}
          />
          {fields.map((k, i) => (
            <label key={k}>
              {['Yıl', 'Kurul', 'Ders'][i]}
              <select
                value={filters[k]}
                onChange={(e) => setFilters({ ...filters, [k]: e.target.value })}
              >
                <option value="">Tümü</option>
                {[...new Set(archivedQuestions.map((t) => t[k]).filter(Boolean))]
                  .sort()
                  .map((v) => (
                    <option key={v}>{v}</option>
                  ))}
              </select>
            </label>
          ))}
        </div>
        <div className="row between wrap">
          <div className="switches">
            {(Object.keys(reviews) as Status[]).map((s) => (
              <button key={s} aria-pressed={reviewStatus === s} onClick={() => setReviewStatus(s)}>
                {reviews[s]}
              </button>
            ))}
          </div>
          <strong data-testid="eventCount">{examCount} benzersiz soru</strong>
        </div>
        {!filteredQuestions.length ? (
          <p>Arşivde veri yok. Filtreleri kontrol et veya çıkmış bir soru ekle.</p>
        ) : (
          !examCount && (
            <p>
              {reviewStatus === 'approved'
                ? 'İncelenen sınavlarda sıfır eşleşme. Adayları kontrol et.'
                : 'Bu durumda bağlantı yok.'}
            </p>
          )
        )}
        {selectedNote && (
          <>
            <div className="thumbGrid">
              {Array.from(
                { length: Math.max(0, Math.min(selectedNote.total - pageOffset, 24)) },
                (_, i) => pageOffset + i + 1,
              ).map((p) => {
                const value = eventsByPage.get(p)?.size ?? 0
                return (
                  <button key={p} aria-pressed={pageNumber === p} onClick={() => setPageNumber(p)}>
                    <Thumb note={selectedNote} pageNumber={p} />
                    <span>
                      s. {p} · {value} soru
                    </span>
                    <meter value={value} min={0} max={peakCount} />
                  </button>
                )
              })}
            </div>
            {selectedNote.total > 24 && (
              <div className="row between">
                <button
                  disabled={!pageOffset}
                  onClick={() => {
                    setPageOffset(pageOffset - 24)
                    setPageNumber(pageOffset - 23)
                  }}
                >
                  Önceki 24
                </button>
                <button
                  disabled={pageOffset + 24 >= selectedNote.total}
                  onClick={() => {
                    setPageOffset(pageOffset + 24)
                    setPageNumber(pageOffset + 25)
                  }}
                >
                  Sonraki 24
                </button>
              </div>
            )}
          </>
        )}
      </section>
      {selectedNote && (
        <div className="row between wrap">
          <h2>
            Sayfa {pageNumber} · {pageEvents.length} soru
          </h2>
          <button
            className="outline"
            onClick={() =>
              openReader({ id: selectedNote.id, hash: selectedNote.hash, page: pageNumber })
            }
          >
            Slaydı aç
          </button>
        </div>
      )}
      {pageLinks.length > 0 && (
        <div className="row wrap">
          {reviewStatus !== 'approved' && (
            <button
              onClick={() =>
                reviewLinks(
                  pageLinks.map(({ link }) => link.id),
                  'approved',
                )
              }
            >
              Sayfadakileri onayla
            </button>
          )}
          {reviewStatus !== 'rejected' && (
            <button
              onClick={() =>
                reviewLinks(
                  pageLinks.map(({ link }) => link.id),
                  'rejected',
                )
              }
            >
              Sayfadakileri reddet
            </button>
          )}
        </div>
      )}
      {pageEvents.map((event) => {
        const rows = pageLinks.filter((entry) => entry.event === event),
          question = rows[0].question
        return (
          <article className="vPanel stack" key={event}>
            <small>
              {question.year} · {question.exam} · {question.num}{' '}
              {question.teacher && ' · ' + question.teacher}
            </small>
            <h3>{question.stem}</h3>
            <div className="row wrap">
              <button
                className="outline"
                onClick={() => openTool({ name: 'question', id: question.id })}
              >
                Soruyu aç
              </button>
              <button
                onClick={() =>
                  reviewLinks(
                    rows.map(({ link }) => link.id),
                    reviewStatus === 'approved' ? 'rejected' : 'approved',
                  )
                }
              >
                {reviewStatus === 'approved' ? 'Bu eşleşmeyi reddet' : 'Bu eşleşmeyi onayla'}
              </button>
            </div>
            {rows.map(({ link, letter, question: linkedQuestion }) => (
              <div className="linked" key={link.id}>
                <Citation source={link.source} />
                <p>
                  {letter} · {link.quote}
                </p>
                <div className="row wrap">
                  <button onClick={() => openTool({ name: 'question', id: linkedQuestion.id })}>
                    {linkedQuestion.sourceName || 'Soruyu incele'}
                  </button>
                  {reviewStatus !== 'approved' && (
                    <button onClick={() => reviewLinks([link.id], 'approved')}>Onayla</button>
                  )}
                  {reviewStatus !== 'rejected' && (
                    <button onClick={() => reviewLinks([link.id], 'rejected')}>Reddet</button>
                  )}
                </div>
              </div>
            ))}
          </article>
        )
      })}
    </>
  )
}
