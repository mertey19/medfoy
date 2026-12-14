import { verifyPage } from '../_shared/page-auth.ts'
import { maxFrameBytes } from '../_shared/frames.ts'
import { recognize } from './recognize.ts'

Deno.serve(async (req) => {
  const auth = req.headers.get('x-page-signature')
  const length = Number(req.headers.get('content-length'))
  if (req.method !== 'POST' || !auth || !(length > 0 && length <= maxFrameBytes))
    return new Response(null, { status: 403 })
  try {
    const frame = new Uint8Array(await req.arrayBuffer())
    if (frame.length !== length || !(await verifyPage(auth, frame)))
      return new Response(null, { status: 403 })
    const output = JSON.stringify(await recognize(frame))
    if (output.length > 64000) return new Response(null, { status: 413 })
    return new Response(output, {
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    })
  } catch (err) {
    console.warn(
      'Page failed',
      err instanceof Error &&
        ['engine', 'language', 'ocr', 'jpeg', 'dimensions'].includes(err.message)
        ? err.message
        : 'invalid',
    )
    return new Response(null, { status: 422 })
  }
})
