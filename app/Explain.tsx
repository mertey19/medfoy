import { useState, useRef, useEffect } from 'react'
import { MessageSquareText, ChevronRight, LoaderCircle } from 'lucide-react'
import { Modal } from './Common'
import { payload, verified, insufficient, type Answer, type Payload } from '@/lib/claims'
import { type Hit, type Note, errorText } from '@/lib/types'
import { cropFor } from '@/lib/geometry'
import { paint } from '@/lib/pdf'
import { db } from '@/lib/storage'

type EvidenceItem = Payload['evidence'][number] & { index: number; selected: boolean }
export function Explain({
  hits,
  index,
  notes,
  mode,
  question,
  stem,
  hint,
  select,
}: {
  hits: Hit[]
  index: number
  notes: Note[]
  mode: Payload['mode']
  question: string
  stem: string
  hint: boolean
  select: (i: number) => void
}) {
  const [evidenceItems, setEvidenceItems] = useState<EvidenceItem[]>([])
  const [imageBase64, setImageBase64] = useState('')
  const [includeImage, setIncludeImage] = useState(false)
  const [error, setError] = useState('')
  const [isSending, setIsSending] = useState(false)
  const [answer, setAnswer] = useState<Answer>()
  const [elapsedSeconds, setElapsedSeconds] = useState(0)
  const pendingRequest = useRef<AbortController | undefined>(undefined)
  const accessCodeInput = useRef<HTMLInputElement>(null)
  const activeBlock = hits[index].block,
    sourceNote = notes.find(
      (n) => n.id === activeBlock.documentId && n.hash === activeBlock.versionHash,
    )
  const otherHits = hits.map((_, i) => i).filter((i) => i !== index)
  const hitOrder = [index, ...otherHits.slice(0, 2)]
  const crop = cropFor(activeBlock.rects, activeBlock.width / activeBlock.height)
  const canSend =
    sourceNote &&
    sourceNote.store !== 'missing' &&
    activeBlock.rects.length > 0 &&
    crop.width * crop.height < 0.78
  useEffect(() => () => pendingRequest.current?.abort(), [])
  async function previewEvidence() {
    setError('')
    setImageBase64('')
    setIncludeImage(false)
    const evidence = await Promise.all(
      hitOrder.map(async (hitIndex, position) => {
        const block = hits[hitIndex].block
        const saved = (await db.pages.get(block.documentId + '.' + block.pageNumber))?.blocks.find(
          (entry) =>
            entry.evidenceId === block.evidenceId && entry.versionHash === block.versionHash,
        )
        if (!saved) throw Error('Bu sürüm artık bulunamıyor.')
        const text = [saved.context.slice(0, 310), saved.text.slice(0, 820)]
          .filter(Boolean)
          .join('\n')
        return { index: hitIndex, id: 'e_' + (position + 1), text, selected: position === 0 }
      }),
    )
    setEvidenceItems(evidence)
  }
  async function attachCrop() {
    if (!canSend) return
    const canvas = await paint(sourceNote, activeBlock.pageNumber, 890, crop, 0)
    if (canvas.height > 1200 || canvas.width * canvas.height > 1100000) {
      setError('Bu kesit çok büyük. Daha küçük bir bölge seç.')
      return
    }
    const base64 = canvas.toDataURL('image/jpeg', 0.78).split(',')[1]
    if (!base64 || base64.length > 400000) {
      setError('Kesit gönderim sınırını aşıyor.')
      return
    }
    setImageBase64(base64)
    setIncludeImage(true)
  }
  function cancelRequest() {
    pendingRequest.current?.abort()
    setEvidenceItems([])
    setError('')
    setIsSending(false)
  }
  async function sendRequest() {
    const result = payload.safeParse({
      question,
      stem,
      mode,
      hint,
      evidence: evidenceItems
        .filter((item) => item.selected)
        .map((item) => ({
          id: item.id,
          text: item.text,
          ...(item.index === index && includeImage && imageBase64 ? { image: imageBase64 } : {}),
        })),
    })
    if (!result.success) {
      setError('Metin içeren kanıt seç veya uygun bir görsel kesiti ekle.')
      return
    }
    const abortController = new AbortController()
    pendingRequest.current = abortController
    const startedAt = performance.now()
    setIsSending(true)
    setError('')
    try {
      const response = await fetch('/api/explain', {
        method: 'POST',
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          ...(accessCodeInput.current?.value
            ? { Authorization: 'Bearer ' + accessCodeInput.current.value }
            : {}),
        },
        body: JSON.stringify(result.data),
        signal: AbortSignal.any([abortController.signal, AbortSignal.timeout(30000)]),
      })
      if (!response.ok)
        throw Error(
          (
            {
              401: 'Sunucu erişim kodu geçersiz.',
              403: 'Sunucu kökenini kontrol et.',
              429: 'Kota doldu veya istek sürüyor.',
              503: 'Claude sunucusu yapılandırılmamış. Yerel arama açık.',
            } as Record<number, string>
          )[response.status] ?? 'Claude yanıtı alınamadı.',
        )
      const validatedAnswer = verified(await response.json(), result.data)
      if (!abortController.signal.aborted) {
        setAnswer(validatedAnswer)
        setElapsedSeconds((performance.now() - startedAt) / 1000)
        setEvidenceItems([])
      }
    } catch (e) {
      if (!abortController.signal.aborted)
        setError(navigator.onLine ? errorText(e) : 'Bağlantı yok. Yerel sonuçları kullanabilirsin.')
    } finally {
      setIsSending(false)
    }
  }
  return (
    <section className="explain">
      <div className="row between">
        <button
          className="outline"
          onClick={() => previewEvidence().catch((e) => setError(errorText(e)))}
        >
          <MessageSquareText />
          {hint ? 'Claude’dan ipucu al' : mode === 'ask' ? 'Claude’a sor' : 'Claude ile açıkla'}
        </button>
        <button
          className="previewLink"
          onClick={() => previewEvidence().catch((e) => setError(errorText(e)))}
        >
          Gönderilecek içeriği gör
        </button>
      </div>
      {error && !evidenceItems.length && <p role="alert">{error}</p>}
      {answer && (
        <div className="reply">
          <small>
            Claude · {elapsedSeconds.toFixed(1)} sn ·{' '}
            {
              {
                supported: 'Kaynaklı açıklama',
                partial: 'Kısmi destek',
                conflict: 'Çelişen kaynaklar',
                insufficient: 'Eksik kanıt',
              }[answer.status]
            }
          </small>
          {!answer.claims.length && <p>{insufficient}</p>}
          {answer.claims.map((claim, i) => (
            <div key={i}>
              <p>
                {claim.visual ? 'Görsel yorumu · ' : ''}
                {claim.text}
              </p>
              {!hint && claim.quote && <q>{claim.quote}</q>}
              {claim.evidenceIds.map((evidenceId) => (
                <button key={evidenceId} onClick={() => select(hitOrder[+evidenceId.slice(2) - 1])}>
                  Kaynak {evidenceId.slice(2)}
                  <ChevronRight />
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
      {evidenceItems.length > 0 && (
        <Modal title="Gönderilecek içeriği gör" close={cancelRequest}>
          <p>
            Onayladığında bu sunucu, sorunu ve seçtiğin kaynakları arama türü ve ipucu tercihinle
            birlikte Anthropic’e iletir. Hasta verisi veya kimlik bilgisi gönderme.
          </p>
          <div className="excerpt">
            <strong>
              {hint ? 'Yalnız ipucu' : mode === 'ask' ? 'Notlarıma sor' : 'Şıkkı açıkla'}
            </strong>
            <p>{stem}</p>
            <p>{question}</p>
          </div>
          {evidenceItems.map((item, i) => (
            <div className="excerpt" key={item.id}>
              <label className="row">
                <input
                  type="checkbox"
                  disabled={isSending}
                  checked={item.selected}
                  onChange={(e) =>
                    setEvidenceItems(
                      evidenceItems.map((entry) =>
                        entry === item ? { ...entry, selected: e.target.checked } : entry,
                      ),
                    )
                  }
                />
                Kaynak {i + 1}
              </label>
              <p>{item.text || 'Okunabilir metin yok.'}</p>
              {!i && canSend && item.selected && (
                <>
                  {imageBase64 ? (
                    <>
                      <label className="row">
                        <input
                          disabled={isSending}
                          type="checkbox"
                          checked={includeImage}
                          onChange={(e) => setIncludeImage(e.target.checked)}
                        />
                        Bu kesiti gönder
                      </label>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        width="100%"
                        src={'data:image/jpeg;base64,' + imageBase64}
                        alt="Gönderilecek kesit"
                      />
                    </>
                  ) : (
                    <button
                      disabled={isSending}
                      onClick={() => attachCrop().catch((e) => setError(errorText(e)))}
                    >
                      Görsel kesitini ekle
                    </button>
                  )}
                </>
              )}
            </div>
          ))}
          <label>
            Sunucu erişim kodu
            <input
              type="password"
              ref={accessCodeInput}
              autoComplete="off"
              placeholder="MedFöy kodu (API anahtarı girme)"
            />
          </label>
          {error && <p role="alert">{error}</p>}
          <div className="actions">
            <button onClick={cancelRequest}>İptal</button>
            <button
              className="primary"
              disabled={isSending || !evidenceItems.some((e) => e.selected)}
              onClick={sendRequest}
            >
              {isSending ? <LoaderCircle className="spin" /> : null}Onayla ve gönder
            </button>
          </div>
        </Modal>
      )}
    </section>
  )
}
