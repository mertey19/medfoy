import type { MetadataRoute } from 'next'
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'MedFöy',
    short_name: 'MedFöy',
    description: 'Ders notlarında yerel arama ve sayfa okuyucu',
    start_url: '/',
    display: 'standalone',
    lang: 'tr',
    background_color: '#f7f9f8',
    theme_color: '#103937',
    icons: [
      { src: '/icon.svg', type: 'image/svg+xml', sizes: 'any' },
      { src: '/icons/medfoy-192.png', type: 'image/png', sizes: '192x192' },
      { src: '/icons/medfoy-512.png', type: 'image/png', sizes: '512x512' },
      {
        src: '/icons/medfoy-maskable.png',
        type: 'image/png',
        sizes: '512x512',
        purpose: 'maskable',
      },
    ],
  }
}
