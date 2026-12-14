// MF01 + page count + one length per page, followed by the JPEGs in page order.
// A zero length means that the PDF already provides the entire text layer.
export const maxBodyBytes = 32_000_000
// Older clients use one packet of up to 24 images. Larger jobs send up to
// five independently scheduled batches of 20, leaving room for transient retries.
export const packetLimit = 24
export const batchSize = 20
export const maxBatches = 5
export const maxFrames = batchSize * maxBatches
export const maxFrameBytes = 3_000_000
export const pageLimit = 2000
const magic = 0x4d463031

export function framePacket(images: (Blob | null)[]) {
  if (!images.length || images.length > pageLimit || images.filter(Boolean).length > packetLimit)
    throw Error('pages')
  const head = new DataView(new ArrayBuffer(8 + 4 * images.length))
  head.setUint32(0, magic)
  head.setUint32(4, images.length)
  const parts: BlobPart[] = [head]
  images.forEach((image, index) => {
    if (!image) return
    if (!image.size || image.size > maxFrameBytes) throw Error('image')
    head.setUint32(8 + index * 4, image.size)
    parts.push(image)
  })
  const body = new Blob(parts, { type: 'application/octet-stream' })
  if (body.size > maxBodyBytes || parts.length === 1) throw Error('packet')
  return body
}

// Keep zero-length text pages with their neighbours, so joining results
// preserves the original page numbers regardless of the order jobs finish.
export function groupFrames(frames: (Blob | null)[]) {
  const count = frames.filter(Boolean).length
  if (!count || count > maxFrames || frames.length > pageLimit) throw Error('pages')
  const packets: { body: Blob; length: number }[] = []
  let start = 0,
    seen = 0,
    bytes = 0
  const push = (end: number) => {
    const body = framePacket(frames.slice(start, end))
    bytes += body.size
    if (bytes > maxBodyBytes) throw Error('total')
    packets.push({ body, length: end - start })
    start = end
  }
  if (count > packetLimit) {
    for (const [i, frame] of frames.entries()) {
      if (!frame) continue
      if (seen === batchSize) {
        push(i)
        seen = 0
      }
      seen++
    }
  }
  push(frames.length)
  return packets
}

export function unpackFrames(data: Uint8Array<ArrayBuffer>) {
  if (data.byteLength > maxBodyBytes || data.byteLength < 12) throw Error('length')
  const header = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const count = header.getUint32(4)
  let offset = 8 + count * 4
  if (header.getUint32(0) !== magic || !count || count > pageLimit || offset > data.length)
    throw Error('header')
  const frames: (Uint8Array<ArrayBuffer> | null)[] = []
  let images = 0
  for (let i = 0; i < count; i++) {
    const size = header.getUint32(8 + 4 * i)
    if (!size) {
      frames.push(null)
      continue
    }
    if (++images > packetLimit || size > maxFrameBytes || offset + size > data.length)
      throw Error('size')
    frames.push(data.subarray(offset, offset + size))
    offset += size
  }
  if (!images || offset !== data.length) throw Error('packet')
  return frames
}

// Accept only bounded, sequential browser JPEGs before passing untrusted bytes to OCR.
export function frameSize(data: Uint8Array) {
  if (
    data.length > maxFrameBytes ||
    data[0] !== 255 ||
    data[1] !== 216 ||
    data.at(-2) !== 255 ||
    data.at(-1) !== 217
  )
    throw Error('jpeg')
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  for (let i = 2; i + 9 < data.length;) {
    if (data[i++] !== 255) break
    const marker = data[i++]
    const len = view.getUint16(i)
    if (len < 2 || i + len > data.length) break
    if (marker === 192 || marker === 194) {
      const height = view.getUint16(i + 3),
        width = view.getUint16(i + 5)
      if (
        len < 8 ||
        data[i + 2] !== 8 ||
        !width ||
        !height ||
        Math.max(width, height) > 4096 ||
        width * height > 2_220_000
      )
        break
      return { width, height }
    }
    if (marker === 218) break
    i += len
  }
  throw Error('dimensions')
}
