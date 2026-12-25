// Serves the app's own files from this device, so it opens at once and without
// internet. index.html downloads them; this only hands them out. Family data
// lives in the browser's database and never passes here.
const META = 'mardoona-meta', FILES = 'mardoona-files-';

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    // Caches left by the first version of this file.
    for (const k of await caches.keys()) if (!k.startsWith('mardoona-')) await caches.delete(k);
    await self.clients.claim();
  })());
});

async function version(opening) {
  const meta = await caches.open(META);
  const next = opening && await meta.match('next');
  if (next) {
    // A newer version finished downloading while the app was last open.
    const v = await next.text();
    await meta.put('current', new Response(v));
    await meta.delete('next');
    for (const k of await caches.keys()) if (k.startsWith(FILES) && k !== FILES + v) await caches.delete(k);
    return v;
  }
  return (await meta.match('current'))?.text();
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url), opening = e.request.mode === 'navigate';
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.includes('/boot/')) return;
  if (url.pathname.endsWith('/calendar.ics')) {
    // Written by the app just before it is opened (calendar_link_web.dart).
    e.respondWith((async () => await (await caches.open('mardoona-calendar')).match(e.request, { ignoreSearch: true }) || new Response('', { status: 404 }))());
    return;
  }
  e.respondWith((async () => {
    const v = await version(opening);
    const hit = v && await (await caches.open(FILES + v)).match(opening ? './' : e.request, { ignoreSearch: true });
    // Until the app is on the device, always ask for the latest page.
    return hit || (opening ? fetch(e.request.url, { cache: 'no-cache' }) : fetch(e.request));
  })());
});
