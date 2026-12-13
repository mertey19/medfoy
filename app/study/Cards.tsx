import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, digest } from '@/lib/storage'
import { classroomEnabled } from '@/lib/features'
import { addNote } from '@/lib/ingest'
import { uid, hasSource, pageRef } from '@/lib/study'
import {
  Heading,
  type Screen,
  useDesk,
  Citation,
  problem,
  DocSelect,
  PageSelect,
  selectDoc,
} from './Desk'
export function Cards({ screen }: { screen: Screen }) {
  const { notes, openTool, notify, documents } = useDesk()
  const [cardText, setCardText] = useState('')
  const [noteId, setNoteId] = useState(selectDoc(notes, screen)?.id)
  const [pageNumber, setPageNumber] = useState(screen.source?.page ?? 1)
  const selectedNote = notes.find((t) => t.id === noteId)
  const cards =
    useLiveQuery(async () => {
      const pins = await db.pins.toArray()
      return pins.sort((a, b) => b.created - a.created)
    }) ?? []
  const source = screen.source ?? (selectedNote ? pageRef(selectedNote, pageNumber) : undefined)
  async function relinkFile(file: File) {
    if (!source) return
    try {
      if ((await digest(file)) !== source.hash)
        throw Error('Sürüm farklı. Bu dosya eski bağlantıyı açamaz.')
      await addNote(file, undefined, undefined, false, source.doc)
      notify('Aynı sürüm yeniden bağlandı.')
    } catch (e) {
      notify(problem(e))
    }
  }
  return (
    <>
      <Heading title="Kaynak kartları" />
      {source && !hasSource(source, documents) ? (
        <div className="vPanel stack">
          <p>
            Bu eski sürüm cihazında eksik. Aynı dosyayı seç. Sürüm kodu {source.hash.slice(0, 12)}
          </p>
          <input
            type="file"
            aria-label="Eski kaynağı geri bağla"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void relinkFile(f)
            }}
          />
        </div>
      ) : (
        <section className="vPanel stack">
          {!screen.source && (
            <div className="row wrap">
              <DocSelect
                notes={notes}
                id={noteId ?? ''}
                change={(v) => {
                  setNoteId(v.id)
                  setPageNumber(1)
                }}
              />
              {selectedNote && (
                <PageSelect note={selectedNote} pageNumber={pageNumber} onChange={setPageNumber} />
              )}
            </div>
          )}
          {source && <Citation source={source} />}
          <label>
            Kendi notum
            <textarea
              value={cardText}
              maxLength={1500}
              onChange={(e) => setCardText(e.target.value)}
            />
          </label>
          <button
            className="primary"
            disabled={!source || !cardText.trim()}
            onClick={async () => {
              if (source) {
                await db.pins.add({
                  id: uid(),
                  created: Date.now(),
                  text: cardText.trim(),
                  source,
                  from: 'personal',
                })
                setCardText('')
                notify('Kart kaydedildi.')
              }
            }}
          >
            Kartı kaydet
          </button>
        </section>
      )}
      {cards.map((t) => (
        <article className="vPanel stack" key={t.id}>
          <p>{t.text}</p>
          <Citation compact source={t.source} />
          <div className="row wrap">
            {classroomEnabled && (
              <button
                onClick={() =>
                  openTool({
                    name: 'class',
                    source: t.source,
                    draft: t.from === 'personal' ? t.text : undefined,
                  })
                }
              >
                Sınıf için önizle
              </button>
            )}
            <button onClick={() => openTool({ name: 'plan', source: t.source })}>
              Plana sabitle
            </button>
            <button
              className="danger"
              onClick={() => {
                if (confirm('Kartı silmek istiyor musun?')) void db.pins.delete(t.id)
              }}
            >
              Kartı sil
            </button>
          </div>
        </article>
      ))}
    </>
  )
}
