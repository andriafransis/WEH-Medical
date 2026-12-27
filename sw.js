// WEH-MEMS service worker — app shell offline cache.
// GitHub Actions stamps VERSION on every upload, so every phone sees a new service worker and updates itself.
const VERSION = 'neh-mems-v1';
const SHELL = [
  './', './index.html', './manifest.webmanifest', './css/app.css',
  './js/app.js', './js/lib.js', './js/i18n.js', './js/config.js', './js/pwa.js', './js/scanner.js', './js/pages/scan.js', './js/pages/faults.js',
  './js/pages/dashboard.js', './js/pages/equipment.js', './js/pages/details.js', './js/pages/form.js',
  './js/pages/reports.js', './js/pages/importer.js', './js/pages/admin.js', './js/pages/audit.js', './js/pages/labels.js', './js/pages/pm.js', './js/pages/pmexcel.js', './js/xlsxlite.js', './js/changelog.js',
  './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  // fresh copies (not the browser's HTTP cache), then take over right away
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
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
    e.respondWith(fetch(req, { cache: 'no-cache' }).then((res) => {   // always ask the server (a quick 304 when nothing changed)
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req).then((r) => r || caches.match('./index.html'))));
  }
});

// ---- phone notifications (Web Push) ----
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { title: 'WEH-MEMS', body: e.data && e.data.text() }; }
  const jobs = [self.registration.showNotification(d.title || 'WEH-MEMS', {
    body: d.body || '', tag: d.tag || undefined, renotify: !!d.tag, requireInteraction: /عاجل|urgent/i.test(d.title || ''),
    icon: './icons/icon-192.png', badge: './icons/icon-192.png', dir: 'auto', lang: 'ar',
    vibrate: [200, 100, 200, 100, 200], data: { url: d.url || '#/' },
  })];
  // a new version was published: fetch it now, so the next opening is already up to date
  if (d.tag === 'app-update') jobs.push(self.registration.update().catch(() => {}));
  // the number on the app icon
  if (typeof d.badge === 'number' && self.navigator.setAppBadge) jobs.push((d.badge > 0 ? self.navigator.setAppBadge(d.badge) : self.navigator.clearAppBadge()).catch(() => {}));
  e.waitUntil(Promise.all(jobs));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '#/';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    const app = list.find((c) => c.url.startsWith(self.registration.scope));
    if (app) { app.postMessage({ type: 'open', url }); return app.focus(); }
    return self.clients.openWindow(self.registration.scope + url);
  }));
});
