import { english, localize } from './lang.js';
import { offlinePanel, offlineTitle, refreshStored } from './offline-tools.js';

const t = (ko, en) => (english ? localize(en) : ko);
const status = document.getElementById('offline-state');
let ready = false;
function refresh() {
  status.textContent = offlineTitle();
  status.dataset.ready = String(ready);
  status.title = ready
    ? t('기본 사진 도구는 오프라인에서도 쓸 수 있어요.', 'Basic photo tools are available offline.')
    : t('오프라인 도구 관리', 'Manage offline tools');
}
status.onclick = offlinePanel;
refresh();
window.addEventListener('offline', refresh);
async function prepare() {
  if (window.fileplyDesktop === true || !('serviceWorker' in navigator) || !isSecureContext) {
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
        './tools/official-rename.js',
        './tools/batch-rename.js',
        './core/disk-zip.js',
        './core/task.js',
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
      // What could not be loaded is tried again at the next visit.
      refreshStored().catch(() => {});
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
