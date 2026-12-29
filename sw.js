// Keeps the app on the device, so it opens without downloading it again.
const CACHE = 'tracker-1';
const mine = (url) =>
  url.startsWith(self.registration.scope) ||
  url.startsWith('https://www.gstatic.com/flutter-canvaskit/') ||
  url.startsWith('https://fonts.gstatic.com/');

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

async function save(url) {
  const cache = await caches.open(CACHE);
  if (await cache.match(url)) return;
  const res = await fetch(url);
  if (res.ok) await cache.put(url, res);
}

// Get the newest app files for next time. All or nothing, so versions never mix.
async function update() {
  const cache = await caches.open(CACHE);
  const own = (await cache.keys()).filter((r) => r.url.startsWith(self.registration.scope));
  const fresh = await Promise.all(own.map(async (r) => [r, await fetch(r.url, { cache: 'no-cache' })]));
  for (const [request, res] of fresh) {
    if (res.ok) await cache.put(request, res);
    else if (res.status === 404) await cache.delete(request);
  }
}

// the page lists what it loaded, so the first visit is saved too
self.addEventListener('message', (e) => {
  e.waitUntil(Promise.allSettled(e.data.filter(mine).map(save)));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || !mine(req.url)) return; // sync and login always use the network
  const page = req.mode === 'navigate';
  const key = page ? self.registration.scope : req;
  const answer = caches.open(CACHE).then(async (cache) => {
    const hit = await cache.match(key);
    if (hit) return hit;
    const res = await fetch(req);
    if (res.ok) await cache.put(key, res.clone());
    return res;
  });
  e.respondWith(answer);
  // refresh after the app has had time to start
  if (page) {
    e.waitUntil(answer.then(() => new Promise((r) => setTimeout(r, 4000))).then(update).catch(() => {}));
  }
});
