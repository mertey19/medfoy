import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
self.onmessage = async ({ data: file }: MessageEvent<Blob>) => {
  try {
    const hash = sha256.create()
    for (let i = 0; i < file.size; i += 2 ** 21)
      hash.update(new Uint8Array(await file.slice(i, i + 2 ** 21).arrayBuffer()))
    self.postMessage({ hash: bytesToHex(hash.digest()) })
  } catch {
    self.postMessage({ error: 'Dosya okunamadı. Yeniden seçin.' })
  }
}
