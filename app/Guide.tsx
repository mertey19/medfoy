import { useEffect, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, Download, ZoomIn, ZoomOut } from 'lucide-react'
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import { openPdf, raster } from '@/lib/pdf'
import { siteOrigin } from '@/supabase/functions/_shared/origins'
import { Modal } from './Common'
import styles from './Guide.module.css'

const guideUrl = '/runtime/guide.data'

type GuideLink = {
  id: string
  subtype: string
  rect: number[]
  url?: string
  dest?: [{ num: number; gen: number }, ...unknown[]]
}

// Use the guide's own outline and link rectangles, including its contents and footer arrows.
async function readPage(pdf: PDFDocumentProxy, page: PDFPageProxy) {
  const viewport = page.getViewport({ scale: 1 })
  const [canvas, text, annotations] = await Promise.all([
    raster(page, 1200),
    page.getTextContent(),
    page.getAnnotations() as Promise<GuideLink[]>,
  ])
  const links = await Promise.all(
    annotations
      .filter((a) => a.subtype === 'Link' && (a.dest || a.url === siteOrigin + '/'))
      .map(async ({ id, rect, dest }) => {
        const [x1, y1] = viewport.convertToViewportPoint(rect[0], rect[1])
        const [x2, y2] = viewport.convertToViewportPoint(rect[2], rect[3])
        return {
          id,
          target: dest ? (await pdf.getPageIndex(dest[0])) + 1 : null,
          style: {
            left: (100 * Math.min(x1, x2)) / viewport.width + '%',
            top: (100 * Math.min(y1, y2)) / viewport.height + '%',
            width: (100 * Math.abs(x1 - x2)) / viewport.width + '%',
            height: (100 * Math.abs(y1 - y2)) / viewport.height + '%',
          },
        }
      }),
  )
  return {
    canvas,
    links,
    text: text.items.map((item) => ('str' in item ? item.str : '')).join(' '),
  }
}

export function Guide({ close, children }: { close: () => void; children: ReactNode }) {
  const [attempt, retry] = useState(0)
  return (
    <GuideReader key={attempt} close={close} retry={() => retry(attempt + 1)}>
      {children}
    </GuideReader>
  )
}

