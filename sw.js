// WEH-MEMS service worker — app shell offline cache.
// Bump VERSION whenever you upload new files so phones get the update.
const VERSION = 'neh-mems-v1';
const SHELL = [
  './', './index.html', './manifest.webmanifest', './css/app.css',
  './js/app.js', './js/lib.js', './js/i18n.js', './js/config.js', './js/pwa.js', './js/scanner.js', './js/pages/scan.js', './js/pages/faults.js',
  './js/pages/dashboard.js', './js/pages/equipment.js', './js/pages/details.js', './js/pages/form.js',
  './js/pages/reports.js', './js/pages/importer.js', './js/pages/admin.js', './js/pages/audit.js', './js/pages/labels.js',
  './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // never cache Supabase data/auth — always live
  if (url.hostname.endsWith('supabase.co') || url.hostname.endsWith('supabase.in')) return;
  // CDN libraries and fonts: cache-first
  if (/cdn\.jsdelivr\.net|cdn\.sheetjs\.com|fonts\.(googleapis|gstatic)\.com/.test(url.hostname)) {
    e.respondWith(caches.open(VERSION).then(async (c) => {
      const hit = await c.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok || res.type === 'opaque') c.put(req, res.clone());
      return res;
    }));
    return;
  }
  // app files: network-first, fall back to cache (so updates arrive when online)
  if (url.origin === location.origin) {
    e.respondWith(fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req).then((r) => r || caches.match('./index.html'))));
  }
});
