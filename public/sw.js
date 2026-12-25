// G2-3: keeps GachaCheck itself on this device, so it opens with no signal. Your data isn't here: the app
// keeps its own saved copy (src/lib/offline.ts). Requests to Supabase and other sites are never touched.
//
//   - pages: from the network when it answers, otherwise the saved app page;
//   - the app's own files (/assets/…, with a fingerprint in each name): saved the first time they load;
//   - everything else: straight to the network.
const VERSION = 'gc-shell-v1'
const SHELL = ['/', '/manifest.webmanifest']
const MAX_ASSETS = 120

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== VERSION) await caches.delete(key)
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return

  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const fresh = await fetch(req)
        if (fresh.ok) (await caches.open(VERSION)).put('/', fresh.clone())
        return fresh
      } catch {
        return (await caches.match('/')) ?? Response.error()
      }
    })())
    return
  }

  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/fonts/')) {
    event.respondWith((async () => {
      const cache = await caches.open(VERSION)
      const hit = await cache.match(req)
      if (hit) return hit
      const fresh = await fetch(req)
      if (fresh.ok) {
        await cache.put(req, fresh.clone())
        // Old builds' files pile up otherwise: keep the newest ones
        const keys = (await cache.keys()).filter((k) => new URL(k.url).pathname.startsWith('/assets/'))
        for (const old of keys.slice(0, Math.max(0, keys.length - MAX_ASSETS))) await cache.delete(old)
      }
      return fresh
    })())
  }
})
