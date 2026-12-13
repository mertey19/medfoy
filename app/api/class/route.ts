import { command } from '@/lib/sharing'
import { ClassError, transaction, age } from '@/lib/class-server'
import { type NextRequest, NextResponse } from 'next/server'
export const runtime = 'nodejs'
const headers = { 'Cache-Control': 'no-store, private' }
const error = (message: string, status: number) =>
  NextResponse.json({ error: message }, { status, headers })
const rate = new Map<string, number>()
export async function POST(request: NextRequest) {
  const origin = process.env.MEDFOY_ORIGIN || 'http://' + request.headers.get('host')
  if (
    (!process.env.MEDFOY_ORIGIN && !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(origin)) ||
    request.headers.get('origin') !== origin ||
    request.headers.get('host') !== new URL(origin).host
  )
    return error('Köken reddedildi.', 403)
  if (request.headers.get('content-type') !== 'application/json') return error('JSON gerekli.', 415)
  const reader = request.body?.getReader()
  if (!reader) return error('Boş istek.', 400)
  const buffers: Uint8Array[] = []
  let size = 0
  try {
    for (;;) {
      const c = await reader.read()
      if (c.done) break
      size += c.value.byteLength
      if (size > 16384) {
        await reader.cancel()
        return error('Katkı sınırı aşıldı.', 413)
      }
      buffers.push(c.value)
    }
    const parsed = command.safeParse(JSON.parse(Buffer.concat(buffers).toString('utf8')))
    if (!parsed.success) return error('İstek geçersiz. Paylaşım alanlarını kontrol et.', 400)
    const key = 'medfoy_session_' + new URL(origin).port
    const token = request.cookies.get(key)?.value ?? ''
    const window = String(Math.floor(Date.now() / 60000))
    for (const k of rate.keys()) if (!k.startsWith(window + ':')) rate.delete(k)
    const slot =
      window + ':' + (parsed.data.action === 'register' ? 'register' : token.slice(0, 64))
    const count = (rate.get(slot) ?? 0) + 1
    rate.set(slot, count)
    if (count > (parsed.data.action === 'register' ? 40 : 300))
      return error('Kısa bir süre bekle.', 429)
    const result = transaction(parsed.data, token)
    const response = NextResponse.json(result.data, { headers })
    if (result.cookie !== undefined)
      response.cookies.set(key, result.cookie, {
        secure: origin.startsWith('https:'),
        httpOnly: true,
        sameSite: 'strict',
        maxAge: result.cookie ? age : 0,
        path: '/api/class',
      })
    return response
  } catch (e) {
    if (e instanceof ClassError) return error(e.message, e.status)
    if (e instanceof SyntaxError) return error('Geçersiz istek.', 400)
    return error('Sınıf veritabanına ulaşılamadı. Özel çalışma açık.', 503)
  }
}
