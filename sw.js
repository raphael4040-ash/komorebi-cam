/* こもれび カメラ — 오프라인용 서비스 워커
 * 새 버전이 있으면 네트워크에서 받고, 안 되면 저장해 둔 걸로 열어요. */
const CACHE = 'komorebi-v17';
const SHELL = ['./', 'index.html', 'style.css', 'film.js', 'extras.js', 'app.js', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    // 새로 올린 파일과 예전 파일이 섞이지 않게, 바뀌었는지 늘 서버에 물어봐요 (안 바뀌었으면 다시 받지 않아요)
    fetch(req, { cache: 'no-cache' }).then((res) => {
      if (res.status === 200) {
        const copy = res.clone();
        e.waitUntil(caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {}));
        return res;
      }
      // 서버가 잠깐 고장 나면 저장해 둔 걸로 열어요
      return res.status >= 500 ? caches.match(req).then((r) => r || res) : res;
    }).catch(() => caches.match(req).then((r) => r || caches.match('index.html')))
  );
});
