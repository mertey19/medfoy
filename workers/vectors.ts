import type * as Transformers from '@huggingface/transformers'
import { db } from '../lib/storage'
import { normalize } from '../lib/terms'
type Lib = typeof Transformers
type Model = 'text' | 'vision'
const names = {
  text: 'Xenova/paraphrase-multilingual-MiniLM-L12-v2',
  vision: 'Xenova/clip-vit-base-patch32',
}
async function load(kind: Model, download: boolean) {
  const path = '/runtime/models/transformers.min.js'
  const lib = (await import(path)) as Lib
  const {
    env,
    pipeline,
    AutoProcessor,
    AutoTokenizer,
    CLIPTextModelWithProjection,
    CLIPVisionModelWithProjection,
    RawImage,
  } = lib
  env.allowLocalModels = !download
  env.allowRemoteModels = download
  env.useBrowserCache = true
  const wasm = env.backends.onnx.wasm!
  wasm.wasmPaths = location.origin + '/runtime/models/'
  wasm.numThreads = 1
  const options = { dtype: 'q8' as const, device: 'wasm' as const }
  const name = names[kind]
  if (kind === 'text') {
    const embed = await pipeline('feature-extraction', name, options)
    return async (s: string) => {
      const tensor = await embed(s.slice(0, 540), { pooling: 'mean', normalize: true })
      return new Float32Array(tensor.data as Float32Array)
    }
  }
  const tokenizer = await AutoTokenizer.from_pretrained(name)
  const processor = await AutoProcessor.from_pretrained(name)
  const text = await CLIPTextModelWithProjection.from_pretrained(name, options)
  const image = await CLIPVisionModelWithProjection.from_pretrained(name, options)
  return async (s: string, blob?: Blob) => {
    if (blob) {
      const input = await processor(await RawImage.fromBlob(blob))
      const out = await image(input)
      return new Float32Array(out.image_embeds.data)
    }
    const labels: Record<string, string> = {
      mavi: 'blue',
      kirmizi: 'red',
      yesil: 'green',
      daire: 'circle',
      yuvarlak: 'round',
      sari: 'yellow',
      sekil: 'figure',
      kalp: 'heart',
      karaciger: 'liver',
      bobrek: 'kidney',
      mikroskop: 'microscope',
      kare: 'square',
      grafik: 'chart',
      goruntu: 'image',
      gorsel: 'image',
    }
    const q = normalize(s)
      .split(' ')
      .slice(0, 40)
      .map((w) => labels[w] ?? w)
      .join(' ')
    const out = await text(tokenizer(q, { padding: true, truncation: true, max_length: 77 }))
    return new Float32Array(out.text_embeds.data)
  }
}
function cosine(a: Float32Array, b: Float32Array) {
  let aa = 0,
    bb = 0,
    ab = 0
  for (let i = 0; i < a.length; i++) {
    aa += a[i] * a[i]
    bb += b[i] * b[i]
    ab += a[i] * b[i]
  }
  return ab / Math.sqrt(aa * bb)
}
type Job = {
  kind: Model
  download?: boolean
  id?: string
  doc?: string
  query?: string
  ids?: string[]
  text?: string
  blob?: Blob
  job: number
}
const models: Partial<Record<Model, ReturnType<typeof load>>> = {}
async function work(data: Job) {
  const { kind, id, doc, ids, query } = data
  const encode = await (models[kind] ??= load(kind, !!data.download))
  if (data.download) return true
  if (id && doc) {
    const value = await encode(data.text ?? '', data.blob)
    await db.transaction('rw', db.notes, db.vectors, async () => {
      if (await db.notes.get(doc))
        await db.vectors.put({ id: kind + ':' + id, documentId: doc, value })
    })
  }
  if (ids && query) {
    const needle = await encode(query),
      limit = kind === 'text' ? 0.51 : 0.225
    const scores: Record<string, number> = {}
    await db.vectors
      .where('documentId')
      .anyOf(ids)
      .each((row) => {
        if (!row.id.startsWith(kind + ':')) return
        const score = cosine(needle, row.value)
        if (score > limit)
          scores[row.id.slice(kind.length + 1)] = 0.6 + (score - limit) * (kind === 'text' ? 6 : 18)
      })
    return scores
  }
}
let sequence = Promise.resolve()
self.onmessage = ({ data }: MessageEvent<Job>) => {
  sequence = sequence
    .then(() => work(data))
    .then((value) => self.postMessage({ job: data.job, value }))
    .catch(() => {
      delete models[data.kind]
      self.postMessage({
        job: data.job,
        error: 'Model açılamadı. Bağlantı, kapasite ve tarayıcı desteğini kontrol et.',
      })
    })
}
