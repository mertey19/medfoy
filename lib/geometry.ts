import { all, type Box } from './types'
export const clamp = (n: number, max = 1) => Math.min(max, Math.max(0, n))
export function box(x: number, y: number, w: number, h: number): Box {
  return {
    x: clamp(x),
    y: clamp(y),
    width: clamp(x + w) - clamp(x),
    height: clamp(y + h) - clamp(y),
  }
}
export function merge(rects: Box[]): Box {
  if (!rects.length) return all
  const x = Math.min(...rects.map((r) => r.x)),
    y = Math.min(...rects.map((r) => r.y))
  return box(
    x,
    y,
    Math.max(...rects.map((r) => r.x + r.width)) - x,
    Math.max(...rects.map((r) => r.y + r.height)) - y,
  )
}
export function turn(r: Box, angle: number): Box {
  const { x, y, width: w, height: h } = r
  switch (((angle % 360) + 360) % 360) {
    case 90:
      return box(1 - y - h, x, h, w)
    case 180:
      return box(1 - x - w, 1 - y - h, w, h)
    case 270:
      return box(y, 1 - x - w, h, w)
    default:
      return r
  }
}
export function locationOf(rects: Box[]) {
  if (!rects.length) return 'Sayfa bulundu, kesin alan belirlenemedi'
  const { x, y, width: w, height: h } = merge(rects)
  const X = x + w / 2,
    Y = y + h / 2
  const hor = w > 0.53 ? '' : X < 0.37 ? 'sol' : X > 0.63 ? 'sağ' : ''
  const vert = h > 0.5 ? '' : Y < 0.36 ? 'üst' : Y > 0.64 ? 'alt' : ''
  return [hor, vert].filter(Boolean).join(' ') || (w > 0.62 || h > 0.54 ? 'geniş alan' : 'orta')
}
export function cropFor(rects: Box[], ratio: number) {
  if (!rects.length) return all
  const b = merge(rects)
  const w = Math.min(1, Math.max(0.56, b.width + 0.12, ((b.height + 0.1) / ratio) * 1.45))
  const h = Math.min(1, Math.max(0.12, b.height + 0.095, Math.min(0.42, w * ratio * 0.35)))
  return box(
    clamp(b.x + b.width / 2 - w / 2, 1 - w),
    clamp(b.y + b.height / 2 - h / 2, 1 - h),
    w,
    h,
  )
}
export function relative(r: Box, c: Box): Box {
  return {
    x: (r.x - c.x) / c.width,
    y: (r.y - c.y) / c.height,
    width: r.width / c.width,
    height: r.height / c.height,
  }
}
// Text items are expressed at their baseline. The viewport already includes CropBox and intrinsic rotation.
export function textBox(
  m: number[],
  width: number,
  height: number,
  ascent: number,
  pw: number,
  ph: number,
) {
  const [a, b, , , e, f] = m,
    len = Math.hypot(a, b) || 1,
    ux = a / len,
    uy = b / len
  const points = [0, width].flatMap((d) =>
    [-ascent * height, (1 - ascent) * height].map((h) => [
      e + d * ux - h * uy,
      f + d * uy + h * ux,
    ]),
  )
  const xs = points.map((p) => p[0] / pw),
    ys = points.map((p) => p[1] / ph)
  return box(
    Math.min(...xs),
    Math.min(...ys),
    Math.max(...xs) - Math.min(...xs),
    Math.max(...ys) - Math.min(...ys),
  )
}
