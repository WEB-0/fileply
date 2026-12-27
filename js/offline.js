import { english, localize } from './lang.js';
import { offlinePanel } from './offline-tools.js';

const t = (ko, en) => (english ? localize(en) : ko);
const install = document.getElementById('install-app');
const status = document.getElementById('offline-state');
let ready = false;
function refresh() {
  status.textContent = !navigator.onLine
    ? t('오프라인 도구', 'Offline tools')
    : ready
      ? t('오프라인 준비됨', 'Offline ready')
      : t('오프라인 안내', 'Offline help');
  status.title = t('오프라인 도구 관리', 'Manage offline tools');
}
status.onclick = offlinePanel;
install.textContent = t('앱 설치', 'Install app');
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  install.hidden = false;
  install.onclick = async () => {
    install.hidden = true;
    await event.prompt();
  };
});
window.addEventListener('appinstalled', () => {
  install.hidden = true;
});
refresh();
window.addEventListener('offline', refresh);
async function prepare() {
  if (!('serviceWorker' in navigator) || !isSecureContext) {
    status.hidden = true;
    return;
  }
  try {
    await navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' });
    const registration = await navigator.serviceWorker.ready;
    if (!navigator.onLine) return;
    const urls = [
      ...performance
        .getEntriesByType('resource')
        .map((e) => e.name)
        .filter((url) => url.startsWith(registration.scope)),
      ...[
        './lang-en.js',
        './lang-ja.js',
        './lang-zh-cn.js',
        './lang-zh-tw.js',
        './tools/image-convert.js',
        './tools/image-compress.js',
        './tools/image-resize.js',
        './tools/_im-util.js',
      ].map((path) => import.meta.resolve(path)),
    ];
    const channel = new MessageChannel();
    channel.port1.onmessage = ({ data }) => {
      ready = data;
      refresh();
      channel.port1.close();
    };
    registration.active.postMessage({ type: 'warm', urls }, [channel.port2]);
  } catch {
    refresh();
  }
}
window.addEventListener('online', () => {
  refresh();
  prepare();
});
if (document.readyState === 'complete') prepare();
else window.addEventListener('load', prepare, { once: true });
