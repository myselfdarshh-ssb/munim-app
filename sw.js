// Munim service worker: offline cache + Web Share Target intake (hosted builds only, not file://).
const C = 'munim-v2';
const SHARE = 'munim-share';
const RASTER = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(C).then((c) => c.addAll(['./', './index.html'])));
  self.skipWaiting();
});
self.addEventListener('activate', (e) => {
  // Delete only our own old caches, never a sibling app's on the same origin.
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('munim-') && k !== C && k !== SHARE).map((k) => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  const scope = new URL(self.registration.scope);
  if (url.origin !== location.origin || !url.pathname.startsWith(scope.pathname)) return; // only our app path
  // Screenshot shared from the phone's share sheet into the installed app.
  if (e.request.method === 'POST' && url.pathname.endsWith('/share-target')) {
    e.respondWith(
      (async () => {
        let ok = false;
        try {
          const c = await caches.open(SHARE);
          await c.delete('./__shared/latest'); // never show an older screenshot for a failed share
          const len = Number(e.request.headers.get('content-length') || 0);
          // Content-Length is often hidden from the worker; when present, reject big bodies before parsing.
          if (len > 16 * 1024 * 1024) throw new Error('size');
          const fd = await e.request.formData();
          const file = fd.get('screenshot');
          // Raster images only: no SVG (it could carry script).
          if (file && typeof file === 'object' && RASTER.includes(file.type) && file.size > 0 && file.size < 15 * 1024 * 1024) {
            await c.put('./__shared/latest', new Response(file, { headers: { 'content-type': file.type, 'x-shared-at': String(Date.now()) } }));
            ok = true;
          }
        } catch (_) {
          ok = false;
        }
        return Response.redirect(new URL(ok ? './?shared=1' : './?shared=0', self.registration.scope).href, 303);
      })(),
    );
    return;
  }
  if (e.request.method !== 'GET') return;
  e.respondWith(
    fetch(e.request)
      .then((r) => {
        const cc = r.headers.get('cache-control') || '';
        if (r.ok && r.type === 'basic' && !/no-store|private/i.test(cc)) {
          const copy = r.clone();
          caches.open(C).then((c) => c.put(e.request, copy));
        }
        return r;
      })
      // Offline fallback only from the app cache; index.html only for page navigations.
      .catch(() => caches.open(C).then((c) => c.match(e.request).then((m) => m || (e.request.mode === 'navigate' ? c.match('./index.html') : undefined)))),
  );
});
