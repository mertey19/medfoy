export const clamp = (n: number, max = 1) => Math.min(max, Math.max(0, n))
export function box(x: number, y: number, w: number, h: number) {
  return {
    x: clamp(x),
    y: clamp(y),
    width: clamp(x + w) - clamp(x),
    height: clamp(y + h) - clamp(y),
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
export function positionText(
  m: number[],
  width: number,
  height: number,
  userUnit: number,
  style: { ascent?: number; descent?: number } | undefined,
  pw: number,
  ph: number,
) {
  const h = (height || Math.hypot(m[2], m[3])) * userUnit
  const ascent = style?.ascent ?? 0.82
  const baseline = ascent / Math.max(1, ascent - (style?.descent ?? 0))
  return textBox(m, width * userUnit, h, baseline, pw, ph)
}
