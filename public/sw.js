/* Офлайн-копия программы. Сеть ждём коротко: VPN не должен вешать ярлык. */
const CACHE = 'pokupki-offline'
const PRECACHE = /* PRECACHE */[]
const NAV_TIMEOUT_MS = 4000
const ASSET_TIMEOUT_MS = 6000

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE)
      await Promise.all(
        PRECACHE.map(async (url) => {
          try {
            const response = await fetch(url, { credentials: 'same-origin' })
            if (response.ok) await cache.put(url, response)
          } catch {
            /* один файл не должен срывать установку */
          }
        }),
      )
      await self.skipWaiting()
    })(),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys()
      await Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))
      await self.clients.claim()
    })(),
  )
})

self.addEventListener('message', (event) => {
  const data = event.data
  if (!data || data.type !== 'CACHE_URLS' || !Array.isArray(data.urls)) return
  event.waitUntil(cacheUrls(data.urls))
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return

  let url
  try {
    url = new URL(request.url)
  } catch {
    return
  }
  if (url.origin !== self.location.origin) return
  if (url.pathname.endsWith('/sw.js')) return

  const navigation = request.mode === 'navigate' || request.destination === 'document'
  if (navigation) {
    event.respondWith(handleNavigation(request))
    return
  }
  event.respondWith(handleAsset(request, url))
})

function indexKey() {
  return new URL('./index.html', self.registration.scope).href
}

function fetchTimed(href, ms) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), ms)
  return fetch(href, { credentials: 'same-origin', signal: controller.signal }).finally(() =>
    clearTimeout(timer),
  )
}

async function matchIndex() {
  const cache = await caches.open(CACHE)
  return (
    (await cache.match(indexKey())) ||
    (await cache.match('./index.html')) ||
    (await cache.match('./')) ||
    (await cache.match(self.registration.scope))
  )
}

async function handleNavigation(request) {
  const cached = await matchIndex()
  if (self.navigator && self.navigator.onLine === false && cached) return cached

  try {
    const fresh = await fetchTimed(request.url, NAV_TIMEOUT_MS)
    if (fresh && (fresh.ok || fresh.type === 'opaqueredirect')) {
      const cache = await caches.open(CACHE)
      await cache.put(indexKey(), fresh.clone())
      await cache.put('./index.html', fresh.clone())
      return fresh
    }
  } catch {
    /* нет сети, VPN или таймаут */
  }

  if (cached) return cached
  return new Response(offlineHtml(), {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  })
}

async function handleAsset(request, url) {
  const cache = await caches.open(CACHE)
  const key = url.origin + url.pathname
  const cached = (await cache.match(key)) || (await cache.match(request, { ignoreSearch: true }))
  const hashed = url.pathname.includes('/assets/')
  const versioned = url.pathname.endsWith('/version.json')

  if (hashed && cached) return cached
  if (self.navigator && self.navigator.onLine === false && cached) return cached

  try {
    const fresh = await fetchTimed(request.url, versioned ? NAV_TIMEOUT_MS : ASSET_TIMEOUT_MS)
    if (fresh && fresh.ok) {
      await cache.put(key, fresh.clone())
      return fresh
    }
    if (cached) return cached
    return fresh
  } catch {
    if (cached) return cached
    return new Response('', { status: 504, headers: { 'Cache-Control': 'no-store' } })
  }
}

async function cacheUrls(urls) {
  const cache = await caches.open(CACHE)
  await Promise.all(
    urls.map(async (href) => {
      try {
        const url = new URL(href, self.registration.scope)
        if (url.origin !== self.location.origin) return
        if (url.pathname.endsWith('/sw.js')) return
        const key = url.origin + url.pathname
        if (await cache.match(key)) return
        const response = await fetch(url.href, { credentials: 'same-origin' })
        if (response.ok) await cache.put(key, response)
      } catch {
        /* ignore */
      }
    }),
  )
}

function offlineHtml() {
  return `<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Возьми</title>
<style>body{font-family:system-ui,-apple-system,sans-serif;padding:32px 24px;background:#f4f7f5;color:#1a2e24}h1{font-size:22px;margin:0 0 12px}p{line-height:1.45;color:#3d5a4c;margin:0 0 20px}button{appearance:none;border:0;border-radius:12px;padding:14px 18px;font-size:16px;font-weight:600;background:#2a7a4f;color:#fff}</style>
<h1>Нет сохранённой копии</h1>
<p>Один раз откройте программу при интернете. После этого она будет открываться и без сети. Списки хранятся на телефоне.</p>
<button type="button" onclick="location.reload()">Попробовать снова</button>
</html>`
}
