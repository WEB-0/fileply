import { english } from './lang.js';
import { toast } from './core/dom.js';

const t = (ko, en) => (english ? en : ko);
const install = document.getElementById('install-app');
const status = document.getElementById('offline-state');
let ready = false;
function refresh() {
  status.textContent = !navigator.onLine
    ? t('오프라인 · 기본 사진 도구', 'Offline · basic photo tools')
    : ready
      ? t('오프라인 준비됨', 'Offline ready')
      : t('오프라인 안내', 'Offline help');
  status.title = t(
    'JPG·PNG·WebP 변환, 크기와 용량 조절',
    'JPG, PNG and WebP conversion, resize and compression',
  );
}
status.onclick = () =>
  toast(
    t(
      '처음엔 인터넷에 연결해 주세요. 준비가 끝나면 JPG·PNG·WebP 변환, 크기와 용량 조절을 오프라인에서도 쓸 수 있어요. PDF, RAW 등은 연결이 필요할 수 있어요.',
      'Start online. Once ready, convert, resize or compress JPG, PNG and WebP offline. PDF, RAW and other tools may need a connection.',
    ),
    'info',
    8500,
  );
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
