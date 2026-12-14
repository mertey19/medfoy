import { randomUUID } from 'node:crypto'
import { build } from 'esbuild'
import { readdirSync, readFileSync, writeFileSync, statSync } from 'node:fs'
const paths = ['/', '/icon.svg', '/favicon.ico', '/apple-icon.png', '/manifest.webmanifest']
function add(root, prefix) {
  for (const raw of readdirSync(root, { recursive: true })) {
    const file = raw.replaceAll('\\', '/')
    if (
      !statSync(root + '/' + file).isFile() ||
      file.endsWith('.map') ||
      file.endsWith('.gz') ||
      file.includes('LICENSE') ||
      file.endsWith('.txt')
    )
      continue
    if (!file.includes('/api/')) paths.push(prefix + file)
  }
}
add('.next/static', '/_next/static/')
add('public/runtime', '/runtime/')
add('public/icons', '/icons/')
// Next can keep BUILD_ID constant across deployments. Install each shell in
// isolation so a partial download cannot overwrite the current offline app.
const shellKey = 'medfoy-shell-' + randomUUID()
const upload = await build({
  entryPoints: ['workers/upload.ts'],
  bundle: true,
  write: false,
  format: 'iife',
  platform: 'browser',
  target: 'es2022',
  // The worker has no Node process or Next.js environment substitutions.
  define: { 'process.env': '{}' },
  minify: true,
})
writeFileSync(
  'public/sw.js',
  'const key=' +
    JSON.stringify(shellKey) +
    ',urls=' +
    JSON.stringify(paths) +
    ';\n' +
    readFileSync('scripts/service-worker.js', 'utf8') +
    '\n;' +
    upload.outputFiles[0].text,
)
console.log('Offline shell:', paths.length, 'files')
