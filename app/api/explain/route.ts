import Anthropic from '@anthropic-ai/sdk'
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod'
import { createHash, timingSafeEqual } from 'node:crypto'
import { payload, responseSchema, verified, instruction, type Payload } from '@/lib/claims'
export const runtime = 'nodejs'
const json = (value: unknown, status = 200) =>
  Response.json(value, { status, headers: { 'Cache-Control': 'private, no-store' } })
const error = (message: string, status: number) => json({ error: message }, status)
const usage = new Map<string, { until: number; count: number; busy: boolean }>()
const hash = (s: string) => createHash('sha256').update(s).digest()
function auth(request: Request) {
  const token = request.headers.get('authorization')?.match(/^Bearer (.+)$/)?.[1] ?? ''
  const keys = (process.env.MEDFOY_ACCESS_TOKENS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length >= 24)
  return keys.some((k) => timingSafeEqual(hash(token), hash(k)))
    ? hash(token).toString('hex')
    : null
}
async function body(request: Request) {
  const reader = request.body?.getReader()
  if (!reader) throw Error()
  let size = 0
  const chunks: Uint8Array[] = []
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > 440000) {
      await reader.cancel()
      throw Error()
    }
    chunks.push(value)
  }
  const parsed = payload.parse(JSON.parse(Buffer.concat(chunks).toString('utf8')))
  for (const e of parsed.evidence)
    if (e.image) {
      const buf = Buffer.from(e.image, 'base64')
      if (
        buf.length > 300000 ||
        buf[0] !== 255 ||
        buf[1] !== 216 ||
        buf[2] !== 255 ||
        buf.at(-2) !== 255 ||
        buf.at(-1) !== 217
      )
        throw Error()
      const { default: sharp } = await import('sharp')
      const meta = await sharp(buf, { limitInputPixels: 1100000 }).metadata()
      if (
        meta.format !== 'jpeg' ||
        meta.width > 1280 ||
        meta.height > 1280 ||
        meta.width * meta.height > 1100000 ||
        meta.exif ||
        meta.xmp
      )
        throw Error()
    }
  return parsed
}
export async function POST(request: Request) {
  const apiKey = process.env.ANTHROPIC_API_KEY,
    model = process.env.ANTHROPIC_MODEL
  if (!apiKey || !model || !process.env.MEDFOY_ACCESS_TOKENS || !process.env.MEDFOY_ORIGIN)
    return error('Claude yapılandırılmamış. Yerel arama kullanılabilir.', 503)
  if (request.headers.get('origin') !== process.env.MEDFOY_ORIGIN)
    return error('İstek kökeni geçersiz.', 403)
  const user = auth(request)
  if (!user) return error('Sunucu erişim kodunu kontrol et.', 401)
  if (
    request.headers.get('content-type')?.split(';')[0] !== 'application/json' ||
    Number(request.headers.get('content-length')) > 440000
  )
    return error('İstek türü veya boyutu uygun değil.', 413)
  const now = Date.now()
  const old = usage.get(user)
  const rate = old && old.until > now ? old : { until: now + 3600000, count: 0, busy: false }
  if (rate.busy || rate.count >= 20)
    return error('Kullanım sınırı doldu veya bir istek sürüyor.', 429)
  let input: Payload
  try {
    input = await body(request)
  } catch {
    return error('Seçilen kanıtlar doğrulanamadı.', 400)
  }
  if (usage.get(user)?.busy) return error('Bir istek sürüyor.', 429)
  rate.busy = true
  rate.count++
  usage.set(user, rate)
  try {
    const client = new Anthropic({ apiKey, maxRetries: 0, timeout: 25000, logLevel: 'off' })
    const content: Anthropic.ContentBlockParam[] = [
      {
        type: 'text',
        text: JSON.stringify({
          ...input,
          evidence: input.evidence.map((e) => ({ id: e.id, text: e.text, hasImage: !!e.image })),
        }),
      },
    ]
    for (const e of input.evidence)
      if (e.image)
        content.push({
          type: 'image',
          source: { type: 'base64', media_type: 'image/jpeg', data: e.image },
        })
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(26000)])
    const result = await client.messages.parse(
      {
        model,
        max_tokens: 900,
        system: instruction,
        messages: [{ role: 'user', content }],
        output_config: { format: zodOutputFormat(responseSchema) },
      },
      { signal },
    )
    return json(verified(result.parsed_output, input))
  } catch {
    return error('Claude yanıtı alınamadı. Kaynakların cihazında açık kalıyor.', 502)
  } finally {
    rate.busy = false
  }
}
