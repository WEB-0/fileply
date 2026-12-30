// Network first. Only store this installation's public, statically named files.
// Only explicitly saved external tools may enter a separate optional cache.
const root = self.registration.scope;
const prefix = 'fileply-' + new URL(root).pathname + '-';
const name = prefix + '1';
const home = new URL('index.html', root).href;
function asset(href) {
  if (!href.startsWith(root)) return false;
  if (href === root + 'assets/universal_apk.txt?v=1') return true;
  // Cache each local inference asset only after the user has run that tool.
  if (/^vendor\/photo-ai\/(?:ort\.wasm\.min\.mjs|ort-wasm-simd-threaded\.(?:mjs|wasm)|(?:u2netp|sr)\.json)$/.test(href.slice(root.length))) return true;
  return /^(?:(?:js|css)\/[\w/-]+\.(?:js|css)|assets\/[\w/-]+\.(?:woff2|png|webp|svg)|about\/(?:about|shortcut|tours)\.(?:js|css)|favicon\.svg|manifest\.webmanifest)(?:\?v=\d+)?$/.test(
    href.slice(root.length),
  );
}
self.addEventListener('activate', (event) =>
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith(prefix) && key !== name) await caches.delete(key);
      await self.clients.claim();
    })(),
  ),
);
self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const href = request.url;
  const page = request.mode === 'navigate' && [root, home].includes(href.split('?')[0]);
  const selected =
    /\.(?:js|wasm|ttf|traineddata\.gz)$/.test(href) &&
    (href.startsWith('https://cdn.jsdelivr.net/npm/') || href.startsWith('https://cdn.sheetjs.com/'));
  if (!page && !asset(href) && !selected) return;
  const key = page ? home : href;
  async function optional() {
    const prefix = 'fileply-pack@' + new URL(root).pathname + ':';
    for (const k of await caches.keys()) {
      if (!k.startsWith(prefix)) continue;
      const hit = await (await caches.open(k)).match(href, { ignoreVary: true });
      if (hit) return hit;
    }
  }
  if (selected) {
    // Predefined external resources are opt-in and use exact URL matches.
    event.respondWith(
      (async () => {
        const saved = await optional().catch(() => null);
        return saved || fetch(request);
      })(),
    );
    return;
  }
  const response = fetch(request);
  event.waitUntil(
    response
      .then(async (r) => {
        if (r.ok && !r.redirected && r.status === 200) {
          const copy = r.clone();
          await (await caches.open(name)).put(key, copy);
        }
      })
      .catch(() => {}),
  );
  event.respondWith(
    response.catch(async () => {
      const cached = await (await caches.open(name)).match(key);
      return cached || (await optional()) || Response.error();
    }),
  );
});

// The first page load typically predates SW control. Reuse its HTTP cache
// and warm only the app shell, translations and basic image tools.
self.addEventListener('message', (event) => {
  if (event.data?.type !== 'warm' || !event.ports[0]) return;
  const urls = new Set([home, ...event.data.urls.filter(asset)]);
  event.waitUntil(
    (async () => {
      try {
        const cache = await caches.open(name);
        const missing = Array.from(urls);
        await Promise.all(
          Array.from({ length: 4 }, async () => {
            while (missing.length) {
              const url = missing.pop();
              if (url !== home && (await cache.match(url))) continue;
              const r = await fetch(url, { cache: url === home ? 'no-cache' : 'force-cache' });
              if (!r.ok || r.redirected) throw Error();
              await cache.put(url, r);
            }
          }),
        );
        event.ports[0].postMessage(true);
      } catch {
        event.ports[0].postMessage(false);
      }
    })(),
  );
});
