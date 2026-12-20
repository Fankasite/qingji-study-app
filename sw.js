const CACHE_NAME = 'qingji-study-pwa-v7';
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './manifest.json',
  './icon.svg',
  './js/app.js',
  './js/parser.js',
  './js/srs.js',
  './js/ai_generator.js',
  './js/expanded_banks.js',
  './js/diagrams.js',
  './js/banks/insar_mine.js',
  './js/banks/modeling3d_mine.js',
  './js/banks/photogrammetry_mine.js',
  './lib/mammoth.browser.min.js',
  './lib/pdf.min.js',
  './lib/pdf.worker.min.js'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// 在线优先、离线回退缓存：保证更新立即生效，断网照常使用
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  event.respondWith(
    fetch(event.request)
      .then(res => {
        const copy = res.clone();
        caches.open(CACHE_NAME).then(cache => cache.put(event.request, copy));
        return res;
      })
      .catch(() => caches.match(event.request))
  );
});
