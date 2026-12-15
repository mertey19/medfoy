import { useRef, useState, useEffect } from 'react'
import { Download, FileUp, LoaderCircle } from 'lucide-react'
import { Modal } from './Common'
import { Models, type ModelIndex } from './Models'
import { backup, restoreBackup } from '@/lib/backup'
import { size, errorText } from '@/lib/types'
import { classroomEnabled } from '@/lib/features'
export function Settings({
  index,
  close,
  hasPersistentStorage,
  onPersistenceChange,
  restored,
}: {
  index: ModelIndex
  close: () => void
  hasPersistentStorage?: boolean
  onPersistenceChange: (v: boolean) => void
  restored: () => void
}) {
  const [storageEstimate, setStorageEstimate] = useState('')
  const [isWorking, setIsWorking] = useState(false)
  const [message, setMessage] = useState('')
  const [offlineReady, setOfflineReady] = useState(false)
  const backupInput = useRef<HTMLInputElement>(null)
  useEffect(() => {
    navigator.storage
      ?.estimate?.()
      .then((estimate) =>
        setStorageEstimate(
          estimate.quota
            ? size(estimate.quota - (estimate.usage ?? 0)) + ' yaklaşık boş alan'
            : 'Kota bilgisi yok.',
        ),
      )
      .catch(() => {})
    if ('serviceWorker' in navigator)
      navigator.serviceWorker.ready.then(() => setOfflineReady(true)).catch(() => {})
  }, [])
  async function runBackupAction(action: () => Promise<void | string>) {
    setIsWorking(true)
    setMessage('')
    try {
      setMessage((await action()) || 'Yedek dosyası hazırlandı.')
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError'))
        setMessage(
          err instanceof Error && err.name === 'ZodError'
            ? 'Yedek biçimi geçersiz.'
            : errorText(err),
        )
    } finally {
      setIsWorking(false)
    }
  }
  return (
    <Modal title="Ayarlar ve yedekleme" close={close}>
      <h3>Bu cihazda saklama</h3>
      <p>
        Notlar ve geçmiş bu tarayıcı profiline bağlıdır. Site verilerini temizlersen silinir.
        Yedekler şifrelenmez, güvenli bir yerde tut.
      </p>
      <small>
        {storageEstimate} · {hasPersistentStorage ? 'Kalıcı izin verildi' : 'Standart depolama'} ·{' '}
        {offlineReady ? 'Çevrimdışı bileşenler hazır' : 'Çevrimdışı kurulum doğrulanmadı'}
      </small>
      {!hasPersistentStorage && (
        <button
          className="outline"
          disabled={isWorking}
          onClick={() =>
            runBackupAction(async () => {
              const granted = (await navigator.storage?.persist?.()) ?? false
              onPersistenceChange(granted)
              return granted ? 'Kalıcı izin verildi.' : 'Tarayıcı kalıcı izin vermedi.'
            })
          }
        >
          Kalıcı depolama iste
        </button>
      )}
      <h3>Yedek al veya geri yükle</h3>
      <div className="row wrap">
        <button
          className="primary"
          disabled={isWorking}
          onClick={() => runBackupAction(() => backup(true))}
        >
          <Download />
          Tam yedek
        </button>
        <button
          className="outline"
          disabled={isWorking}
          onClick={() => runBackupAction(() => backup(false))}
        >
          <Download />
          Dizin ve geçmiş
        </button>
        <button
          className="outline"
          disabled={isWorking}
          onClick={() => backupInput.current?.click()}
        >
          <FileUp />
          Geri yükle
        </button>
        <input
          ref={backupInput}
          type="file"
          hidden
          accept=".mfy"
          aria-label="Yedek dosyası"
          onChange={(e) => {
            const backupFile = e.target.files?.[0]
            if (backupFile)
              void runBackupAction(async () => {
                const result = await restoreBackup(backupFile)
                restored()
                return result
              })
            e.target.value = ''
          }}
        />
      </div>
      <small>
        Tam yedek orijinalleri de içerir. Küçük yedekte aynı dosyaları yeniden seçmen gerekir.
        Belgeler SHA-256 özetiyle doğrulanır. Denemeler, maskeler, planlar, ses bağlantıları ve
        sürüm kayıtları dahildir.{' '}
        {classroomEnabled
          ? 'Sınıf oturumu, kuyruk ve modeller yedeklenmez.'
          : 'İndirilen modeller yedeklenmez.'}
      </small>
      {isWorking && (
        <div className="row">
          <LoaderCircle className="spin" />
          İşleniyor…
        </div>
      )}
      {message && <p role="status">{message}</p>}
      <Models index={index} />
    </Modal>
  )
}
