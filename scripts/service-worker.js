/* global urls, key */
self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(key)
      // Each build has its own UUID. Keep complete batches from an interrupted
      // install of this build without mixing in files from an older release.
      const stored = new Set((await cache.keys()).map((request) => request.url))
      const pending = urls.filter((url) => !stored.has(new URL(url, self.location.origin).href))
      for (let i = 0; i < pending.length; i += 12)
        await cache.addAll(
          pending.slice(i, i + 12).map((url) => new Request(url, { cache: 'reload' })),
        )
      await self.skipWaiting()
    })(),
  )
})
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const old of await caches.keys())
        if (old.startsWith('medfoy-shell-') && old !== key) await caches.delete(old)
      await self.clients.claim()
    })(),
  )
})
self.addEventListener('fetch', (event) => {
  const request = event.request
  const { pathname, origin, search } = new URL(request.url)
  // Next appends a deployment ID in production. Only strip it for static
  // assets listed in this build's manifest. Keep other queries on the network.
  const deploymentAsset =
    pathname.startsWith('/_next/static/') && /^\?dpl=[A-Za-z0-9_-]+$/.test(search)
  const isIcon = ['/icon.svg', '/apple-icon.png', '/favicon.ico'].includes(pathname)
  if (
    request.method !== 'GET' ||
    origin !== self.location.origin ||
    (search && !isIcon && !deploymentAsset) ||
    request.headers.has('Authorization') ||
    request.headers.has('RSC') ||
    !urls.includes(pathname)
  )
    return
  if (pathname === '/' && request.mode !== 'navigate') return
  event.respondWith(
    (async () => {
      const cache = await caches.open(key)
      return (await cache.match(pathname, { ignoreVary: true })) ?? fetch(request)
    })(),
  )
})
