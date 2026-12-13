import { mkdir, readFile, writeFile } from 'node:fs/promises'
import sharp from 'sharp'

const source = await readFile('app/icon.svg', 'utf8')
// Home screen launchers apply their own corner mask. Keep the artwork inside
// the central safe circle even when the launcher uses a fully round icon.
const square = source.replace('rx="17"', 'rx="0"')
const maskable = square.replace('<g id="monogram">', '<g transform="translate(6.4 6.4) scale(.8)">')

function rasterize(svg, size) {
  return sharp(Buffer.from(svg), { density: 576 }).resize(size).png().toBuffer()
}

// ICO consists of a directory followed by one PNG payload per resolution.
async function favicon(sizes) {
  const images = await Promise.all(sizes.map((size) => rasterize(source, size)))
  const header = Buffer.alloc(6 + sizes.length * 16)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(sizes.length, 4)
  let offset = header.length
  images.forEach((image, index) => {
    const entry = 6 + index * 16
    header[entry] = header[entry + 1] = sizes[index]
    header.writeUInt16LE(1, entry + 4)
    header.writeUInt16LE(32, entry + 6)
    header.writeUInt32LE(image.length, entry + 8)
    header.writeUInt32LE(offset, entry + 12)
    offset += image.length
  })
  return Buffer.concat([header, ...images])
}

await mkdir('public/icons', { recursive: true })
await writeFile('app/favicon.ico', await favicon([16, 32, 48]))
await writeFile('app/apple-icon.png', await rasterize(square, 180))
for (const size of [192, 512])
  await writeFile(`public/icons/medfoy-${size}.png`, await rasterize(source, size))
await writeFile('public/icons/medfoy-maskable.png', await rasterize(maskable, 512))
