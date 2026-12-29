// Original text stays separate from drawn objects. History stores only the
// replacement values. Always locate the matching text in the untouched PDF.
import { english, localize } from '../lang.js';
import { h, icon } from '../core/dom.js';
import { describeError } from '../core/files.js';
import { loadPdf, openDoc, renderPage } from '../core/pdf.js';
import { editedPdf, pageRuns } from './_po-text.js';

const t = (ko, en) => english ? localize(en) : ko;
function linePosition(run, {W,H}) {
  return {left:100*run.x/W+'%',top:100*run.y/H+'%',width:100*run.w/W+'%',height:100*run.h/H+'%'};
}
const original = run => ({ text: run.value, color: run.ink, bold: run.bold });
const same = (a, b) => a.text === b.text && a.color === b.color && a.bold === b.bold;
const label = run => run.text || t('삭제한 글자', 'Deleted text');

function position(run, viewport) {
  const top = run.y + run.size * run.ascent;
  const [x1, y1, x2, y2] = viewport.convertToViewportRectangle(
    [run.x, top, run.x + run.width, top - 1.1 * run.size]);
  return {
    left: 100 * Math.min(x1, x2) / viewport.width + '%',
    top: 100 * Math.min(y1, y2) / viewport.height + '%',
    width: 100 * Math.abs(x2 - x1) / viewport.width + '%',
    height: 100 * Math.abs(y2 - y1) / viewport.height + '%',
  };
}

