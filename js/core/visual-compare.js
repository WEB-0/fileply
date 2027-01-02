import { english } from '../lang.js';
import { h, fill, icon } from './dom.js';
import { describeError, fmtBytes, isImageFile, isPdfFile, extOf } from './files.js';
import { fileToCanvas } from './image.js';
import { openDoc, renderPage } from './pdf.js';

const t = (ko, en) => english ? en : ko;
export const comparable = files => files.length === 2 &&
  files.every(file => file instanceof File && (isImageFile(file) || isPdfFile(file)));

/** `turns` tells how far each page of the first file has to be turned clockwise to lie as in the second one. */
export function compareFiles(files, fromResult = false, firstPage = 1, marked = [], turns = []) {
  const title = fromResult ? t('원본과 결과 비교', 'Compare original and result') : t('두 파일 비교', 'Compare two files');
  const dialog = h('dialog', { class: 'visual-compare', 'aria-label': title });
  const captions = h('div', { class: 'vc-labels' });
  const stage = h('div', { class: 'vc-stage' });
  const message = h('p', { role: 'status', class: 'muted' });
  const pages = h('div', { class: 'vc-pages' });
  const slider = h('input', {
    type: 'range', min: 0, max: 100, value: 50, hidden: true,
    'aria-label': t('비교 경계 위치', 'Comparison divider'),
    oninput() { stage.style.setProperty('--cut', slider.value + '%'); },
  });
  const toggle = h('button', { type: 'button', class: 'btn btn-sm', disabled: true,
    'aria-pressed': 'false', onclick() {
      const overlay = stage.classList.toggle('vc-overlay');
      toggle.setAttribute('aria-pressed', String(overlay));
      slider.hidden = !overlay;
      if (overlay) slider.focus();
    } }, t('겹쳐 보기', 'Overlay'));
  const button = (name, action) => h('button', { type: 'button', class: 'btn btn-sm', onclick: action }, name);
  const close = () => dialog.close();
  const docs = [], images = [];
  let page = firstPage, total = 1;
  function release(canvas) { if (canvas) canvas.width = canvas.height = 0; }
  function clearPages() {
    stage.querySelectorAll('canvas').forEach(canvas => { if (!images.includes(canvas)) release(canvas); });
    fill(stage);
  }
  dialog.addEventListener('close', () => {
    window.removeEventListener('hashchange', close);
    clearPages();
    images.forEach(release);
    docs.forEach(doc => doc.destroy());
    dialog.remove();
  }, { once: true });
  const delta = files[1].size - files[0].size;
  dialog.append(h('div', { class: 'vc-toolbar' }, h('h2', null, title), toggle,
    h('button', { type: 'button', class: 'icon-btn', 'aria-label': t('닫기', 'Close'), onclick: close }, icon('close'))),
    captions, stage, slider, message, pages,
    h('small', { class: 'muted' }, t('용량 차이 ', 'Size change ') + (delta > 0 ? '+' : delta < 0 ? '−' : '') +
      fmtBytes(Math.abs(delta)) + t(' · 화면에 맞춘 미리 보기', ' · Scaled preview')));
  document.body.append(dialog);
  dialog.showModal();
  window.addEventListener('hashchange', close);

  async function draw() {
    if (!dialog.open) return;
    toggle.disabled = true;
    message.textContent = t('미리 보기 준비 중…', 'Preparing preview…');
    fill(pages); fill(captions); clearPages();
    try {
      for (const [i, file] of files.entries()) {
        if (!docs[i] && !images[i]) {
          if (isPdfFile(file)) {
            const doc = await openDoc(file, { promptPassword: false });
            if (!dialog.open) { doc.destroy(); return; }
            docs[i] = doc;
            total = Math.max(total, doc.numPages);
          } else {
            const image = await fileToCanvas(file, { maxSide: 2048 });
            if (!dialog.open) { release(image); return; }
            images[i] = image;
          }
        }
        const doc = docs[i];
        const canvas = images[i] || (page <= doc.numPages
          ? await renderPage(doc, page, { width: 1500, maxPixels: 3200000, turn: i ? 0 : turns[page - 1] }) : null);
        if (!dialog.open) { release(canvas); return; }
        const side = fromResult ? [t('원본', 'Original'), t('결과', 'Result')][i] : ['A','B'][i];
        const dims = doc ? doc.numPages + t('쪽', ' pages') : canvas._orig.width + ' × ' + canvas._orig.height;
        captions.append(h('div', null, h('strong', { title: file.name }, side + ' · ' + file.name),
          h('small', null, extOf(file.name).toUpperCase() + ' · ' + fmtBytes(file.size) + ' · ' + dims)));
        stage.append(h('div', { class: 'vc-pane' }, canvas || t('이 쪽은 없습니다.', 'No matching page.')));
      }
      message.textContent = '';
      toggle.disabled = false;
      if (total > 1) {
        const prev = button(t('이전', 'Previous'), () => { page--; draw(); });
        const next = button(t('다음', 'Next'), () => { page++; draw(); });
        prev.disabled = page === 1;
        next.disabled = page === total;
        const jump = marked.length > 1 ? h('select', { class:'inp', 'aria-label':t('가린 쪽으로', 'Jump to marked page'),
          onchange(e) { page = Number(e.target.value); draw(); } },
          h('option', { value:'', disabled:true, selected:!marked.includes(page) }, t('가린 쪽', 'Marked pages')),
          marked.map(n => h('option', { value:n, selected:page === n }, t('가린 쪽 ', 'Marked page ') + n))) : null;
        fill(pages, prev, h('span', { role: 'status' }, page + ' / ' + total), next, jump);
      }
    } catch (error) {
      if (dialog.open) message.textContent = describeError(error);
    }
  }
  draw();
}
