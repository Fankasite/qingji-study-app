const CACHE_NAME = 'qingji-study-pwa-v27';
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './manifest.json',
  './icon.svg',
  './version.json',
  './js/app.js',
  './js/parser.js',
  './js/srs.js',
  './js/ai_generator.js',
  './js/notes_flashcards.js',
  './js/exam.js',
  './js/utils_export.js',
  './js/icons.js',
  './js/native_ux.js',
  './js/ai_tutor.js',
  './js/media_store.js',
  './js/qrcode_gen.js',
  './js/diagrams.js',
  './lib/katex/katex.min.css',
  './lib/katex/katex.min.js',
  './lib/katex/auto-render.min.js',
  './lib/jszip.min.js',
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
