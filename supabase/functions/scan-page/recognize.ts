import core from 'npm:tesseract.js-core@7.0.0/tesseract-core-simd-lstm.wasm.js'
import tur from 'npm:@tesseract.js-data/tur@1.0.0'
import eng from 'npm:@tesseract.js-data/eng@1.0.0'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { frameSize } from '../_shared/frames.ts'

type Line = {
  text: string
  confidence: number
  bbox: { x0: number; x1: number; y0: number; y1: number }
}
type Block = { paragraphs: { lines: Line[] }[] }
function language(code: 'tur' | 'eng') {
  const folder = dirname((code === 'tur' ? tur : eng).langPath)
  return gunzipSync(readFileSync(join(folder, '4.0.0_best_int', code + '.traineddata.gz')))
}

export async function recognize(data: Uint8Array<ArrayBuffer>) {
  const { width, height } = frameSize(data)
  // Run each page with a fresh virtual filesystem and no document logging.
  const silent = () => undefined
  const engine = await core({ print: silent, printErr: silent }).catch((err: Error) => {
    console.error('OCR engine', err.name, err.message.slice(0, 100))
    throw Error('engine')
  })
  const api = new engine.TessBaseAPI()
  try {
    try {
      for (const code of ['tur', 'eng'] as const)
        engine.FS.writeFile('/' + code + '.traineddata', language(code))
    } catch (err) {
      if (err instanceof Error) console.error('OCR language', err.name, err.message.slice(0, 150))
      throw Error('language')
    }
    if (api.Init(null, 'tur+eng', 1) !== 0) throw Error('language')
    api.SetVariable('tessedit_pageseg_mode', '11')
    api.SetVariable('user_defined_dpi', '150')
    engine.FS.writeFile('/input', data)
    if (api.SetImageFile(1, 0) !== 0 || api.Recognize(null) !== 0) throw Error('ocr')
    const blocks: Block[] = JSON.parse(api.GetJSONText()).blocks
    const spans = []
    for (const block of blocks)
      for (const p of block.paragraphs)
        for (const line of p.lines) {
          if (!line.text.trim() || line.confidence < 18) continue
          const { x0, y0, x1, y1 } = line.bbox
          if (x1 <= x0 || y1 <= y0 || x0 < 0 || y0 < 0 || x1 > width || y1 > height) continue
          spans.push({
            text: line.text.trim(),
            confidence: Math.round(line.confidence),
            r: {
              x: x0 / width,
              y: y0 / height,
              width: (x1 - x0) / width,
              height: (y1 - y0) / height,
            },
          })
        }
    return spans
  } finally {
    api.End()
    engine.destroy(api)
  }
}
