import type { Box } from './types'

// A page of pasted questions can have several dozen rows of small print
// inside each image. Look for dark text bands separated by blank paper on
// the existing preview. A busy photo should not trigger extra PDF renders.
export function printColumns({ data, width, height }: ImageData, images: Box[]) {
  const columns: Box[] = []
  let inspected = 0
  for (const area of images) {
    const x = Math.max(0, Math.round(area.x * width))
    const y = Math.max(0, Math.round(area.y * height))
    const w = Math.min(width - x, Math.floor(area.width * width))
    const h = Math.min(height - y, Math.floor(area.height * height))
    if (w < 90 || w > 790 || h < 75) continue
    inspected += w * h
    if (inspected > width * height * 3 || columns.length >= 12) break
    let light = 0,
      dark = 0,
      bands = 0,
      printed = false
    for (let row = y; row < y + h; row++) {
      let ink = 0
      for (let offset = (row * width + x) * 4, end = offset + w * 4; offset < end; offset += 4) {
        const tone = data[offset] + 2 * data[offset + 1] + data[offset + 2]
        if (tone > 880) light++
        if (tone < 712) ink++
      }
      dark += ink
      const line = ink > w * 0.046
      if (line && !printed) bands++
      printed = line
    }
    const pixels = w * h
    const compact = h < 22 * bands || (w > 2 * h && h < 28 * bands)
    if (
      light >= pixels * 0.7 &&
      dark > pixels * 0.02 &&
      dark < pixels * 0.25 &&
      bands >= 5 &&
      compact
    )
      columns.push(area)
  }
  return columns
}
