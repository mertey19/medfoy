/// <reference lib="webworker" />
import { upload, uploadLock } from '../lib/scan-upload'
import { supportsScan } from '../lib/features'

const worker = self as unknown as ServiceWorkerGlobalScope
const active = new Map<string, AbortController>()

worker.addEventListener('message', (event) => {
  const data = event.data
  if (
    !supportsScan() ||
    event.origin !== location.origin ||
    !navigator.locks ||
    typeof data?.id !== 'string' ||
    !event.source ||
    !('type' in event.source) ||
    event.source.type !== 'window'
  )
    return
  const { id } = data
  if (data.type === 'medfoy:cancel') {
    active.get(id)?.abort()
    return
  }
  if (data.type !== 'medfoy:upload' || !event.ports[0]) return
  // This event, including the capacity check and every packet, belongs to
  // the worker even if the initiating tab is frozen or destroyed.
  event.waitUntil(
    navigator.locks.request(uploadLock(id), async () => {
      const controller = new AbortController()
      active.set(id, controller)
      try {
        await upload(data, controller.signal, () => event.ports[0].postMessage('claimed'))
      } finally {
        active.delete(id)
        event.ports[0].close()
      }
    }),
  )
})
