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
      // A file from an older build that's gone comes back as the app page: never keep that under its name
      if (fresh.ok && !(fresh.headers.get('Content-Type') ?? '').includes('text/html')) {
        await cache.put(req, fresh.clone())
        // Old builds' files pile up otherwise: keep the newest ones
        const keys = (await cache.keys()).filter((k) => new URL(k.url).pathname.startsWith('/assets/'))
        for (const old of keys.slice(0, Math.max(0, keys.length - MAX_ASSETS))) await cache.delete(old)
      }
      return fresh
    })())
  }
})

// G2-2: reminders as notifications. The reminder job sends { title, body, tag, url }, encrypted for this
// device; a newer one with the same tag replaces an unread one (one per meter, say).
self.addEventListener('push', (event) => {
  let msg = { title: 'GachaCheck', body: '', tag: 'gc', url: '/' }
  try { msg = { ...msg, ...event.data.json() } } catch { /* keep the plain title */ }
  event.waitUntil(self.registration.showNotification(msg.title, {
    body: msg.body,
    tag: msg.tag,
    renotify: msg.tag !== 'gc',
    icon: '/icons/gachacheck-192.png',
    badge: '/icons/gachacheck-badge-96.png', // white on clear: Android draws it in the status bar
    data: { url: msg.url },
  }))
})

// Tapping one opens GachaCheck, or brings an open tab of it forward
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const target = new URL(event.notification.data?.url || '/', self.location.origin)
  event.waitUntil((async () => {
    const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const open = tabs.find((t) => new URL(t.url).origin === target.origin)
    if (open) return open.focus()
    return self.clients.openWindow(target.href)
  })())
})
