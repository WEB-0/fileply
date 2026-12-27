import { english } from '../lang.js';
import { h } from './dom.js';
import { supportsSettings } from './presets.js';

const key = 'fileply:reload:1';

// Only tool-specific allowlisted settings cross a reload. File objects, user
// text, names and ranges never enter the storage payload.
export function saveReload(ctx) {
  try {
    sessionStorage.removeItem(key);
    if (!ctx || !supportsSettings(ctx.id) || !ctx.currentFiles?.().length) return;
    const settings = ctx.readOptions?.();
    if (settings && Object.keys(settings).length)
      sessionStorage.setItem(key,JSON.stringify({id:ctx.id,settings,time:Date.now()}));
  } catch { /* A browser can disable storage. File processing stays available. */ }
}

export function readReload() {
  try {
    const raw = sessionStorage.getItem(key);
    sessionStorage.removeItem(key);
    if (!raw || performance.getEntriesByType('navigation')[0]?.type !== 'reload') return null;
    const {id,settings,time} = JSON.parse(raw);
    if (location.hash !== '#/'+id || !supportsSettings(id) || !Number.isFinite(time) ||
        Date.now()-time > 1800000 || !settings || typeof settings !== 'object') return null;
    return {id,drafts:new Map([['recovered',settings]])};
  } catch { return null; }
}

export function recoveryBanner(reset) {
  const box = h('div',{class:'recovery-banner'},
    h('span',{role:'status'},english
      ? 'Select your files again to reuse the last settings. Files and typed text were not saved.'
      : '원본 파일을 다시 고르면 이전 설정을 적용해요. 파일과 입력한 문구는 저장하지 않았어요.'),
    h('button',{type:'button',class:'text-button',onclick() { box.remove(); reset(); }},
      english ? 'Start with defaults' : '기본값으로 시작'));
  return box;
}