export function sourceEditor(file, doc) {
  let src, view, draft, preview, disposed = false;
  const entries = new Map();
  const check = () => { if (disposed) throw new DOMException('Stopped', 'AbortError'); };

  // editedPdf briefly swaps page streams while copying. Never read that
  // intermediate document, even if a save overlaps a preview.
  let tail = Promise.resolve();
  function serial(job) {
    const work = tail.then(async () => {
      check();
      src ||= await loadPdf(file);
      check();
      return job();
    });
    tail = work.catch(() => {});
    return work;
  }
  async function readPage(n) {
    if (!entries.has(n)) {
      const entry = await pageRuns(src, doc, n, { pageOnly: true });
      check();
      if (entries.size >= 8) entries.delete(entries.keys().next().value);
      entries.set(n, entry);
    }
    return entries.get(n);
  }
  async function write(changes, page, progress) {
    const edits = new Map();
    for (const n of page ? [page] : Object.keys(changes).map(Number)) {
      const entry = await readPage(n);
      const values = new Map(Object.entries(changes[n]).map(([id, value]) =>
        [Number(id), { text: value.text, ink: value.color, bold: value.bold }]));
      edits.set(n, { ...entry, changes: values });
    }
    return editedPdf({ src, doc, edits, preview: page, sourceFile: file, progress, check });
  }

  async function render(page, changes, options) {
    if (!changes[page]) return renderPage(doc, page, options);
    const key = JSON.stringify([page, changes[page]]);
    // A zoom or resize reuses the last verified single-page PDF.
    if (preview?.key !== key) {
      const bytes = serial(() => write(changes, page));
      preview = { key, bytes };
    }
    const current = preview;
    try {
      const bytes = await current.bytes;
      check();
      const temp = await openDoc(bytes);
      try { return await renderPage(temp, 1, options); }
      finally { await temp.destroy(); }
    } catch (error) {
      if (preview === current) {
        preview = null;
        // Keep failed input reachable even though there is no new canvas.
        if (!draft && view?.page === page && view.changes === changes && view.lastRun) {
          edit(view.lastRun, view.hits.get(view.lastRun));
          draft.input.setAttribute('aria-invalid', 'true');
          draft.panel.append(h('div', { class: 'ed-src-error', role: 'alert' }, describeError(error)));
          draft.place();
        }
      }
      throw error;
    }
  }
  async function exportFile(changes, progress) {
    if (!Object.keys(changes).length) return file;
    const bytes = await serial(() => write(changes, null, progress));
    check();
    return new File([bytes], file.name, { type: 'application/pdf' });
  }

  const valueOf = run => view.changes[view.page]?.[run.id] || original(run);
  const entered = () => ({
    text: draft.input.value.replace(/[\u0000-\u001f\u007f]/g, ' '),
    color: draft.color.value, bold: draft.bold.checked,
  });
  const dirty = () => !!draft && !same(entered(), valueOf(draft.run));

  function cancel() {
    if (!draft) return;
    const last = draft;
    draft = null;
    last.cleanup();
    last.hit.setAttribute('aria-expanded', 'false');
    last.panel.remove();
  }

  function commit() {
    if (!draft) return true;
    const { run } = draft;
    const next = entered();
    const changed = dirty();
    cancel();
    if (changed) {
      const { page, changes } = view;
      const pageChanges = { ...changes[page] };
      if (same(next, original(run))) delete pageChanges[run.id];
      else pageChanges[run.id] = next;
      const updated = { ...changes };
      if (Object.keys(pageChanges).length) updated[page] = pageChanges;
      else delete updated[page];
      view.changes = updated;
      view.lastRun = run;
      updateHits();
      view.onChange(updated);
    }
    return true;
  }

  function edit(run, hit) {
    if (draft?.run === run) { draft.input.focus(); return; }
    commit();
    const value = valueOf(run);
    const input = h('input', { class: 'ed-src-input', type: 'text', maxLength: 1000,
      'aria-label': t('바꿀 글자', 'Replacement text'), autocomplete: 'off', value: value.text });
    const color = h('input', { type: 'color', value: value.color, 'aria-label': t('글자색', 'Color') });
    const bold = h('input', { type: 'checkbox', checked: value.bold });
    const btn = (cl, text, fn, symbol) => h('button', {
      type: 'button', class: 'ed-src-' + cl, onclick: fn, title: text, 'aria-label': text,
    }, symbol ? icon(symbol) : text);
    const finish = () => { commit(); hit.focus({ preventScroll: true }); };
    const restore = btn('restore', t('원문 복원', 'Restore original'), () => {
      input.value = run.value;
      color.value = run.ink;
      bold.checked = run.bold;
      finish();
    });
    const remove = btn('delete', t('글자 삭제', 'Remove text'), () => { input.value = ''; finish(); }, 'trash');
    const apply = btn('apply', t('적용', 'Apply'), finish);
    const dismiss = () => { cancel(); hit.focus({ preventScroll: true }); };
    const panel = h('div', { class: 'ed-src-pop', role: 'dialog', 'aria-label': view.scan ? t('OCR 수정','Edit scan') : t('원문 수정', 'Edit original text') },
      h('div', { class: 'ed-src-heading' }, icon(view.scan ? 'ocr' : 'edit'), h('span', null, run.value),
        view.scan ? h('b',{class:'ed-ocr-score'},'OCR '+Math.round(run.confidence)+'%') : null,
        btn('close', t('취소', 'Cancel'), dismiss, 'close')),
      input,
      h('div', { class: 'ed-src-actions' }, color,
        h('label', null, bold, t('굵게', 'Bold')), restore, remove, apply));
    function style() {
      input.style.color = color.value;
      input.style.fontWeight = bold.checked ? '700' : '400';
      const [r, g, b] = color.value.slice(1).match(/../g).map(c => parseInt(c, 16));
      input.style.backgroundColor = 0.299 * r + 0.587 * g + 0.114 * b > 135 ? '#142035' : '#fff';
      restore.disabled = same(entered(), original(run));
      remove.disabled = !input.value && !valueOf(run).text;
    }
    panel.addEventListener('input', style);
    panel.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Escape') { e.preventDefault(); dismiss(); }
      if (e.key === 'Enter' && e.target === input) {
        e.preventDefault(); finish();
      }
    });
    panel.addEventListener('focusout', e => {
      if (e.relatedTarget && !panel.contains(e.relatedTarget)) commit();
    });
    const { layer, stage } = view;
    layer.append(panel);
    hit.setAttribute('aria-expanded', 'true');
    const scroller = stage.closest('.ed-scroll') || stage.parentElement;
    function place() {
      const frame = scroller.getBoundingClientRect(), page = layer.getBoundingClientRect();
      const anchor = hit.getBoundingClientRect();
      const left = Math.max(0, frame.left) + 6, right = Math.min(innerWidth, frame.right) - 6;
      const top = Math.max(0, frame.top) + 6, bottom = Math.min(innerHeight, frame.bottom) - 6;
      panel.style.width = Math.min(330, right - left) + 'px';
      const w = panel.offsetWidth, height = panel.offsetHeight;
      const y = anchor.bottom + 8 + height <= bottom ? anchor.bottom + 8 : anchor.top - height - 8;
      panel.style.left = Math.max(left, Math.min(anchor.left - 8, right - w)) - page.left + 'px';
      panel.style.top = Math.max(top, Math.min(y, bottom - height)) - page.top + 'px';
    }
    const observer = new ResizeObserver(place);
    observer.observe(stage);
    observer.observe(scroller);
    observer.observe(panel);
    window.addEventListener('scroll', place, true);
    draft = { run, hit, panel, input, color, bold, place, cleanup() {
      observer.disconnect();
      window.removeEventListener('scroll', place, true);
    } };
    style(); place();
    input.focus({ preventScroll: true });
    input.select();
  }

  function updateHits() {
    for (const [run, hit] of view.hits) {
      const changed = !!view.changes[view.page]?.[run.id];
      hit.classList.toggle('changed', changed);
      hit.title = label(valueOf(run));
      hit.setAttribute('aria-label', hit.title);
    }
  }

  async function show({ page, stage, changes, onChange, scan = null, onScan }) {
    if (disposed) return;
    if (view?.page === page && view.stage === stage && view.scan === scan) {
      view.onChange = onChange;
      if (view.changes !== changes) { view.changes = changes; view.lastRun = null; updateHits(); }
      return;
    }
    hide();
    const status = h('div', { class: 'ed-src-state', role: 'status' }, t('원문을 찾고 있어요…', 'Finding editable text…'));
    const layer = h('div', { class: 'ed-src-layer' }, status);
    const active = view = { page, stage, layer, changes, onChange, scan, hits: new Map() };
    for (const event of ['pointerdown', 'mousedown', 'dblclick', 'drop']) {
      layer.addEventListener(event, e => {
        e.stopPropagation();
        if (event === 'drop') e.preventDefault();
        if (event === 'pointerdown' && !draft?.panel.contains(e.target)) commit();
      });
    }
    stage.append(layer);
    try {
      const entry = scan ? {runs:scan.lines} : await serial(() => readPage(page));
      if (active !== view) return;
      const fragment = document.createDocumentFragment();
      for (const run of entry.runs) {
        if (!scan && !run.editable) continue;
        const hit = h('button', { class: 'ed-src-hit' + (scan ? ' ed-ocr-hit' + (run.confidence < 70 ? ' low' : '') : ''),
          type: 'button', style: scan ? linePosition(run, scan) : position(run, entry.viewport),
          'aria-haspopup': 'dialog', 'aria-expanded': 'false', onclick: () => edit(run, hit) });
        if (scan) hit.dataset.line = run.id;
        active.hits.set(run, hit);
        fragment.append(hit);
      }
      if (!active.hits.size) {
        status.textContent = entry.empty ?
          t('선택할 글자가 없습니다.','No selectable text on this page.') :
          t('수정 가능한 원문을 찾지 못했습니다.', 'No editable text found.');
        if (onScan) status.append(h('button',{type:'button',class:'ed-scan-link',onclick:onScan},
          t('OCR로 인식하고 수정','Recognize and edit with OCR')));
        return;
      }
      updateHits();
      status.remove();
      layer.append(fragment);
    } catch (error) {
      if (active === view) {
        status.textContent = describeError(error);
        if (onScan) status.append(h('button',{type:'button',class:'ed-scan-link',onclick:onScan},
          t('OCR로 인식하고 수정','Recognize and edit with OCR')));
      }
    }
  }
  function hide() {
    cancel();
    view?.layer.remove();
    view = null;
  }
  function destroy() {
    disposed = true;
    hide();
    src = preview = null;
    entries.clear();
  }
  return { show, hide, render, exportFile, commit, cancel, dirty, destroy };
}
