import { cpSync, existsSync, mkdirSync, readdirSync } from 'node:fs'
import { build } from 'esbuild'
const path = 'public/runtime/'
mkdirSync(path, { recursive: true })
for (const name of ['Atlas', 'Atolye'])
  cpSync('public/samples/' + name + '.pdf', path + name + '.data')
function copy(from, to) {
  cpSync('node_modules/' + from, path + to, { recursive: true })
}
copy('pdfjs-dist/build/pdf.worker.min.mjs', 'pdf.worker.min.mjs')
for (const name of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) copy('pdfjs-dist/' + name, name)
copy('tesseract.js/dist/worker.min.js', 'ocr/worker.min.js')
for (const name of readdirSync('node_modules/tesseract.js-core').filter((n) =>
  n.endsWith('lstm.wasm.js'),
))
  copy('tesseract.js-core/' + name, 'ocr/' + name)
// Some browser profiles return 204 for .gz fetches. Tesseract detects gzip by its magic bytes.
for (const lang of ['tur', 'eng'])
  copy(
    '@tesseract.js-data/' + lang + '/4.0.0_best_int/' + lang + '.traineddata.gz',
    'ocr/' + lang + '.traineddata',
  )
for (const name of [
  'transformers.min.js',
  'ort-wasm-simd-threaded.jsep.mjs',
  'ort-wasm-simd-threaded.jsep.wasm',
])
  copy('@huggingface/transformers/dist/' + name, 'models/' + name)
for (const name of ['digest', 'search', 'vectors', 'speech']) {
  const src = 'workers/' + name + '.ts'
  if (existsSync(src))
    await build({
      entryPoints: [src],
      outfile: path + name + '.js',
      format: 'esm',
      platform: 'browser',
      bundle: true,
      minify: true,
      target: 'es2022',
      external: ['/runtime/*'],
    })
}
