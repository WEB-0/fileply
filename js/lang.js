// An explicit URL always wins. Only a deliberate switch changes the preference.
const override = new URLSearchParams(globalThis.location?.search).get('lang');
function preference() {
  try { return localStorage.getItem('ps:language'); } catch { return null; }
}
const languages = ['ko', 'en', 'ja'];
const requested = languages.includes(override) ? override : preference();
export const locale = languages.includes(requested) ? requested : 'ko';
// Japanese uses the English catalog for strings that have not been translated yet.
export const english = locale !== 'ko';
const japanese = locale === 'ja' ? (await import('./lang-ja.js')).default : null;
export function localize(en) {
  return japanese && Object.hasOwn(japanese, en) ? japanese[en] : en;
}
const translations = english ? (await import('./lang-en.js')).default : null;

// Translate source literals before rendering, never file names or document contents.
// Substitute parameters once, even when a file name contains placeholder syntax.
export function uiText(source, ...args) {
  if (typeof source === 'string') return localize(translations?.[source] ?? source);
  const key = source.reduce((s, part, i) => s + '@' + i + part);
  return localize(translations?.[key] ?? key).replace(/@(\d+)/g, (_, n) => String(args[Number(n) - 1]));
}
