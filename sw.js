// Lets the installed app open without internet. It stores the app's own files
// only; family data lives in the browser's database and never passes here.
// tool/build_web.sh fills in the two values below.
const VERSION = '6e367f67ad34dcad';
const FILES = ["./", "assets/AssetManifest.bin", "assets/AssetManifest.bin.json", "assets/FontManifest.json", "assets/assets/branding/app_icon.svg", "assets/assets/branding/logo_dark.svg", "assets/assets/branding/logo_light.svg", "assets/assets/branding/mark_dark.svg", "assets/assets/branding/mark_light.svg", "assets/assets/data/recipes.json", "assets/assets/fonts/IBMPlexSansArabic-Bold.ttf", "assets/assets/fonts/IBMPlexSansArabic-Medium.ttf", "assets/assets/fonts/IBMPlexSansArabic-Regular.ttf", "assets/assets/fonts/IBMPlexSansArabic-SemiBold.ttf", "assets/fonts/MaterialIcons-Regular.otf", "assets/fonts/fallback/Roboto-Regular.ttf", "assets/packages/cupertino_icons/assets/CupertinoIcons.ttf", "assets/packages/flutter_local_notifications_web/web/notifications_service_worker.js", "assets/packages/material_ui/shaders/ink_sparkle.frag", "assets/shaders/ink_sparkle.frag", "assets/shaders/stretch_effect.frag", "canvaskit/canvaskit.js", "canvaskit/canvaskit.wasm", "drift_worker.js", "favicon.png", "flutter.js", "flutter_bootstrap.js", "icons/Icon-192.png", "icons/Icon-512.png", "icons/Icon-maskable-192.png", "icons/Icon-maskable-512.png", "icons/apple-touch-icon.png", "index.html", "main.dart.js", "manifest.json", "sqlite3.wasm"];

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== VERSION) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || VERSION === 'dev') return;
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const hit = await cache.match(e.request, { ignoreSearch: true });
    if (hit) return hit;
    const r = await fetch(e.request);
    if (r.ok) await cache.put(e.request, r.clone());
    return r;
  })());
});
