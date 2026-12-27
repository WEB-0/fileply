// The language is bound at module load. Keep Files in browser memory while
// replacing the document. Only an opaque one-use ticket goes in sessionStorage.
const key = 'fileply:language-ticket';
const scope = new URL('./_language/',import.meta.url).href;
const script = new URL('./language-worker.js',import.meta.url).href;

async function connect() {
  const registration = await navigator.serviceWorker.register(script, {scope});
  const worker = registration.active || registration.installing || registration.waiting;
  if (!worker || worker.scriptURL !== script) throw Error('No language worker');
  if (worker.state !== 'activated') await new Promise((resolve,reject)=>{
    const timer = setTimeout(()=>finish(false),8000);
    function finish(ok) {
      clearTimeout(timer);
      worker.removeEventListener('statechange',changed);
      if (ok) resolve(); else reject(Error('Worker unavailable'));
    }
    function changed() {
      if (worker.state === 'activated' || worker.state === 'redundant') finish(worker.state === 'activated');
    }
    worker.addEventListener('statechange',changed);
    changed();
  });
  return worker;
}

function request(worker, message) {
  return new Promise((resolve,reject)=>{
    const {port1,port2} = new MessageChannel();
    const timer = setTimeout(()=>finish(null),7000);
    function finish(value) {
      clearTimeout(timer);
      port1.close();
      if (value) resolve(value); else reject(Error('Language transfer unavailable'));
    }
    port1.onmessage = e=>finish(e.data);
    port1.onmessageerror = ()=>finish(null);
    try { worker.postMessage(message,[port2]); } catch { finish(null); }
  });
}

export async function holdWork(capture, url, active) {
  const token = crypto.randomUUID();
  const worker = await connect();
  if (!active()) return;
  await request(worker,{action:'hold',token,work:capture()});
  if (!active()) return;
  sessionStorage.setItem(key,JSON.stringify({token,url:url.href}));
}

export async function takeWork() {
  let raw;
  try {
    raw = sessionStorage.getItem(key);
    sessionStorage.removeItem(key);
  } catch { return null; }
  if (!raw) return null;
  const {token,url} = JSON.parse(raw);
  if (url !== location.href) return null;
  const registration = await navigator.serviceWorker.getRegistration(scope);
  if (registration?.active?.scriptURL !== script) throw Error('Language transfer expired');
  return request(registration.active,{action:'take',token});
}
