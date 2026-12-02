/* PDF Düzenleyici hizmet çalışanı: site bir kez açıldıktan sonra internetsiz de çalışır,
   "ana ekrana ekle" ile uygulama gibi kurulabilir. Kütüphaneler ve yazı tipleri ilk kullanıldıklarında önbelleğe alınır. */
const VERSION = 'v4';
const SHELL = `shell-${VERSION}`;
const VENDOR = `vendor-${VERSION}`;
const SHELL_FILES = [
  './', 'static/css/style.css', 'static/js/boot.js', 'static/js/app.js', 'static/js/util.js', 'static/js/text.js',
  'static/js/ops.js', 'static/js/tools.js', 'static/js/editor.js', 'static/manifest.webmanifest',
  'static/icons/icon.svg', 'static/icons/icon-192.png',
  'static/vendor/pdf.min.mjs', 'static/vendor/pdf.worker.min.mjs', 'static/vendor/pdf-lib.min.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== SHELL && k !== VENDOR).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  // Büyük ve nadiren değişen kütüphaneler: önce önbellek
  if (url.pathname.includes('/static/vendor/') || url.pathname.includes('/static/fonts/')) {
    e.respondWith(caches.open(VENDOR).then((c) => c.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) c.put(req, res.clone());
      return res;
    }))));
    return;
  }
  // Uygulama dosyaları: önce ağ (her zaman güncel), çevrimdışıysa önbellek
  e.respondWith(fetch(req).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(SHELL).then((c) => c.put(req, copy)); }
    return res;
  }).catch(() => caches.match(req).then((hit) => hit || caches.match('./'))));
});
