import { english } from '../lang.js';
import { h, fill, toast } from '../core/dom.js';
export { h, fill, toast };
export const t = (k, e) => (english ? e : k);
export const row = (...kids) =>
  h('div', { style: { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px' } }, ...kids);
export const panel = (...kids) =>
  h('div', { class: 'panel form', style: { minWidth: 0, overflowWrap: 'anywhere' } }, ...kids);
export const layout = (main, side) =>
  h('div', { class: 'work' }, h('div', { class: 'work-main' }, main), h('aside', { class: 'work-side' }, side));
export const btn = (label, action, primary = false) =>
  h(
    'button',
    {
      type: 'button',
      class: primary ? 'btn btn-primary' : 'btn',
      onclick: async (e) => {
        try {
          await action(e);
        } catch (err) {
          toast(err.message, 'warn');
        }
      },
    },
    label,
  );
export const hint = (s) => h('p', { class: 'hint' }, s);
export const check = (k, e) => {
  const input = h('input', { type: 'checkbox' });
  return { input, label: h('label', null, input, ' ', t(k, e)) };
};
export const field = (s, input) => h('label', { class: 'field' }, s, input);
export const slider = (min, max, value, step = 1) =>
  h('input', { type: 'range', min, max, value, step, style: { width: '100%' } });
export const canvasVideo = () =>
  h('video', {
    playsInline: true,
    muted: true,
    style: { background: '#121212', borderRadius: '12px', width: '100%', maxHeight: '55vh' },
  });
export function stop(stream) {
  stream?.getTracks().forEach((track) => track.stop());
}
export async function picture(video) {
  if (!document.pictureInPictureEnabled || !video.requestPictureInPicture)
    throw Error(t('이 브라우저에서는 지원하지 않습니다.', 'Picture in picture is unavailable.'));
  if (document.pictureInPictureElement) await document.exitPictureInPicture();
  else await video.requestPictureInPicture();
}
