import type * as Transformers from '@huggingface/transformers'
async function load(download: boolean) {
  const path = '/runtime/models/transformers.min.js'
  const { pipeline, env } = (await import(path)) as typeof Transformers
  env.allowLocalModels = !download
  env.allowRemoteModels = download
  env.useBrowserCache = true
  const wasm = env.backends.onnx.wasm!
  wasm.wasmPaths = location.origin + '/runtime/models/'
  wasm.numThreads = 1
  return pipeline('automatic-speech-recognition', 'Xenova/whisper-tiny', {
    device: 'wasm',
    dtype: 'q8',
    progress_callback: (item) => {
      if (item.status === 'progress')
        self.postMessage({
          status: 'progress',
          loaded: item.loaded,
          total: item.total,
          file: item.file,
        })
    },
  })
}
let engine: ReturnType<typeof load> | undefined
self.onmessage = async ({
  data,
}: {
  data: { download?: boolean; audio?: Float32Array; lang: string }
}) => {
  try {
    const asr = await (engine ??= load(!!data.download))
    if (!data.audio) {
      self.postMessage({ status: 'ready' })
      return
    }
    const r = await asr(data.audio, {
      language: data.lang,
      task: 'transcribe',
      return_timestamps: true,
      do_sample: false,
    })
    const result = Array.isArray(r) ? r[0] : r
    self.postMessage({ status: 'done', chunks: result.chunks ?? [], text: result.text })
  } catch (e) {
    engine = undefined
    self.postMessage({
      status: 'error',
      error: e instanceof Error ? e.message.slice(0, 180) : 'Model açılamadı.',
    })
  }
}
