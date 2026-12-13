import { db, room, original } from './storage'
import { type Recording, type Segment, uid, refOf, type Source } from './study'
import { type Note, type Block } from './types'
import { terms, near } from './terms'
export type Slice = { start: number; end: number; text: string }
type SpeechChunk = { text: string; timestamp: [number, number | null] }
type Progress = (cur: number, total: number, label?: string) => void
export function captions(text: string): Slice[] {
  const data = text
    .replace(/\r/g, '')
    .trim()
    .split(/\n[ \t]*\n+/)
  const seconds = (s: string) =>
    s
      .replace(',', '.')
      .split(':')
      .map(Number)
      .reduce((a, b) => 60 * a + b, 0)
  const result: Slice[] = []
  for (const group of data) {
    const lines = group.split('\n'),
      i = lines.findIndex((t) => t.includes('-->'))
    if (i < 0) continue
    const t = lines[i].match(/((?:\d+:)?\d\d:\d\d[.,]\d+)\s*-->\s*((?:\d+:)?\d\d:\d\d[.,]\d+)/)
    if (!t) continue
    const start = seconds(t[1]),
      end = seconds(t[2]),
      value = lines
        .slice(i + 1)
        .join(' ')
        .replace(/<[^>]+>/g, '')
        .trim()
    if (end > start && value) result.push({ start, end, text: value })
  }
  if (!result.length) throw Error('Geçerli VTT veya SRT zaman aralığı bulunamadı.')
  return result.sort((a, b) => a.start - b.start)
}
export async function slideIndex(n: Note) {
  const blocks: { words: Set<string>; title: Set<string>; b: Block }[] = []
  await db.pages
    .where('documentId')
    .equals(n.id)
    .each((page) => {
      for (const b of page.blocks) {
        if (!b.text) continue
        blocks.push({
          b,
          words: new Set(terms(b.text)),
          title: new Set(terms(b.regionType === 'title' ? b.text : b.context)),
        })
      }
    })
  return blocks
}
export function align(
  parts: Slice[],
  blocks: Awaited<ReturnType<typeof slideIndex>>,
  duration: number,
  previous = 1,
): Segment[] {
  return parts.map(({ start, end, text }) => {
    const query = [...new Set(terms(text))]
    let best = 0,
      source: Source | undefined,
      hit = 0
    for (const { words, title, b } of blocks) {
      const count = query.reduce(
        (n, v) => n + (words.has(v) ? 1 : [...words].some((t) => near(t, v) > 0.8) ? 0.8 : 0),
        0,
      )
      const context = query.filter((v) => title.has(v)).length
      if (!count) continue
      const position = Math.abs(b.pageNumber - previous)
      const score =
        (count + 0.25 * context) / Math.sqrt(Math.max(1, words.size)) +
        0.07 / (1 + position) +
        0.04 / (1 + Math.abs(b.pageNumber - 1 - (start / duration) * blocks.length))
      if (score > best) {
        best = score
        hit = count
        source = refOf(b)
      }
    }
    if (source) previous = source.page
    return {
      id: uid(),
      start,
      end,
      text,
      source,
      manual: false,
      weak: !source || hit < 2 || hit < query.length * 0.3,
      important: false,
    }
  })
}
export class Speech {
  worker = new Worker('/runtime/speech.js', { type: 'module' })
  send(
    data: { audio?: Float32Array; lang?: string; download?: boolean },
    signal: AbortSignal,
    step: Progress,
  ) {
    return new Promise<SpeechChunk[]>((resolve, reject) => {
      const abort = () => {
        this.worker.terminate()
        reject(new Error('Durduruldu'))
      }
      if (signal.aborted) return abort()
      signal.addEventListener('abort', abort, { once: true })
      const clean = () => signal.removeEventListener('abort', abort)
      this.worker.onerror = () => {
        clean()
        reject(Error('Konuşma işçisi açılamadı.'))
      }
      this.worker.onmessage = ({ data: m }) => {
        if (m.status === 'progress') {
          if (m.total) step(m.loaded / 1024, m.total / 1024, 'Model · ' + m.file + ' · KB')
          return
        }
        clean()
        if (m.status === 'error') reject(Error('Konuşma modeli hata verdi. ' + m.error))
        else
          resolve(
            m.chunks?.length ? m.chunks : m.text ? [{ text: m.text, timestamp: [0, null] }] : [],
          )
      }
      this.worker.postMessage(data, data.audio ? [data.audio.buffer as ArrayBuffer] : [])
    })
  }
}
export async function prepareSpeech(signal: AbortSignal, step: Progress) {
  await room(55e6)
  const speech = new Speech()
  try {
    await speech.send({ download: true }, signal, step)
    await db.prefs.put({ key: 'whisper', value: 'on' })
  } finally {
    speech.worker.terminate()
  }
}
export async function audioDuration(file: File) {
  const audio = new Audio(),
    url = URL.createObjectURL(file)
  try {
    return await new Promise<number>((resolve, reject) => {
      audio.onloadedmetadata = () =>
        Number.isFinite(audio.duration) && audio.duration > 0
          ? resolve(audio.duration)
          : reject(Error('Ses süresi okunamadı.'))
      audio.onerror = () => reject(Error('Tarayıcı bu kaydı açamadı. WAV veya MP3 dene.'))
      audio.src = url
    })
  } finally {
    audio.removeAttribute('src')
    audio.load()
    URL.revokeObjectURL(url)
  }
}
async function reader(file: Blob, duration: number) {
  const header = new DataView(await file.slice(0, 65536).arrayBuffer())
  if (
    header.byteLength > 44 &&
    header.getUint32(0) === 0x52494646 &&
    header.getUint32(8) === 0x57415645
  ) {
    let pos = 12,
      format = 0,
      channels = 0,
      rate = 0,
      bits = 0
    while (pos + 24 <= header.byteLength) {
      const tag = header.getUint32(pos),
        length = header.getUint32(pos + 4, true)
      if (tag === 0x666d7420) {
        format = header.getUint16(pos + 8, true)
        channels = header.getUint16(pos + 10, true)
        rate = header.getUint32(pos + 12, true)
        bits = header.getUint16(pos + 22, true)
      }
      if (
        tag === 0x64617461 &&
        bits === 16 &&
        format === 1 &&
        channels > 0 &&
        channels <= 8 &&
        rate > 0 &&
        rate <= 192000
      ) {
        const offset = pos + 8
        return async (a: number, b: number) => {
          const data = new Int16Array(
            await file
              .slice(
                offset + 2 * channels * Math.floor(a * rate),
                offset + 2 * channels * Math.floor(b * rate),
              )
              .arrayBuffer(),
          )
          const output = new Float32Array(Math.round((b - a) * 16000))
          for (let j = 0; j < output.length; j++) {
            const k = Math.floor((j * rate) / 16000) * channels
            for (let z = 0; z < channels; z++) output[j] += (data[k + z] ?? 0) / 32768 / channels
          }
          return output
        }
      }
      pos += 8 + length + (length % 2)
    }
  }
  if (duration > 3600 || file.size > 180e6)
    throw Error('Uzun derslerde parçalı okuma için 16 bit PCM WAV kullan. Altyazı ve oynatma açık.')
  const context = new OfflineAudioContext(1, 1, 16000)
  const decoded = await context.decodeAudioData(await file.arrayBuffer())
  return async (a: number, b: number) =>
    decoded.getChannelData(0).slice(Math.floor(a * 16000), Math.ceil(b * 16000))
}
export async function transcribe(t: Recording, n: Note, signal: AbortSignal, step: Progress) {
  const read = await reader(await original(t), t.duration)
  const index = await slideIndex(n)
  const speech = new Speech()
  try {
    for (let start = t.cursor; start < t.duration;) {
      signal.throwIfAborted()
      const end = Math.min(t.duration, start + 25)
      step(start, t.duration, 'Çözümlenen saniye')
      const audio = await read(start, end)
      const chunks = await speech.send({ audio, lang: t.lang }, signal, step)
      signal.throwIfAborted()
      const parts = chunks
        .map((c) => ({
          text: c.text.trim(),
          start: start + Math.max(0, c.timestamp[0] ?? 0),
          end: Math.min(end, start + (c.timestamp[1] ?? end - start)),
        }))
        .filter((c) => c.text && c.start < c.end)
      const previous = (await db.recordings.get(t.id))?.segments.at(-1)?.source?.page
      const found = align(parts, index, t.duration, previous)
      await db.transaction('rw', db.recordings, async () => {
        const r = await db.recordings.get(t.id)
        if (!r || r.cursor !== start) throw Error('Kayıt değişti. Güncel kaydı aç.')
        await db.recordings.update(t.id, {
          segments: [...r.segments, ...found],
          method: 'voice',
          cursor: end,
        })
      })
      start = end
      step(start, t.duration, 'Çözümlenen saniye')
    }
  } finally {
    speech.worker.terminate()
  }
}
