// An explicit URL always wins. Only a deliberate switch changes the preference.
const override = new URLSearchParams(globalThis.location?.search).get('lang');
function preference() {
  try { return localStorage.getItem('ps:language'); } catch { return null; }
}
function canonical(value) {
  switch (value?.toLowerCase()) {
    case 'zh': case 'zh-hans': case 'zh-cn': case 'zh-sg': return 'zh-CN';
    case 'zh-hant': case 'zh-tw': case 'zh-hk': case 'zh-mo': return 'zh-TW';
    case 'ja': case 'en': case 'ko': return value.toLowerCase();
  }
}
export const locale = canonical(override) || canonical(preference()) || 'ko';
// Use the English catalog for settings without a translation.
export const english = locale !== 'ko';
const catalogs = {
  ja: () => import('./lang-ja.js'),
  'zh-CN': () => import('./lang-zh-cn.js'),
  'zh-TW': () => import('./lang-zh-tw.js'),
};
const messages = catalogs[locale] ? (await catalogs[locale]()).default : null;
export function localize(en) {
  return messages && Object.hasOwn(messages, en) ? messages[en] : en;
}
const translations = english ? (await import('./lang-en.js')).default : null;

// Translate source literals before rendering, never file names or document contents.
// Substitute parameters once, even when a file name contains placeholder syntax.
export function uiText(source, ...args) {
  if (typeof source === 'string') return localize(translations?.[source] ?? source);
  const key = source.reduce((s, part, i) => s + '@' + i + part);
  return localize(translations?.[key] ?? key).replace(/@(\d+)/g, (_, n) => String(args[Number(n) - 1]));
}
