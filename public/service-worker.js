/* eslint-disable no-restricted-globals */
/*
 * Service worker without a remote runtime.
 *
 * The previous version imported Workbox from storage.googleapis.com. Loading
 * executable code from a third-party CDN into a service worker is a supply
 * chain risk, so this file only uses the Cache API and fetch.
 */

const CACHE_NAME = 'falcons-shell-v3'
const OFFLINE_URL = '/offline.html'
const SHELL_URLS = ['/', '/index.html', '/manifest.json', '/offline.html']
const ASSET_MANIFEST = '/asset-manifest.json'
const NAV_TIMEOUT_MS = 4000
const ROUTE_TIMEOUT_MS = 3000

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME)
      await Promise.allSettled(SHELL_URLS.map((url) => cache.add(url)))

      try {
        const res = await fetch(ASSET_MANIFEST, { cache: 'no-store' })
        if (res.ok) {
          const manifest = await res.json()
          const assets = new Set()

          if (Array.isArray(manifest.entrypoints)) {
            manifest.entrypoints.forEach((path) => assets.add(`/${path}`))
          }
          if (manifest.files && typeof manifest.files === 'object') {
            Object.values(manifest.files).forEach((url) => {
              if (typeof url === 'string' && !url.endsWith('.map')) {
                assets.add(url)
              }
            })
          }

          await Promise.allSettled(
            [...assets].map((url) => cache.add(url).catch(() => {}))
          )
        }
      } catch {
        // Dev mode: the shell URLs are enough.
      }

      await self.skipWaiting()
    })()
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys()
      await Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
      await self.clients.claim()
    })()
  )
})

function fetchWithTimeout(request, ms) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), ms)
  return fetch(request, { signal: controller.signal }).finally(() =>
    clearTimeout(timer)
  )
}

async function networkFirst(request, timeoutMs, fallbackUrl) {
  const cache = await caches.open(CACHE_NAME)
  try {
    const response = await fetchWithTimeout(request, timeoutMs)
    if (response && response.ok) {
      await cache.put(request, response.clone())
    }
    return response
  } catch {
    return (
      (await cache.match(request)) ||
      (await cache.match(fallbackUrl)) ||
      (await cache.match(OFFLINE_URL)) ||
      Response.error()
    )
  }
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE_NAME)
  const cached = await cache.match(request)
  const network = fetch(request)
    .then(async (response) => {
      if (response && response.ok) {
        await cache.put(request, response.clone())
      }
      return response
    })
    .catch(() => null)

  return cached || (await network) || Response.error()
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE_NAME)
  const cached = await cache.match(request)
  if (cached) return cached

  try {
    const response = await fetch(request)
    if (response && response.ok) {
      await cache.put(request, response.clone())
    }
    return response
  } catch {
    return Response.error()
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return

  const url = new URL(request.url)

  // Never handle cross-origin API traffic or Netlify functions in the worker.
  if (url.origin !== self.location.origin) return
  if (url.pathname.startsWith('/.netlify/functions/')) return

  if (url.pathname.startsWith('/dashboard/shopping')) {
    event.respondWith(
      networkFirst(request, ROUTE_TIMEOUT_MS, '/index.html')
    )
    return
  }

  if (request.mode === 'navigate') {
    event.respondWith(networkFirst(request, NAV_TIMEOUT_MS, '/index.html'))
    return
  }

  if (request.destination === 'script' || request.destination === 'style') {
    event.respondWith(staleWhileRevalidate(request))
    return
  }

  if (request.destination === 'image') {
    event.respondWith(cacheFirst(request))
  }
})

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') {
    self.skipWaiting()
  }
})
