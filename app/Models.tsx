import { useCallback, useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Check, Download, LoaderCircle, Search } from 'lucide-react'
import { db } from '@/lib/storage'
import { buildVectors, clearModel, models, type Model } from '@/lib/models'
import { errorText, type Note } from '@/lib/types'
import { Modal } from './Common'

type Update = { kind: Model; status: string; busy: boolean; failed?: boolean; paused?: boolean }

// Keep progress in the workspace so closing settings doesn't cancel setup.
// Never start a remote download in response to a library change.
export function useModelIndex(notes: Note[]) {
  const preferences = useLiveQuery(() => db.prefs.bulkGet(['text', 'vision']))
  const text = !!preferences?.[0]
  const vision = !!preferences?.[1]
  const [update, setUpdate] = useState<Update>()
  const indexing = useRef<AbortController | undefined>(undefined)
  const finished = useRef<string | undefined>(undefined)
  const scanning = notes.some((n) => n.state === 'indexing')
  const revision = notes
    .filter((n) => n.state === 'ready' && n.store !== 'missing')
    .map((n) => [n.id, n.hash, n.ready, n.textRevision ?? 0].join(':'))
    .join(',')
  const run = useCallback(
    async (kind: Model, action: 'install' | 'remove' | 'sync') => {
      const progress = (status: string) => setUpdate({ kind, status, busy: true })
      const controller = new AbortController()
      indexing.current = controller
      progress('Hazırlanıyor…')
      try {
        const prepare = async () => {
          if (action === 'remove') {
            await clearModel(kind)
            if (kind === 'text') finished.current = undefined
            return 'Model kaldırıldı.'
          }
          const count = await buildVectors(kind, progress, {
            automatic: action === 'sync',
            signal: controller.signal,
          })
          if (kind === 'text') finished.current = revision
          return (
            models[kind].name +
            ' · ' +
            count +
            (kind === 'text' ? ' sayfa dizinde' : ' bölge dizinde')
          )
        }
        const status = navigator.locks
          ? await navigator.locks.request('medfoy:heavy', prepare)
          : await prepare()
        setUpdate({ kind, status, busy: false })
      } catch (error) {
        if (kind === 'text') finished.current = revision
        if (controller.signal.aborted)
          setUpdate({
            kind,
            status: 'Hazırlık duraklatıldı. Hazır sayfalarda arayabilirsin.',
            paused: true,
            busy: false,
          })
        else setUpdate({ kind, status: errorText(error), failed: true, busy: false })
      } finally {
        indexing.current = undefined
      }
    },
    [revision],
  )
  useEffect(() => {
    if (!text || !revision || scanning || update?.busy || finished.current === revision) return
    const timer = setTimeout(() => void run('text', 'sync'), 300)
    return () => clearTimeout(timer)
  }, [text, revision, scanning, update?.busy, run])
  return { text, vision, update, run, scanning, pause: () => indexing.current?.abort() }
}

export type ModelIndex = ReturnType<typeof useModelIndex>

export function SearchModel({ index }: { index: ModelIndex }) {
  const [open, setOpen] = useState(false)
  const { text, update, scanning } = index
  const current = update?.kind === 'text' ? update : undefined
  const preparing = current?.busy
  return (
    <>
      <button className="semanticControl" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        {preparing ? (
          <LoaderCircle className="spin" />
        ) : text && !current?.failed && !current?.paused ? (
          <Check />
        ) : (
          <Search />
        )}
        {preparing
          ? current.status
          : current?.paused
            ? 'Dizin duraklatıldı'
            : current?.failed
              ? 'Anlam aramasını denetle'
              : text
                ? 'Anlam araması açık'
                : 'Anlam araması'}
      </button>
      {open && (
        <Modal title="Anlam araması" close={() => setOpen(false)}>
          <p>
            Konuyu kendi kelimelerinle tarif et. MedFöy hem yazdığın ifadeyi hem de benzer anlam
            taşıyan bölümleri arar. Bulduğu kesiti asıl sayfada kontrol edebilirsin.
          </p>
          <div className="modelInfo">
            <strong>
              {models.text.name} · ~{models.text.size} MB
            </strong>
            <small>
              Ücretsiz model Hugging Face üzerinden indirilir. Arama ve dizinleme cihazında yapılır.
              Bu arama için notların ve soruların cihazından çıkmaz.
            </small>
          </div>
          {scanning && <small>Yeni notlar, tarama tamamlandığında hazırlanacak.</small>}
          {current && <p role="status">{current.status}</p>}
          {text && !preparing && !current?.paused && (
            <small>
              Yeni notlar ve düzenlediğin sayfalar otomatik eklenir. Modeli ayarlardan
              kaldırabilirsin.
            </small>
          )}
          {(!text || current?.failed) && (
            <button
              className="primary"
              disabled={update?.busy}
              onClick={() => index.run('text', 'install')}
            >
              <Download />
              {current?.failed ? 'Yeniden dene' : 'İndir ve etkinleştir'}
            </button>
          )}
          {preparing && (
            <small>
              Bu pencereyi kapatıp arama yapabilirsin. Hazırlık bitene kadar sekmeyi açık tut.
            </small>
          )}
          {text && preparing && (
            <button className="outline" onClick={index.pause}>
              Hazırlığı duraklat
            </button>
          )}
          {text && current?.paused && (
            <button className="primary" onClick={() => index.run('text', 'sync')}>
              Kaldığı yerden devam et
            </button>
          )}
          {text && !current?.failed && (
            <button className="outline" onClick={() => setOpen(false)}>
              Aramaya dön
            </button>
          )}
        </Modal>
      )}
    </>
  )
}

export function Models({ index }: { index: ModelIndex }) {
  return (
    <>
      <h3>Yerel arama modelleri</h3>
      <small>
        Modeller Hugging Face üzerinden indirilir. Anlam araması yeni ve düzeltilen sayfaları
        otomatik hazırlar. Görseller için dizini elle güncelle.
      </small>
      {(Object.keys(models) as Model[]).map((kind) => {
        const model = models[kind],
          enabled = index[kind]
        return (
          <div key={kind} className="row wrap">
            <div className="grow">
              <strong>{model.name}</strong>
              <small>
                {enabled ? 'Yüklü' : 'Yüklü değil'} · ~{model.size} MB
              </small>
            </div>
            {enabled && (
              <button disabled={index.update?.busy} onClick={() => index.run(kind, 'remove')}>
                Kaldır
              </button>
            )}
            <button
              className="outline"
              disabled={index.update?.busy}
              onClick={() => index.run(kind, 'install')}
            >
              {enabled ? 'Dizini güncelle' : 'İndir ve dizinle'}
            </button>
          </div>
        )
      })}
      {index.update && <p role="status">{index.update.status}</p>}
    </>
  )
}
