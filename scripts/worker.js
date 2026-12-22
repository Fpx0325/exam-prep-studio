const prefix = 'exam-prep-studio:' + self.registration.scope + ':'
const current = prefix + version
self.addEventListener('install', (e) =>
  e.waitUntil(caches.open(current).then((cache) => cache.addAll(files))),
)
self.addEventListener('activate', (e) =>
  e.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith(prefix) && key !== current) await caches.delete(key)
      await self.clients.claim()
    })(),
  ),
)
self.addEventListener('fetch', (e) => {
  if (
    e.request.method !== 'GET' ||
    !e.request.url.startsWith(self.registration.scope)
  )
    return
  e.respondWith(
    (async () => {
      const cache = await caches.open(current)
      return (
        (await cache.match(
          e.request.mode === 'navigate' ? 'index.html' : e.request,
          { ignoreVary: true },
        )) || fetch(e.request)
      )
    })(),
  )
})
