import { useState, useEffect, useRef } from 'react'
import type { PointerEvent } from 'react'
import { Crop as CropIcon } from 'lucide-react'
import { columns } from '@/lib/questions'
import { bitmap } from '@/lib/pdf'
import { readText, selectCanvas } from '@/lib/ocr'
import { type Box, all, errorText } from '@/lib/types'
import { clamp } from '@/lib/geometry'
import { Modal } from './Common'
export function Crop({
  file,
  whole,
  close,
  accept,
}: {
  whole: (raw: string, weak: boolean, capture: File) => void
  file: File
  close: () => void
  accept: (text: string, questionStem: string) => void
}) {
  const imageContainer = useRef<HTMLDivElement>(null)
  const [cropBox, setCropBox] = useState<Box>(all)
  const dragOrigin = useRef<{ x: number; y: number } | null>(null)
  const [isRecognizing, setIsRecognizing] = useState(false)
  const [loaded, setLoaded] = useState<File | null>(null)
  const busy = loaded !== file || isRecognizing
  const [error, setError] = useState('')
  const [questionStem, setQuestionStem] = useState('')
  useEffect(() => {
    let gone = false
    const container = imageContainer.current!
    bitmap(file, 1900)
      .then((canvas) => {
        if (gone) return
        container.prepend(canvas)
        setLoaded(file)
      })
      .catch((e) => {
        if (!gone) setError(errorText(e))
      })
    return () => {
      gone = true
      container.querySelector('canvas')?.remove()
    }
  }, [file])
  function point(e: PointerEvent<HTMLDivElement>) {
    const bounds = e.currentTarget.getBoundingClientRect()
    return {
      x: clamp((e.clientX - bounds.left) / bounds.width),
      y: clamp((e.clientY - bounds.top) / bounds.height),
    }
  }
  async function readSelection(part: 'option' | 'stem' | 'all') {
    const canvas = imageContainer.current?.querySelector('canvas')
    if (!canvas || busy) return
    if (cropBox.width < 0.01 || cropBox.height < 0.01) {
      setError('Okunacak alanı genişlet.')
      return
    }
    setIsRecognizing(true)
    setError('')
    try {
      const selection = selectCanvas(canvas, cropBox)
      const { text, spans } = await readText(selection)
      if (!text) throw Error('Metin okunamadı. Alanı genişletip tekrar dene.')
      if (part === 'all') {
        const blob = await new Promise<Blob>((resolve, reject) =>
          selection.toBlob(
            (b) => (b ? resolve(b) : reject(Error('Seçim kaydedilemedi.'))),
            'image/png',
          ),
        )
        return whole(
          spans.length ? columns(spans) : text,
          spans.some((s) => (s.confidence ?? 0) < 75),
          new File([blob], 'Soru kesiti.png', { type: 'image/png' }),
        )
      }
      if (part === 'stem') {
        setQuestionStem(text)
        setCropBox(all)
      } else accept(text, questionStem)
    } catch (e) {
      setError(errorText(e))
    } finally {
      setIsRecognizing(false)
    }
  }
  return (
    <Modal title="Sorudan alan seç" close={close}>
      <p>Okumak istediğin alanın çevresini çiz. Soru kökünü ekleyeceksen önce onu seç.</p>
      {loaded !== file && !error && <small role="status">Görsel hazırlanıyor…</small>}
      <div
        className="cropper"
        ref={imageContainer}
        onPointerDown={(e) => {
          if (busy) return
          e.currentTarget.setPointerCapture(e.pointerId)
          dragOrigin.current = point(e)
          setCropBox({ ...dragOrigin.current, width: 0, height: 0 })
        }}
        onPointerMove={(e) => {
          const origin = dragOrigin.current
          if (!origin) return
          const end = point(e)
          setCropBox({
            x: Math.min(origin.x, end.x),
            y: Math.min(origin.y, end.y),
            width: Math.abs(origin.x - end.x),
            height: Math.abs(origin.y - end.y),
          })
        }}
        onPointerUp={() => (dragOrigin.current = null)}
        onPointerCancel={() => (dragOrigin.current = null)}
      >
        <span
          style={{
            left: cropBox.x * 100 + '%',
            top: cropBox.y * 100 + '%',
            width: cropBox.width * 100 + '%',
            height: cropBox.height * 100 + '%',
          }}
        />
      </div>
      {questionStem && (
        <label>
          Soru kökü
          <textarea value={questionStem} onChange={(e) => setQuestionStem(e.target.value)} />
        </label>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="actions">
        <button className="outline" disabled={busy} onClick={() => readSelection('all')}>
          Tüm soruyu oku
        </button>
        <button disabled={busy} onClick={() => setCropBox(all)}>
          Tümünü seç
        </button>
        <button className="outline" disabled={busy} onClick={() => readSelection('stem')}>
          Kökü oku
        </button>
        <button className="primary" disabled={busy} onClick={() => readSelection('option')}>
          <CropIcon />
          {isRecognizing ? 'Okunuyor…' : 'Şıkkı oku'}
        </button>
      </div>
    </Modal>
  )
}
