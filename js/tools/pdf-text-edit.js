import { english, localize, uiText } from '../lang.js';
import { h, fill, icon, toast, confirmBox, bindSaveShortcut } from '../core/dom.js';
import { ACCEPT, baseName, isPdfFile, describeError } from '../core/files.js';
import { openDoc, loadPdf, renderPage } from '../core/pdf.js';
import { dropzone, withProgress, showResult } from '../core/ui.js';
import { editedPdf, pageRuns } from './_po-text.js';

const t = (ko, en) => english ? localize(en) : ko;
const pageHint = t('파란색으로 표시된 글자를 누르거나 목록에서 고르세요.', 'Select blue-outlined text on the page or choose it from the list.');
const note = t('바꾼 글자는 원래 위치와 폭에 맞춰 대체 글꼴로 넣습니다. 글꼴·읽기 순서가 달라질 수 있고 서명과 입력 양식은 유지되지 않을 수 있어요.',
  'Replacement text fits the original position and width using a substitute font. Fonts and reading order may change. Signatures and forms may not carry over.');

async function mount(root, ctx) {
  const host = h('div', { class: 'po-host' });
  root.append(host);
  let file, src, doc, current, selected, ui, busy = false;
  const edits = new Map();
  const count = () => Array.from(edits.values()).reduce((sum, v) => sum + v.changes.size, 0);
  const check = () => { if (!ctx.active) throw new DOMException('Stopped', 'AbortError'); };
  function close() {
    doc?.destroy();
    ui?.paper.querySelector('canvas')?.remove();
    doc = src = current = selected = file = ui = null;
    edits.clear();
  }
  ctx.onCleanup(close);
  ctx.shareForm?.(() => file ? [file] : []);
  const discard = title => !count() && !dirty() || confirmBox(title,
    t('저장하지 않은 변경 사항이 사라집니다. 계속할까요?', 'Unsaved edits will be lost. Continue?'), title);
  ctx.canChangeMode = () => discard(t('다른 탭으로 이동', 'Switch tabs'));
  bindSaveShortcut(ctx, host, () => !busy && !!ui?.work.isConnected, () => save());

  function start() {
    close();
    fill(host, dropzone({ accept: ACCEPT.pdf, title: t('글자를 바꿀 PDF를 선택하세요', 'Choose a PDF to edit'),
      hint: t('글자를 선택할 수 있는 PDF를 사용하세요. 스캔 이미지와 일부 복잡한 서식은 수정할 수 없습니다.',
        'Use a PDF with selectable text. Scans and some complex layouts cannot be edited.'), onFiles: fs => open(fs[0]) }));
  }

  async function task(fn, label) {
    if (busy || !ctx.active) return;
    busy = true;
    if (ui) ui.work.inert = true;
    try { return await withProgress(host, fn, label); }
    catch (error) {
      if (ctx.active && error.name !== 'AbortError') toast(describeError(error), 'error', 6000);
    } finally {
      if (ui) ui.work.inert = false;
      busy = false;
    }
  }

  async function open(input) {
    await task(async () => {
      const next = await openDoc(input);
      try {
        const source = await loadPdf(input);
        check();
        file = input; doc = next; src = source;
        createUI();
        await go(1);
      } catch (error) {
        if (!doc) await next.destroy();
        if (ctx.active) start();
        throw error;
      }
    }, uiText('PDF를 여는 중…'));
  }

  const button = (label, fn, extra = '', symbol) => h('button', { type: 'button', title: label,
    class: 'btn btn-sm ' + extra, onclick: fn }, symbol ? icon(symbol) : null, label);
  function createUI() {
    const pageNum = h('input', { type: 'number', class: 'inp', value: 1, min: 1, max: doc.numPages, step: 1,
      'aria-label': t('쪽 번호', 'Page number'), onchange: () => navigate(Number(pageNum.value)),
      onkeydown: e => { if (e.key === 'Enter' && !e.isComposing) pageNum.blur(); } });
    const arrow = (delta, label) => h('button', { type: 'button', class: 'icon-btn', 'aria-label': label, title: label,
      onclick: () => navigate(current.n + delta) }, icon(delta < 0 ? 'arrowL' : 'arrowR'));
    const prev = arrow(-1, uiText('앞 쪽')), next = arrow(1, uiText('다음 쪽'));
    const summary = h('span', { class: 'hint', role: 'status' });
    const other = button(uiText('다른 파일 열기'), async () => {
      if (await discard(uiText('다른 파일 열기'))) start();
    }, 'btn-ghost');
    const saveBtn = button(t('수정본 저장', 'Save copy'), save, 'btn-primary po-save', 'download');
    const paper = h('div', { class: 'po-paper' });
    const view = h('div', { class: 'po-view' }, paper);
    const status = h('p', { class: 'hint', role: 'status' });
    const list = h('div', { class: 'po-runs' });
    const filter = h('input', { type: 'search', class: 'inp', placeholder: t('이 쪽에서 찾기', 'Find on this page'),
      'aria-label': t('이 쪽에서 찾기', 'Find on this page'), oninput: filterRows, autocomplete: 'off' });
    const original = h('div', { class: 'po-original' });
    const field = h('textarea', { class: 'inp po-value', rows: 3, maxLength: 1000, autocomplete: 'off', spellcheck: false,
      oninput: update, onkeydown: e => {
        if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); apply(); }
      } });
    const ink = h('input', { type: 'color', value: '#000000', oninput: update });
    const bold = h('input', { type: 'checkbox', onchange: update });
    const applyBtn = button(t('적용', 'Apply'), apply, 'btn-primary po-apply');
    const reset = button(t('원문 복원', 'Restore original'), () => { fields(selected); update(); apply(); }, 'btn-ghost po-restore');
    const remove = button(t('글자 삭제', 'Remove text'), () => { field.value = ''; update(); apply(); }, 'po-remove');
    const form = h('div', { class: 'po-form' },
      h('label', { class: 'field' }, h('span', { class: 'lab' }, t('바꿀 글자', 'Replacement text')), original, field),
      h('div', { class: 'po-style' },
        h('label', null, ink, t('글자색', 'Color')), h('label', null, bold, t('굵게', 'Bold')), applyBtn),
      h('div', { class: 'po-actions' }, remove, reset));
    const aside = h('div', { class: 'po-side' }, status, form, filter, list);
    const zoom = h('select', { class: 'inp po-zoom', 'aria-label': t('쪽 크기', 'Zoom'), onchange() {
      paper.style.width = zoom.value + '%';
    } }, [100, 150, 200, 300].map(v => h('option', { value: v }, v === 100 ? t('폭 맞춤', 'Fit width') : v + '%')));
    const bar = h('div', { class: 'po-bar' }, h('div', { class: 'po-nav' }, prev, pageNum, ' / ' + doc.numPages, next), zoom,
      summary, other, saveBtn);
    const work = h('section', { class: 'po-work' }, bar, h('div', { class: 'po-editor' }, view, aside),
      h('p', { class: 'hint' }, note, ' ', t('민감한 정보는 ‘PDF 가리기’로 지우세요.', 'Use Redact PDF for sensitive information.')));
    ui = { pageNum, prev, next, summary, saveBtn, paper, view, work, list, filter, status, original,
      field, ink, bold, applyBtn, reset, remove, form, rows: new Map() };
    fill(host, work);
  }

  const initial = run => ({ text: run.value, ink: run.ink, bold: run.bold });
  const valueFor = run => current.changes.get(run.id) || initial(run);
  const entered = () => ({ text: ui.field.value.replace(/[\u0000-\u001f\u007f]/g, ' '), ink: ui.ink.value, bold: ui.bold.checked });
  const same = (a, b) => a.text === b.text && a.ink === b.ink && a.bold === b.bold;
  const dirty = () => selected && !same(valueFor(selected), entered());
  function update() {
    const changed = dirty();
    ui.saveBtn.disabled = !count() && !changed;
    ui.summary.textContent = t('수정 ', 'Edits ') + count() + (changed ? t(' · 적용 전', ' · Pending') : '');
    ui.applyBtn.disabled = !changed;
    ui.reset.disabled = !selected || (!changed && !current.changes.has(selected.id));
    ui.remove.disabled = !ui.field.value;
  }
  function fields(run, value = initial(run)) {
    ui.original.textContent = t('원문 ', 'Original ') + run.value;
    ui.field.value = value.text;
    ui.ink.value = value.ink;
    ui.bold.checked = value.bold;
  }
  function filterRows() {
    const needle = ui.filter.value.toLocaleLowerCase().trim();
    let matches = 0;
    for (const [id, { row }] of ui.rows) {
      const run = current.runs[id];
      row.hidden = !!needle && !(run.value + ' ' + valueFor(run).text).toLocaleLowerCase().includes(needle);
      if (!row.hidden) matches++;
    }
    if (ui.rows.size) ui.status.textContent = matches ? pageHint : t('일치하는 글자가 없습니다.', 'No matching text.');
  }
  function select(run, origin) {
    selected = run;
    for (const [id, { row, hit }] of ui.rows) {
      const on = id === run?.id;
      for (const btn of [row, hit]) btn.setAttribute('aria-pressed', String(on));
    }
    ui.form.hidden = !run;
    if (run) {
      fields(run, valueFor(run));
      const { row, hit } = ui.rows.get(run.id);
      if (origin === 'canvas' && !row.hidden) ui.list.scrollTop = row.offsetTop - ui.list.clientHeight / 3;
      if (origin === 'list') {
        ui.view.scrollTop = hit.offsetTop - ui.view.clientHeight / 2;
        ui.view.scrollLeft = hit.offsetLeft - ui.view.clientWidth / 3;
      }
    }
    update();
  }
  async function choose(run, origin) {
    if (busy) return;
    if (selected !== run) {
      if (dirty() && !await apply()) return;
      select(run, origin);
    }
    if (!ctx.active || !ui) return;
    ui.field.focus({ preventScroll: true });
    if (matchMedia('(max-width:760px)').matches) ui.form.scrollIntoView({ block: 'nearest' });
  }

  // Use the same rotation/crop viewport as the rendered page. CSS percentages
  // keep the hit areas aligned when the page is resized or zoomed.
  function hitStyle(run) {
    const v = current.viewport;
    const [x, y] = v.convertToViewportPoint(run.x, run.y + run.size * run.ascent);
    const [u, w] = v.convertToViewportPoint(run.x + run.width, run.y - run.size * (1.1 - run.ascent));
    return { left: Math.min(x, u) / v.width * 100 + '%', top: Math.min(y, w) / v.height * 100 + '%',
      width: Math.abs(u - x) / v.width * 100 + '%', height: Math.abs(w - y) / v.height * 100 + '%' };
  }
  function display(canvas) {
    ui.paper.replaceChildren(canvas);
    ui.rows.clear();
    fill(ui.list);
    for (const run of current.runs) {
      if (!run.editable) continue;
      const changed = current.changes.has(run.id);
      const label = valueFor(run).text || t('삭제한 글자', 'Deleted text');
      const hit = h('button', { type: 'button', class: 'po-hit' + (changed ? ' changed' : ''), title: label,
        'aria-label': label, style: hitStyle(run), onclick: () => choose(run, 'canvas') });
      const row = h('button', { type: 'button', class: 'po-line' + (changed ? ' changed' : ''),
        title: label, onclick: () => choose(run, 'list') }, label);
      ui.paper.append(hit);
      ui.list.append(row);
      ui.rows.set(run.id, { row, hit });
    }
    ui.filter.hidden = ui.list.hidden = !ui.rows.size;
    ui.status.textContent = ui.rows.size ? pageHint : current.empty ?
      t('선택 가능한 글자가 없습니다. 스캔한 쪽은 먼저 OCR로 읽어 보세요.', 'No selectable text. Use OCR to read a scanned page.') :
      t('글자의 위치와 원문을 연결할 수 없어 이 쪽은 읽기 전용입니다.', 'This layout could not be matched to the source text. This page is read-only.');
    filterRows();
  }
  async function render(entry) {
    const options = { width: 1800, maxPixels: 5_000_000 };
    if (!entry.changes.size) return renderPage(doc, entry.n, options);
    const data = await editedPdf({ src, doc, edits: new Map([[entry.n, entry]]), preview: entry.n, check });
    check();
    const temp = await openDoc(data);
    try { return await renderPage(temp, 1, options); }
    finally { await temp.destroy(); }
  }
  async function go(n) {
    let entry = edits.get(n);
    if (!entry) {
      try { entry = await pageRuns(src, doc, n); }
      catch { entry = { n, runs: [] }; }
      entry.changes = new Map();
    }
    const canvas = await render(entry);
    check();
    current = entry;
    ui.prev.disabled = n === 1;
    ui.next.disabled = n === doc.numPages;
    ui.pageNum.value = n;
    ui.view.scrollTop = ui.view.scrollLeft = 0;
    ui.filter.value = '';
    display(canvas);
    select(current.runs.find(r => r.editable));
  }

  async function navigate(n) {
    if (busy || !current) return;
    ui.pageNum.value = current.n;
    if (!Number.isInteger(n) || n < 1 || n > doc.numPages || n === current.n) return;
    if (dirty() && !await apply()) return;
    await task(() => go(n), t('쪽 여는 중…', 'Opening page…'));
  }
  async function apply() {
    if (!dirty()) return true;
    return task(async () => {
      const entry = { ...current, changes: new Map(current.changes) };
      const value = entered();
      if (same(initial(selected), value)) entry.changes.delete(selected.id);
      else entry.changes.set(selected.id, value);
      const preview = await render(entry);
      check();
      if (entry.changes.size) edits.set(entry.n, entry);
      else edits.delete(entry.n);
      current = entry;
      display(preview);
      select(selected);
      return true;
    }, t('수정한 쪽 확인 중…', 'Checking edited page…'));
  }

  async function save() {
    if (busy || !ctx.active || !await apply() || !count()) return;
    let stopped = false;
    const verify = () => { check(); if (stopped) throw new DOMException('Stopped', 'AbortError'); };
    busy = true;
    ui.work.inert = true;
    try {
      const bytes = await withProgress(host, progress => editedPdf({ src, doc, edits, progress, check: verify }),
        t('수정본 확인 중…', 'Verifying copy…'), () => { stopped = true; });
      verify();
      showResult(host, { outputs: { name: baseName(file.name) + t('_수정.pdf', '_edited.pdf'), bytes },
        inputs: [file], ctx, note, onBack: () => fill(host, ui.work), onReset: start });
      window.scrollTo({ top: 0 });
    } catch (error) {
      if (ctx.active && error.name !== 'AbortError') toast(describeError(error), 'error');
    } finally { busy = false; if (ui) ui.work.inert = false; }
  }
  start();
  const first = ctx.initialFiles?.find(isPdfFile);
  if (first) await open(first);
}

export default {
  help: [pageHint, t('문구·글자색·굵기를 조정하고 적용하거나 글자를 삭제하세요. 원문 복원으로 되돌릴 수 있습니다.',
    'Change text, color or weight and apply, or delete the text. Restore original reverses the selected edit.'),
    t('수정본 저장을 누르면 변경된 쪽의 글자층을 검사하고 새 PDF를 만듭니다.', 'Save copy checks text on edited pages and creates a new PDF.'), note],
  mount,
};
