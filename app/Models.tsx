import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '@/lib/storage'
import { buildVectors, clearModel, models, type Model } from '@/lib/models'
import { errorText } from '@/lib/types'
export function Models() {
  const preferences = useLiveQuery(() => db.prefs.toArray()) ?? []
  const [status, setStatus] = useState('')
  const [isUpdating, setIsUpdating] = useState(false)
  return (
    <>
      <h3>Yerel arama modelleri</h3>
      <small>
        İsteğe bağlı modeller Hugging Face üzerinden indirilir. Notlar cihazda işlenir. Yeni
        belgeler veya düzeltmeler için dizini güncelle. Kurulum sırasında pencereyi açık tut.
      </small>
      {(Object.keys(models) as Model[]).map((modelId) => {
        const model = models[modelId],
          isEnabled = preferences.some((preference) => preference.key === modelId)
        return (
          <div key={modelId} className="row wrap">
            <div className="grow">
              <strong>{model.name}</strong>
              <small>
                {isEnabled ? 'Yüklü' : 'Yüklü değil'} · ~{model.size} MB
              </small>
            </div>
            {isEnabled && (
              <button
                disabled={isUpdating}
                onClick={async () => {
                  setIsUpdating(true)
                  try {
                    await clearModel(modelId)
                    setStatus('Model kaldırıldı.')
                  } catch (e) {
                    setStatus(errorText(e))
                  } finally {
                    setIsUpdating(false)
                  }
                }}
              >
                Kaldır
              </button>
            )}
            <button
              className="outline"
              disabled={isUpdating}
              onClick={async () => {
                setIsUpdating(true)
                try {
                  const count = await navigator.locks.request('medfoy:heavy', () =>
                    buildVectors(modelId, setStatus),
                  )
                  setStatus(model.name + ' · ' + count + ' bölge dizinde')
                } catch (e) {
                  setStatus(errorText(e))
                } finally {
                  setIsUpdating(false)
                }
              }}
            >
              {isEnabled ? 'Dizini güncelle' : 'İndir ve dizinle'}
            </button>
          </div>
        )
      })}
      {status && <p role="status">{status}</p>}
    </>
  )
}
