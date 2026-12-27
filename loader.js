// Gets the app onto the device over a weak connection, then starts it.
// tool/pack_web.mjs squeezes the app into small numbered parts. Each part is kept
// as soon as it arrives, so a dropped connection or a closed page loses at
// most one part. sw.js then serves the files, with or without internet.
(() => {
  const META = 'mardoona-meta', PARTS = 'mardoona-parts', FILES = 'mardoona-files-';
  const STALL = 20000, AT_ONCE = 3;
  // An update is installed before the app opens, but a weak connection must not
  // keep a family from its medicines: past these limits the app opens as it is.
  const LOOK = 4000, SILENT = 10000, LONGEST = 60000;
  // Coming back after this long counts as opening the app.
  const AWAY = 5 * 60000;
  const bar = document.getElementById('bar'), note = document.getElementById('note');
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  class Gone extends Error {}

  function start() {
    const s = document.createElement('script');
    s.src = 'flutter_bootstrap.js';
    s.onerror = async () => { s.remove(); note.textContent = 'النت ضعيف، دنحاول مرة ثانية…'; await wait(3000); start(); };
    document.body.append(s);
  }

  const packing = () => {
    for (const [name, ext] of [['brotli', 'br'], ['gzip', 'gz']]) {
      try { new DecompressionStream(name); return [name, ext]; } catch (_) {}
    }
    throw new Error('no decompression');
  };

  // The same choice Flutter makes between its two drawing engines.
  const chromium = (navigator.vendor === 'Google Inc.' || navigator.userAgent.includes('Edg/')) &&
    typeof ImageDecoder !== 'undefined' && typeof Intl.v8BreakIterator !== 'undefined' && typeof Intl.Segmenter !== 'undefined';

  /** Downloads [url], giving up only when nothing arrives for a while. */
  async function get(url, options, onBytes = () => {}) {
    const stop = new AbortController();
    let timer;
    const alive = () => { clearTimeout(timer); timer = setTimeout(() => stop.abort(), STALL); };
    try {
      alive();
      const r = await fetch(url, { ...options, signal: stop.signal });
      if (r.status === 404) throw new Gone(url);
      if (!r.ok) throw new Error(`${r.status}`);
      const chunks = [], reader = r.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return new Blob(chunks);
        alive();
        chunks.push(value);
        onBytes(value.length);
      }
    } finally {
      clearTimeout(timer);
    }
  }

  async function persist(url, options, onBytes, onTrouble) {
    for (let tries = 0; ; tries++) {
      let got = 0;
      try {
        return await get(url, options, (n) => { got += n; onBytes?.(n); });
      } catch (e) {
        onBytes?.(-got);
        if (e instanceof Gone) throw e;
        onTrouble?.();
        await Promise.race([wait(Math.min(1000 * 2 ** tries, 10000)), new Promise((r) => addEventListener('online', r, { once: true }))]);
      }
    }
  }

  /** Puts every file of [boot] on the device, reusing what is there already. */
  async function install(boot, onProgress = () => {}, onTrouble) {
    const [method, ext] = packing(), parts = await caches.open(PARTS), files = await caches.open(FILES + boot.version);
    const have = new Map(); // pack id -> cache that already holds its files
    for (const k of await caches.keys()) {
      if (!k.startsWith(FILES)) continue;
      const c = await caches.open(k);
      for (const r of await c.keys()) if (r.url.includes('/boot/done-')) have.set(r.url.split('/boot/done-')[1], c);
    }
    const wanted = boot.packs.filter((p) => !p.engine || (p.engine === 'chromium') === chromium);
    const needed = wanted.filter((p) => !have.has(p.id));
    const total = needed.reduce((n, p) => n + p.size[ext], 0);
    let bytes = 0;
    const count = (n) => { bytes += n; onProgress(bytes, total); };

    const queue = needed.flatMap((p) => Array.from({ length: Math.ceil(p.size[ext] / boot.part) }, (_, i) => `boot/${p.id}.${ext}.${i}`));
    const kept = new Set((await parts.keys()).map((r) => 'boot/' + r.url.split('/boot/')[1]));
    await Promise.all(Array.from({ length: AT_ONCE }, async () => {
      for (let url; (url = queue.shift());) {
        if (kept.has(url)) { count((await (await parts.match(url)).blob()).size); continue; }
        // The name changes with the content, so any copy the browser has is right.
        const blob = await persist(url, { cache: 'force-cache' }, count, onTrouble);
        await parts.put(url, new Response(blob));
      }
    }));

    for (const p of wanted) {
      const from = have.get(p.id);
      if (from) {
        if (from !== files) for (const [path] of p.files) await files.put(path, await from.match(path));
      } else {
        const names = Array.from({ length: Math.ceil(p.size[ext] / boot.part) }, (_, i) => `boot/${p.id}.${ext}.${i}`);
        const packed = new Blob(await Promise.all(names.map(async (n) => (await parts.match(n)).blob())));
        const raw = await new Response(packed.stream().pipeThrough(new DecompressionStream(method))).arrayBuffer();
        const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', raw))].map((b) => b.toString(16).padStart(2, '0')).join('');
        if (!hash.startsWith(p.id)) {
          for (const n of names) await parts.delete(n);
          throw new Error('damaged download');
        }
        let at = 0;
        for (const [path, size, type] of p.files) {
          await files.put(path, new Response(raw.slice(at, at += size), { headers: { 'Content-Type': type, 'Content-Length': size } }));
        }
      }
      await files.put(`boot/done-${p.id}`, new Response(''));
    }
    await caches.delete(PARTS);
  }

  const list = async (onTrouble) => JSON.parse(await (await persist(`boot/list.json?${Date.now()}`, { cache: 'no-store' }, null, onTrouble)).text());

  /** Shows that a newer version is ready. Reloading swaps the app's files only;
      the family's records live in the browser's database and stay as they are. */
  function offer() {
    if (document.getElementById('update')) return;
    const en = navigator.language.startsWith('en'), b = document.createElement('button');
    b.id = 'update';
    b.dir = en ? 'ltr' : 'rtl';
    b.textContent = en ? 'New version ready. Tap to update' : 'نسخة جديدة جاهزة، اضغط للتحديث';
    b.onclick = () => { b.disabled = true; location.reload(); };
    document.body.append(b);
  }

  const latest = async () => JSON.parse(await (await get(`boot/list.json?${Date.now()}`, { cache: 'no-store' })).text());

  /** Downloads [boot] for sw.js to swap in at the next opening, once at a time. */
  let preparing;
  const prepare = (boot, onProgress) => preparing ??= (async () => {
    const meta = await caches.open(META);
    if ((await (await meta.match('next'))?.text()) === boot.version) return;
    await install(boot, onProgress);
    await meta.put('next', new Response(boot.version));
  })().finally(() => { preparing = null; });

  /** Reloads into [version], at most once per visit so that it can never loop. */
  function swap(version) {
    if (sessionStorage.getItem('mardoona-update') === version) return false;
    sessionStorage.setItem('mardoona-update', version);
    location.reload();
    return true;
  }

  /** Installs a newer version before the app opens. True when the page is reloading. */
  async function updateFirst(current) {
    if (!navigator.onLine) return false;
    const boot = await Promise.race([latest(), wait(LOOK)]);
    if (!boot || boot.version === current) return false;
    const began = Date.now();
    let heard = began, done = false;
    note.textContent = 'اكو تحديث جديد، دينزل…';
    const ready = prepare(boot, (n, total) => {
      heard = Date.now();
      const share = total ? Math.min(100, Math.floor(n * 100 / total)) : 100;
      bar.style.width = `${share}%`;
      note.textContent = `اكو تحديث جديد، دينزل… ${share}%`;
    }).then(() => true).finally(() => { done = true; });
    const tooSlow = (async () => {
      while (!done && Date.now() - heard < SILENT && Date.now() - began < LONGEST) await wait(500);
      return done && ready;
    })();
    // What arrived is kept, and the rest continues while the app is in use.
    return await Promise.race([ready, tooSlow]) && swap(boot.version);
  }

  let checking = false, checked = 0;
  /** Looks for a newer version while the app is open. [untouched] says whether
      it may still reload by itself without taking anything from the person. */
  async function update(current, untouched = () => false) {
    if (checking || Date.now() - checked < 60000) return;
    checking = true;
    try {
      const boot = await latest();
      if (boot.version !== current) {
        await prepare(boot);
        if (!untouched() || !swap(boot.version)) offer();
      }
      checked = Date.now();
    } finally {
      checking = false;
    }
  }

  function deepFocus() {
    let e = document.activeElement;
    while (e?.shadowRoot?.activeElement) e = e.shadowRoot.activeElement;
    return e;
  }

  async function controlled() {
    await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
    if (navigator.serviceWorker.controller) return;
    await Promise.race([
      new Promise((r) => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true })),
      wait(10000).then(() => { throw new Error('no service worker'); }),
    ]);
  }

  async function open() {
    const current = await (await (await caches.open(META)).match('current'))?.text();
    if (current) {
      const check = (untouched) => update(current, untouched).catch(() => {});
      addEventListener('flutter-first-frame', () => check());
      // An installed app is often brought back rather than opened again.
      let left = Date.now(), touched = false;
      for (const e of ['pointerdown', 'keydown']) addEventListener(e, () => { touched = true; }, true);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible') { left = Date.now(); return; }
        const back = Date.now() - left > AWAY;
        touched = false;
        // Someone may have left in the middle of typing; they get the button instead.
        check(() => back && !touched && !/^(input|textarea)$/i.test(deepFocus()?.tagName ?? ''));
      });
      addEventListener('online', () => check());
      // Registering again does not look for a newer worker by itself.
      navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((r) => r.update()).catch(() => {});
      return updateFirst(current).catch(() => false);
    }
    note.textContent = 'يتحمّل أول مرة بس…';
    await controlled();
    let trouble;
    const onTrouble = () => { trouble = Date.now(); note.textContent = 'النت ضعيف، نكمّل من نفس المكان…'; };
    const onProgress = (n, total) => {
      const share = total ? Math.min(100, Math.floor(n * 100 / total)) : 100;
      bar.style.width = `${share}%`;
      if (!trouble || Date.now() - trouble > 4000) note.textContent = `يتحمّل أول مرة بس… ${share}%`;
    };
    for (let tries = 0; ; tries++) {
      const boot = await list(onTrouble);
      try {
        await install(boot, onProgress, onTrouble);
        await (await caches.open(META)).put('current', new Response(boot.version));
        break;
      } catch (e) {
        // A newer version was published midway, or a part arrived damaged.
        if (tries === 3) throw e;
        await wait(3000);
      }
    }
    note.textContent = 'دنفتح…';
  }

  // Without storage or a service worker, as in some in-app browsers, load it plainly.
  open().catch((e) => { console.warn('plain start:', e); note.textContent = 'يتحمّل…'; }).then((reloading) => reloading || start());
})();
