import type { NextConfig } from 'next'
import path from 'node:path'
const config: NextConfig = {
  devIndicators: false,
  poweredByHeader: false,
  experimental: { cpus: 4, webpackBuildWorker: false },
  webpack(config, { isServer }) {
    if (!isServer)
      config.module.rules.push({
        test: /pdfjs-dist[\\/]legacy[\\/]build[\\/]pdf\.mjs$/,
        enforce: 'pre',
        loader: path.resolve('scripts/pdf-loader.cjs'),
      })
    return config
  },
  async headers() {
    return [
      {
        source: '/sw.js',
        headers: [{ key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' }],
      },
      {
        source: '/:path*',
        headers: [
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
        ],
      },
    ]
  },
}
export default config
