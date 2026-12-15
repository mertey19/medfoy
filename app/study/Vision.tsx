import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '@/lib/storage'
import { bitmap, paint } from '@/lib/pdf'
import { modelScores } from '@/lib/models'
import { match, pixels, visualPrint } from '@/lib/visual'
import { refOf } from '@/lib/study'
import { all, type Box } from '@/lib/types'
import {
  Citation,
  Heading,
  type Screen,
  useDesk,
  selectDoc,
  Surface,
  DocSelect,
  PageSelect,
  coords,
} from './Desk'
import { useWork } from './Work'
export function Vision({ screen }: { screen: Screen }) {
  const { scope, notes, openTool } = useDesk()
  const [query, setQuery] = useState(screen.query ?? '')
  const [file, setFile] = useState<File>()
  const [selectedArea, setSelectedArea] = useState<Box | undefined>(screen.source?.boxes?.[0])
  const [usePageArea, setUsePageArea] = useState(!!screen.source)
  const [noteId, setNoteId] = useState(selectDoc(notes, screen)?.id)
  const [pageNumber, setPageNumber] = useState(screen.source?.page ?? 1)
  const [results, setResults] = useState<ReturnType<typeof match>[]>()
  const { busy, run, panel } = useWork()
  const selectedNote = notes.find((v) => v.id === noteId)
  const visionPreference = useLiveQuery(() => db.prefs.get('vision'))
  function searchImages() {
    setResults(undefined)
    void run(async ({ signal, step }) => {
      const canvas =
        usePageArea && selectedNote
          ? await paint(selectedNote, pageNumber, 450, selectedArea ?? all, 0, signal)
          : file
            ? await bitmap(file, 450)
            : undefined
      const input = canvas ? pixels(canvas) : undefined
      if (canvas) canvas.width = 0
      const weights: Record<string, number> =
        visionPreference && query.trim()
          ? ((await modelScores('vision', scope, query).catch(() => undefined)) ?? {})
          : {}
      const list: ReturnType<typeof match>[] = []
      const searchableNotes = scope.filter((t) => t.store !== 'missing')
      const pageKeys = await db.pages
        .where('documentId')
        .anyOf(searchableNotes.map((t) => t.id))
        .primaryKeys()
      if (!pageKeys.length) throw Error('Seçili kapsamda indekslenmiş sayfa yok.')
      for (let i = 0; i < pageKeys.length; i += 30) {
        signal.throwIfAborted()
        const scans = await db.pages.bulkGet(pageKeys.slice(i, i + 30))
        for (const scan of scans) {
          if (!scan) continue
          const note = searchableNotes.find((t) => t.id === scan.documentId)!
          for (const block of scan.blocks)
            if (block.regionType === 'picture' && block.rects.length) {
              signal.throwIfAborted()
              const item = await visualPrint(note, block, signal)
              const hit = match(block, item, query, input, weights[block.evidenceId])
              if (hit.score > 0) list.push(hit)
            }
        }
        step(Math.min(i + 30, pageKeys.length), pageKeys.length, 'Sayfa')
        list.sort((a, b) => b.score - a.score).splice(12)
        await new Promise((result) => setTimeout(result, 0))
      }
      setResults(list)
    })
  }
  return (
    <>
      <Heading title="Görsel hafıza" />
      <div className="vPanel stack">
        <p>
          {visionPreference
            ? 'Yerel CLIP vektörleri olan görsellerde model benzerliği de kullanılır.'
            : 'Görsel model kapalı. Şekil, piksel, renk, yerleşim ve yazılar karşılaştırılır. Serbest anlatım sınırlıdır.'}{' '}
          Sonuçlar tanı amacı taşımaz.
        </p>
        <label>
          Hatırladığın ayrıntı
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Mor bir şekil, sağ tarafta iki ok…"
          />
        </label>
        <div className="switches">
          <button aria-pressed={!usePageArea} onClick={() => setUsePageArea(false)}>
            Örnek görsel
          </button>
          <button aria-pressed={usePageArea} onClick={() => setUsePageArea(true)}>
            Nottan alan çiz
          </button>
        </div>
        {!usePageArea ? (
          <input
            aria-label="Görsel yükle"
            type="file"
            accept="image/jpeg,image/png"
            onChange={(e) => setFile(e.target.files?.[0])}
          />
        ) : (
          <>
            <div className="row wrap">
              <DocSelect
                notes={notes}
                id={noteId ?? ''}
                change={(v) => {
                  setNoteId(v.id)
                  setPageNumber(1)
                  setSelectedArea(undefined)
                }}
              />
              {selectedNote && (
                <PageSelect
                  note={selectedNote}
                  pageNumber={pageNumber}
                  onChange={(v) => {
                    setPageNumber(v)
                    setSelectedArea(undefined)
                  }}
                />
              )}
            </div>
            {selectedNote && (
              <Surface note={selectedNote} pageNumber={pageNumber} onBox={setSelectedArea}>
                {selectedArea && <span className="selection" style={coords(selectedArea)} />}
              </Surface>
            )}
            <small>
              {selectedArea
                ? 'Çizili alan karşılaştırılacak.'
                : 'Alan çizmeyince sayfanın tamamı karşılaştırılır.'}
            </small>
          </>
        )}
        <button
          className="primary"
          disabled={busy || (!query.trim() && !(usePageArea ? selectedNote : file))}
          onClick={searchImages}
        >
          Benzerini bul
        </button>
        {panel}
        <small>
          Seçili kapsam · {scope.length} belge{' '}
          {scope.some((n) => n.ready !== n.total) && ' · İndeks eksik'}
        </small>
      </div>
      {results && !results.length && (
        <p>Bu kapsamda eşleşen görsel bölgesi yok. Arama ipucunu veya kapsamı değiştir.</p>
      )}
      <div className="pair">
        {results?.map(({ b, reasons }) => (
          <article className="vPanel stack visualHit" key={b.evidenceId}>
            <Citation source={refOf(b)} />
            <p>{reasons.join(' • ')}</p>
            <button
              className="outline"
              onClick={() => openTool({ name: 'practice', source: refOf(b) })}
            >
              İstasyon oluştur
            </button>
          </article>
        ))}
      </div>
    </>
  )
}
