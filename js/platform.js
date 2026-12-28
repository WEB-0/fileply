// Presentation only. Never use a browser's platform claim to authorize a download or an update.
const ua = navigator.userAgent || '';
const platform = navigator.userAgentData?.platform || navigator.platform || '';
export const appleMobile = /iPhone|iPad|iPod/i.test(ua) || /^iOS/i.test(platform) ||
  (/^Mac/i.test(platform) && navigator.maxTouchPoints > 1);
export const mobile = appleMobile || navigator.userAgentData?.mobile === true ||
  /Android|Windows Phone/i.test(ua) || /^Android/i.test(platform);
export const system = mobile ? 'other'
  : /^win/i.test(platform) || (!platform && /Windows NT/i.test(ua)) ? 'windows'
  : /^mac/i.test(platform) || (!platform && /Macintosh/i.test(ua)) ? 'mac' : 'other';

// Mirror the native clients' two supported shortcut labels. The app itself
// only takes a binding from its bundled or signature-verified workspace.
let shortcut;
export async function labelShortcut(root) {
  const keys = root.querySelectorAll('[data-shortcut]');
  if (!keys.length || mobile) return;
  shortcut ??= fetch(new URL('../assets/desktop-settings.json', import.meta.url), {
    cache:'no-cache', credentials:'omit', redirect:'error', referrerPolicy:'no-referrer'
  }).then(response => response.ok ? response.text() : '')
    .then(raw => raw.length <= 128 && raw.trim() === '{"shortcut":"shift-slash"}' ? 'Shift + /' : '/')
    .catch(() => '/');
  const label = await shortcut;
  for (const key of keys) key.textContent = label;
}
