import { useState, useEffect, useRef } from 'react'
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  X,
  Minus,
  Plus,
  RotateCw,
  Scan,
  Maximize2,
} from 'lucide-react'
import type { Note, ReaderTarget } from '@/lib/types'
import { locationOf } from '@/lib/geometry'
import { pageRef, refOf } from '@/lib/study'
import { Shortcuts } from './study/Studio'
import { Paper } from './Paper'

export function Reader({
  note,
  target,
  sheet,
  covered,
  close,
  edit,
}: {
  note: Note
  target: ReaderTarget
  sheet: boolean
  covered: boolean
  close: () => void
  edit: (note: Note, pageNumber: number) => void
}) {
  const [pageNumber, setPageNumber] = useState(target.page)
  const [rotation, setRotation] = useState(0)
  const [zoom, setZoom] = useState(1)
  const [cropToBlock, setCropToBlock] = useState(false)
  const closeButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!sheet) return
    const previous = document.activeElement
    closeButton.current?.focus({ preventScroll: true })
    return () => {
      if (previous instanceof HTMLElement) previous.focus({ preventScroll: true })
    }
  }, [sheet])
  const pageBlock = target.block?.pageNumber === pageNumber ? target.block : undefined
  function goToPage(next: number) {
    setPageNumber(Math.max(1, Math.min(note.total, next)))
    setCropToBlock(false)
  }
  return (
    <aside
      className="reader"
      inert={covered}
      role={sheet ? 'dialog' : undefined}
      aria-modal={sheet || undefined}
      aria-label="Kaynak okuyucu"
    >
      <div className="readerHead row">
        <BookOpen />
        <div className="grow">
          <small>Kaynak okuyucu</small>
          <h3 title={note.name}>{note.name}</h3>
        </div>
        <button ref={closeButton} className="icon" onClick={close} aria-label="Okuyucuyu kapat">
          <X />
        </button>
      </div>
      <div className="row toolbar">
        <button
          className="icon"
          aria-label="Önceki sayfa"
          disabled={pageNumber <= 1}
          onClick={() => goToPage(pageNumber - 1)}
        >
          <ChevronLeft />
        </button>
        <input
          aria-label="Sayfa"
          key={pageNumber}
          defaultValue={pageNumber}
          inputMode="numeric"
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
          }}
          onBlur={(e) => {
            const nextPage = Number(e.target.value)
            if (Number.isInteger(nextPage) && nextPage > 0 && nextPage <= note.total)
              goToPage(nextPage)
            else e.target.value = String(pageNumber)
          }}
        />{' '}
        / {note.total}
        <button
          className="icon"
          aria-label="Sonraki sayfa"
          disabled={pageNumber >= note.total}
          onClick={() => goToPage(pageNumber + 1)}
        >
          <ChevronRight />
        </button>
        <div className="grow" />
        <button
          className="icon"
          aria-label="Uzaklaştır"
          disabled={zoom <= 0.5}
          onClick={() => setZoom(zoom - 0.25)}
        >
          <Minus />
        </button>
        <button
          className="reset"
          aria-label="Ölçeği sıfırla"
          title="Ölçeği sıfırla"
          onClick={() => setZoom(1)}
        >
          %{zoom * 100}
        </button>
        <button
          className="icon"
          aria-label="Yakınlaştır"
          disabled={zoom >= 4}
          onClick={() => setZoom(zoom + 0.25)}
        >
          <Plus />
        </button>
        <button
          className="icon"
          aria-label="Döndür"
          onClick={() => setRotation((rotation + 90) % 360)}
        >
          <RotateCw />
        </button>
      </div>
      <Shortcuts
        view={note.exam ? 'exam' : 'reader'}
        source={pageBlock ? refOf(pageBlock) : pageRef(note, pageNumber)}
      />
      <div className="pageScroll">
        <Paper
          key={pageNumber + '-' + cropToBlock}
          note={note}
          block={pageBlock}
          pageNumber={pageNumber}
          zoom={zoom}
          angle={rotation}
          cropToBlock={cropToBlock}
        />
      </div>
      <div className="row readerFoot between">
        {target.block && (
          <button
            className="outline"
            onClick={() => {
              setPageNumber(target.page)
              setCropToBlock(!cropToBlock)
              setZoom(1)
            }}
          >
            {cropToBlock ? <Maximize2 /> : <Scan />}
            {cropToBlock ? 'Tam sayfa' : pageBlock ? 'Kesite dön' : 'Kaynağa dön'}
          </button>
        )}
        {pageBlock && <small>{locationOf(pageBlock.rects)}</small>}
        <button onClick={() => edit(note, pageNumber)}>Bölgeler</button>
      </div>
    </aside>
  )
}