function GuideReader({
  close,
  retry,
  children,
}: {
  close: () => void
  retry: () => void
  children: ReactNode
}) {
  const [book, setBook] = useState<{ pdf: PDFDocumentProxy; titles: string[] }>()
  const [downloadUrl, setDownloadUrl] = useState<string>()
  const [number, setNumber] = useState(1)
  const [sheet, setSheet] = useState<Awaited<ReturnType<typeof readPage>> & { number: number }>()
  const [failed, setFailed] = useState(false)
  const [quick, setQuick] = useState(false)
  const [zoom, setZoom] = useState(false)

  useEffect(() => {
    const request = new AbortController()
    let pdf: PDFDocumentProxy | undefined
    let url: string | undefined
    async function load() {
      const response = await fetch(guideUrl, { signal: request.signal })
      if (!response.ok || response.status === 204) throw Error('Kılavuz indirilemedi.')
      const blob = await response.blob()
      if (request.signal.aborted) return
      // Use the loaded PDF even offline. The CDN may override download names for .data files.
      url = URL.createObjectURL(blob.slice(0, blob.size, 'application/pdf'))
      setDownloadUrl(url)
      pdf = await openPdf(blob)
      if (request.signal.aborted) return pdf.loadingTask.destroy()
      const outline = await pdf.getOutline()
      if (!request.signal.aborted) {
        const titles = Array.from(
          { length: pdf.numPages },
          (_, i) => outline?.[i]?.title ?? 'Sayfa ' + (i + 1),
        )
        setBook({ pdf, titles })
      }
    }
    load().catch(() => {
      if (!request.signal.aborted) setFailed(true)
    })
    return () => {
      request.abort()
      if (url) URL.revokeObjectURL(url)
      void pdf?.loadingTask.destroy()
    }
  }, [])

  useEffect(() => {
    if (!book) return
    let active = true
    async function render(pdf: PDFDocumentProxy) {
      const page = await pdf.getPage(number)
      if (!active) return
      try {
        const result = await readPage(pdf, page)
        if (active) setSheet({ ...result, number })
      } finally {
        page.cleanup()
      }
    }
    render(book.pdf).catch(() => {
      if (active) setFailed(true)
    })
    return () => {
      active = false
    }
  }, [book, number])

  useEffect(() => {
    if (!book || quick || failed) return
    const last = book.titles.length
    function changePage(event: KeyboardEvent) {
      if (
        event.target instanceof HTMLSelectElement ||
        event.altKey ||
        event.metaKey ||
        event.ctrlKey
      )
        return
      if (event.key === 'ArrowLeft') setNumber((n) => Math.max(1, n - 1))
      if (event.key === 'ArrowRight') setNumber((n) => Math.min(last, n + 1))
    }
    window.addEventListener('keydown', changePage)
    return () => window.removeEventListener('keydown', changePage)
  }, [book, quick, failed])

  return (
    <Modal
      className={styles.guide}
      title={quick ? 'Kısa yardım' : 'Kullanım kılavuzu'}
      close={close}
      actions={
        <a
          className={styles.download}
          href={downloadUrl ?? '/MedFoy-Kullanim-Kilavuzu.pdf'}
          download="MedFoy-Kullanim-Kilavuzu.pdf"
          aria-label="PDF indir"
          title="PDF indir"
        >
          <Download />
          <span>PDF indir</span>
        </a>
      }
    >
      <div
        key={number}
        className={styles.viewport}
        hidden={quick}
        tabIndex={0}
        role="region"
        aria-label="Kılavuz sayfası"
      >
        {failed ? (
          <div className={styles.message}>
            <p role="alert">Kılavuz açılamadı. Bağlantını kontrol edip tekrar dene.</p>
            <button className="outline" onClick={retry}>
              Tekrar dene
            </button>
          </div>
        ) : sheet?.number === number && book ? (
          <div className={styles.page} data-zoom={zoom}>
            <div
              aria-hidden="true"
              ref={(node) => {
                node?.replaceChildren(sheet.canvas)
              }}
            />
            <span className="srOnly">{sheet.text}</span>
            {sheet.links.map(({ id, target, style }) => (
              <button
                key={id}
                className={styles.link}
                style={style}
                aria-label={target ? book.titles[target - 1] + ', sayfa ' + target : 'MedFöy’e dön'}
                onClick={() => (target ? setNumber(target) : close())}
              />
            ))}
          </div>
        ) : (
          <div className={styles.message} role="status">
            Kılavuz açılıyor…
          </div>
        )}
      </div>
      {quick && <div className={styles.quick}>{children}</div>}
      <div className={styles.toolbar}>
        <button onClick={() => setQuick(!quick)}>
          {quick ? (
            <>
              <ChevronLeft /> Kılavuza dön
            </>
          ) : (
            'Kısa yardım'
          )}
        </button>
        {book && !quick && !failed && (
          <>
            <div className={styles.pager}>
              <button
                className="icon"
                aria-label="Önceki sayfa"
                disabled={number === 1}
                onClick={() => setNumber(number - 1)}
              >
                <ChevronLeft />
              </button>
              <label className={styles.picker}>
                <span aria-hidden="true">
                  {number} / {book.titles.length}
                </span>
                <ChevronDown />
                <select
                  aria-label="Sayfaya git"
                  value={number}
                  onChange={(event) => setNumber(Number(event.target.value))}
                >
                  {book.titles.map((title, i) => (
                    <option key={i} value={i + 1}>
                      {i + 1} · {title}
                    </option>
                  ))}
                </select>
              </label>
              <button
                className="icon"
                aria-label="Sonraki sayfa"
                disabled={number === book.titles.length}
                onClick={() => setNumber(number + 1)}
              >
                <ChevronRight />
              </button>
            </div>
            <button
              className="icon"
              aria-label={zoom ? 'Sayfayı sığdır' : 'Yakınlaştır'}
              onClick={() => setZoom(!zoom)}
            >
              {zoom ? <ZoomOut /> : <ZoomIn />}
            </button>
            <span className="srOnly" aria-live="polite">
              {number}. sayfa, {book.titles[number - 1]}
            </span>
          </>
        )}
      </div>
    </Modal>
  )
}
