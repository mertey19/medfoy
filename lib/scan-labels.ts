import type { Span } from './pdf'

export function maskNativeText(c: HTMLCanvasElement, spans: Span[]) {
  const ctx = c.getContext('2d')!
  // The native text is more precise than OCR. Mask those glyphs on the
  // temporary canvas so they cannot be counted twice or slow the scanner.
  ctx.fillStyle = '#fff'
  for (const { r } of spans)
    ctx.fillRect(
      r.x * c.width - 1,
      r.y * c.height - 1,
      r.width * c.width + 2,
      r.height * c.height + 2,
    )
}

// For slides containing many photos, isolate lettering on relatively uniform
// backgrounds. Otherwise texture becomes thousands of imaginary OCR glyphs.
// Work on the disposable render only, leaving page coordinates unchanged.
export function isolateLabels({ data, width, height }: ImageData) {
  const gray = new Uint8Array(width * height)
  for (let i = 0; i < gray.length; i++) {
    const k = i * 4
    gray[i] = (data[k] + 2 * data[k + 1] + data[k + 2]) >> 2
  }
  const hist = new Uint16Array(32)
  const tile = 32
  for (let row = 0; row < height; row += tile) {
    for (let col = 0; col < width; col += tile) {
      const bottom = Math.min(height, row + tile),
        right = Math.min(width, col + tile)
      hist.fill(0)
      let strokes = 0
      for (let y = row; y < bottom; y++) {
        const end = y * width + right
        for (let i = y * width + col; i < end; i++) {
          hist[gray[i] >> 3]++
          if (i + 2 < end && Math.abs(gray[i] - gray[i + 2]) > 64) strokes++
        }
      }
      let peak = 0,
        n = 0
      for (let b = 1; b < hist.length - 1; b++) {
        const hits = hist[b - 1] + hist[b] + hist[b + 1]
        if (hits > n) {
          n = hits
          peak = b * 8 + 4
        }
      }
      // Text has two distinct tones (ink and paper), with only a thin
      // antialiased fringe. A single broad histogram peak also fits photos.
      const area = (bottom - row) * (right - col)
      let ink = 0,
        second = 0
      for (let b = 1; b < hist.length - 1; b++) {
        const tone = b * 8 + 4
        if (Math.abs(peak - tone) < 88) continue
        const hits = hist[b - 1] + hist[b] + hist[b + 1]
        if (hits > ink) {
          ink = hits
          second = tone
        }
      }
      const keep = strokes >= 6 && n + ink >= area * 0.86 && ink >= Math.max(3, (area - n) * 0.32)
      if (second > 225 && ink > area * 0.2) peak = second
      for (let y = row; y < bottom; y++) {
        const end = y * width + right
        for (let i = y * width + col; i < end; i++) {
          const k = i * 4
          const shade = keep ? 255 - 2 * Math.max(0, Math.abs(peak - gray[i]) - 40) : 255
          data[k] = data[k + 1] = data[k + 2] = shade
        }
      }
    }
  }
}
