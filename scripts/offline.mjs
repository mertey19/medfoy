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
const buildId = readFileSync('.next/BUILD_ID', 'utf8').trim()
writeFileSync(
  'public/sw.js',
  'const key=' +
    JSON.stringify('medfoy-shell-' + buildId) +
    ',urls=' +
    JSON.stringify(paths) +
    ';\n' +
    readFileSync('scripts/service-worker.js', 'utf8'),
)
console.log('Offline shell:', paths.length, 'files')
