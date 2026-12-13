import { useEffect, useRef, useState, useEffectEvent } from 'react'
import { all, type Block, type Note, errorText } from '@/lib/types'
import { cropFor, turn, relative } from '@/lib/geometry'
import { paint } from '@/lib/pdf'
export function Paper({
  note,
  block,
  pageNumber,
  cropToBlock,
  zoom = 1,
  angle = 0,
  preview = false,
  onPaint,
}: {
  note: Note
  block?: Block
  pageNumber: number
  cropToBlock?: boolean
  zoom?: number
  angle?: number
  preview?: boolean
  onPaint?: () => void
}) {
  const currentNote = useEffectEvent(() => note)
  const pageContainer = useRef<HTMLDivElement>(null)
  const [error, setError] = useState('')
  const active =
    block &&
    block.versionHash === note.hash &&
    block.documentId === note.id &&
    block.pageNumber === pageNumber
      ? block
      : undefined
  const crop =
    cropToBlock && active ? turn(cropFor(active.rects, active.width / active.height), angle) : all
  const { x, y, width, height } = crop
  useEffect(() => {
    const container = pageContainer.current!
    let controller: AbortController | undefined
    let previousWidth = 0
    const render = () => {
      const pixelWidth = Math.ceil(
        container.clientWidth * Math.min(2.5, window.devicePixelRatio || 1),
      )
      if (pixelWidth === previousWidth) return
      if (!pixelWidth) {
        controller?.abort()
        container.querySelector('canvas')?.remove()
        previousWidth = 0
        return
      }
      previousWidth = pixelWidth
      controller?.abort()
      controller = new AbortController()
      const signal = controller.signal
      paint(
        currentNote(),
        pageNumber,
        preview ? Math.min(pixelWidth, 340) : Math.max(pixelWidth, cropToBlock ? 900 : 1100),
        { x, y, width, height },
        angle,
        signal,
      )
        .then((canvas) => {
          if (signal.aborted) return
          setError('')
          container.querySelector('canvas')?.remove()
          container.style.aspectRatio = canvas.width + ' / ' + canvas.height
          container.prepend(canvas)
          canvas.setAttribute('aria-label', 'Orijinal sayfa ' + pageNumber)
          if (!cropToBlock && active?.rects.length) {
            const scroller = container.parentElement!
            const firstHighlight = relative(turn(active.rects[0], angle), { x, y, width, height })
            scroller.scrollLeft =
              (firstHighlight.x + firstHighlight.width / 2) * container.offsetWidth -
              scroller.clientWidth / 2
            scroller.scrollTop =
              (firstHighlight.y + firstHighlight.height / 2) * container.offsetHeight -
              scroller.clientHeight / 2 +
              container.offsetTop
          }
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              if (!signal.aborted) onPaint?.()
            }),
          )
        })
        .catch((e) => {
          if (!signal.aborted) setError(errorText(e))
        })
    }
    const observer = new ResizeObserver(render)
    observer.observe(container)
    render()
    return () => {
      controller?.abort()
      observer.disconnect()
      container.querySelector('canvas')?.remove()
    }
  }, [
    note.hash,
    note.id,
    note.store,
    pageNumber,
    cropToBlock,
    angle,
    active,
    x,
    y,
    width,
    height,
    preview,
    onPaint,
  ])
  return (
    <div
      className="paper"
      data-page={pageNumber}
      data-testid={cropToBlock ? 'crop' : 'full'}
      ref={pageContainer}
      style={{ width: 100 * zoom + '%' }}
    >
      {error && <p role="alert">{error}</p>}
      {active?.rects.map((box, i) => {
        const highlightBounds = relative(turn(box, angle), crop)
        return (
          <span
            key={i}
            className="highlight"
            style={{
              left: highlightBounds.x * 100 + '%',
              top: highlightBounds.y * 100 + '%',
              width: highlightBounds.width * 100 + '%',
              height: highlightBounds.height * 100 + '%',
            }}
          />
        )
      })}
    </div>
  )
}
