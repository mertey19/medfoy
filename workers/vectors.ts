import type * as Transformers from '@huggingface/transformers'
import { db, vectorPage } from '../lib/database'
import { semanticPassages } from '../lib/search-passages'
import { normalize } from '../lib/terms'
type Lib = typeof Transformers
type Model = 'text' | 'vision'
const names = {
  text: 'Xenova/paraphrase-multilingual-MiniLM-L12-v2',
  vision: 'Xenova/clip-vit-base-patch32',
}
type Encode = (input: string[], blob?: Blob) => Promise<Float32Array>
async function load(kind: Model, download: boolean, job: number): Promise<Encode> {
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
  const sizes = new Map<string, number>()
  let lastMB = 0
  const options = {
    dtype: 'q8' as const,
    device: 'wasm' as const,
    progress_callback: (event: { status: string; file?: string; loaded?: number }) => {
      if (!download || event.status !== 'progress' || !event.file || !event.loaded) return
      sizes.set(event.file, event.loaded)
      const mb = Math.floor([...sizes.values()].reduce((a, b) => a + b, 0) / 1e6)
      if (mb > lastMB) {
        lastMB = mb
        self.postMessage({ job, progress: 'Model hazırlanıyor · ' + mb + ' MB' })
      }
    },
  }
  const name = names[kind]
  if (kind === 'text') {
    const embed = await pipeline('feature-extraction', name, options)
    return async (batch) => {
      const tensor = await embed(
        batch.map((s) => s.slice(0, 540)),
        { pooling: 'mean', normalize: true },
      )
      return new Float32Array(tensor.data as Float32Array)
    }
  }
  const tokenizer = await AutoTokenizer.from_pretrained(name)
  const processor = await AutoProcessor.from_pretrained(name)
  const text = await CLIPTextModelWithProjection.from_pretrained(name, options)
  const image = await CLIPVisionModelWithProjection.from_pretrained(name, options)
  return async ([s], blob) => {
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
  phrases?: string[]
  warm?: boolean
  download?: boolean
  id?: string
  doc?: string
  page?: string
  revision?: number
  hash?: string
  query?: string
  ids?: string[]
  text?: string
  blob?: Blob
  job: number
}
const models: Partial<Record<Model, ReturnType<typeof load>>> = {}

// One typed array per page limits IndexedDB reads and keeps removal atomic.
// Similar lengths share a small batch to avoid padding every line to the longest one.
async function indexPage(encode: Encode, key: string, data: Job) {
  const page = await db.pages.get(key)
  if (!page || page.documentId !== data.doc) return
  const entries = [
    ...semanticPassages(
      page.blocks.filter((b) => b.versionHash === data.hash && b.documentId === page.documentId),
    ),
  ]
    .map(([id, blocks]) => ({
      id,
      text: blocks.map((b) => b.text).join(' '),
    }))
    .sort((a, b) => a.text.length - b.text.length)
  const evidenceIds = entries.map((entry) => entry.id)
  let value = new Float32Array(0)
  for (let i = 0; i < entries.length; i += 6) {
    const batch = entries.slice(i, i + 6).map((entry) => entry.text)
    const output = await encode(batch)
    const width = output.length / batch.length
    if (!i) value = new Float32Array(entries.length * width)
    value.set(output, i * width)
  }
  await db.transaction('rw', db.notes, db.prefs, db.vectors, async () => {
    const note = await db.notes.get(page.documentId)
    if (
      !note ||
      note.exam ||
      note.hash !== data.hash ||
      note.textRevision !== data.revision ||
      !(await db.prefs.get('text'))
    )
      return
    await db.vectors.put({ id: vectorPage(key), documentId: note.id, value, evidenceIds })
  })
}

async function work(data: Job) {
  const { kind, id, doc, ids, query } = data
  const encode = await (models[kind] ??= load(kind, !!data.download, data.job))
  if (data.download || data.warm) return true
  if (kind === 'text' && data.phrases) return encode(data.phrases)
  if (kind === 'text' && data.page) return indexPage(encode, data.page, data)
  if (id && doc) {
    const value = await encode([data.text ?? ''], data.blob)
    await db.transaction('rw', db.notes, db.prefs, db.vectors, async () => {
      if ((await db.notes.get(doc)) && (await db.prefs.get(kind)))
        await db.vectors.put({ id: kind + ':' + id, documentId: doc, value })
    })
  }
  if (ids && query) {
    const needle = await encode([query])
    const scores: Record<string, number> = {}
    await db.vectors
      .where('documentId')
      .anyOf(ids)
      .each((row) => {
        if (!row.id.startsWith(kind + ':')) return
        if (kind === 'text') {
          if (!row.evidenceIds || row.value.length !== row.evidenceIds.length * needle.length)
            return
          for (let i = 0; i < row.evidenceIds.length; i++) {
            const start = i * needle.length
            const score = cosine(needle, row.value.subarray(start, start + needle.length))
            if (score >= 0.4) scores[row.evidenceIds[i]] = score
          }
          return
        }
        const score = cosine(needle, row.value)
        if (score > 0.225) scores[row.id.slice(kind.length + 1)] = 0.6 + (score - 0.225) * 18
      })
    return kind === 'text'
      ? Object.fromEntries(
          Object.entries(scores)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 96),
        )
      : scores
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
