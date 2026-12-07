/* Lama Stylers — service worker tối giản.
 * Mục đích: đủ điều kiện cài PWA + hiện trang khung khi mất mạng.
 * KHÔNG cache /api/*, Supabase, Cloudinary hay request không phải điều hướng,
 * để không bao giờ trả dữ liệu cũ cho API/ảnh. */
const CACHE = 'lama-shell-v1'
const SHELL = ['/', '/index.html', '/manifest.json', '/icon-192.png', '/icon-110.webp']

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(SHELL)).catch(() => {})
  )
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  )
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  // Chỉ xử lý điều hướng trang (mở app / F5). Mọi thứ khác đi thẳng ra mạng.
  if (req.method !== 'GET' || req.mode !== 'navigate') return
  event.respondWith(
    fetch(req).catch(() => caches.match('/index.html').then((r) => r || caches.match('/')))
  )
})
