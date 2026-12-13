import { useState, useRef, useEffect } from 'react'
import { problem } from './Desk'
export type Task = {
  signal: AbortSignal
  step: (count: number, total: number, label?: string) => void
}
export function useWork() {
  const activeTask = useRef<AbortController | null>(null)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [progress, setProgress] = useState(0)
  useEffect(() => () => activeTask.current?.abort(), [])
  async function run(task: (job: Task) => Promise<void>) {
    if (activeTask.current) return
    const abortController = new AbortController()
    activeTask.current = abortController
    setBusy(true)
    setProgress(0)
    setStatus('Cihazın işlem sırası bekleniyor…')
    try {
      const job = {
        signal: abortController.signal,
        step: (count: number, total: number, label = '') => {
          abortController.signal.throwIfAborted()
          setProgress(total ? count / total : 0)
          setStatus(label + ' ' + Math.round(count) + ' / ' + Math.round(total))
        },
      }
      await navigator.locks.request(
        'medfoy:heavy',
        { signal: abortController.signal },
        async () => {
          await task(job)
        },
      )
      if (!abortController.signal.aborted) setStatus('')
    } catch (e) {
      if (!abortController.signal.aborted) setStatus(problem(e))
    } finally {
      setBusy(false)
      activeTask.current = null
    }
  }
  function stop(pause: boolean) {
    activeTask.current?.abort()
    setStatus(
      pause
        ? 'Durduruldu. Tamamlanan parçalar korundu. Devam etmek için işlemi yeniden başlat.'
        : 'İşlem iptal edildi.',
    )
  }
  return {
    run,
    busy,
    panel: (
      <>
        {status && <p role="status">{status}</p>}
        {busy && (
          <div className="row wrap">
            <progress value={progress} max={1} />
            <button onClick={() => stop(true)}>Duraklat</button>
            <button onClick={() => stop(false)}>İptal et</button>
          </div>
        )}
      </>
    ),
  }
}
