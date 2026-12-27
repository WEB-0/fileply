// This worker has a private, empty URL scope and no fetch handler. Its only
// state is a short-lived, single-use transfer between two Fileply documents.
const pending = new Map();
const app = new URL('../../', self.location.href);

self.addEventListener('message', event => {
  const source = event.source;
  const port = event.ports[0];
  if (source?.type !== 'window' || !port) return;
  const from = new URL(source.url);
  if (from.origin !== app.origin || ![app.pathname, app.pathname+'index.html'].includes(from.pathname)) return;
  const {action,token,work} = event.data || {};
  if (typeof token !== 'string' || !/^[a-f0-9-]{36}$/.test(token)) return;
  if (action === 'take') {
    const entry = pending.get(token);
    port.postMessage(entry?.work ?? null);
    entry?.release();
  } else if (action === 'hold' && !pending.has(token)) {
    event.waitUntil(new Promise(resolve=>{
      function release() {
        clearTimeout(timer);
        pending.delete(token);
        resolve();
      }
      const timer = setTimeout(release,30000);
      pending.set(token,{work,release});
      port.postMessage(true);
    }));
  }
});
