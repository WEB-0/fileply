import { english, localize } from '../lang.js';
import { h, modal } from '../core/dom.js';
import { UserError, outputNames, baseName, safeName, tick } from '../core/files.js';
import { openDoc, pageText } from '../core/pdf.js';

const t = (ko, en) => english ? localize(en) : ko;
const pageLabel = n => english ? 'p. ' + n : n + '쪽';

// Only visual matches at the same page size and with the same text are candidates.
// Leave annotations, fields and pages that failed to render out of the selection.
export function paperOnly(rgba) {
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i] < 247 || rgba[i + 1] < 247 || rgba[i + 2] < 247) return false;
  }
  return true;
}

// A nearly white scan can still contain a faint mark or page number.
// Offer it for review without checking its box.
export function nearlyBlankScan(pixels) {
  let specks = 0, tint = 0;
  const count = pixels.length / 4;
  if (count < 10000) return false;
  for (let i = 0; i < pixels.length; i += 4) {
    const channel = Math.min(pixels[i], pixels[i + 1], pixels[i + 2]);
    if (channel < 202 && ++specks > count * 0.00012) return false;
    tint += 255 - channel;
  }
  return tint < count * 12;
}

// Use the thumbnail's dimensions, ink and text length as an inexpensive
// grouping index in every WebView. This is not a duplicate decision. Compare
// all pixels and all extracted text on an index hit, re-rendering earlier
// pages as needed so a long scan never retains a canvas for every page.
function visualBucket(pixels, text, width, height, size) {
  let ink = 0, position = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const density = 765 - pixels[i] - pixels[i + 1] - pixels[i + 2];
    ink += density;
    position += density * (i / 4);
  }
  return [size.w, size.h, width, height, ink, position, text.length].join(':');
}

async function samePage(item, ops, text, pixels) {
  const source = ops.source(item);
  const earlierText = source.image ? '' : await pageText(source.doc, item.page + 1);
  if (text !== earlierText) return false;
  const canvas = await ops.canvas(item);
  try {
    const earlier = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    if (pixels.length !== earlier.length) return false;
    for (let i = 0; i < pixels.length; i++) if (earlier[i] !== pixels[i]) return false;
    return true;
  } finally { canvas.width = canvas.height = 0; }
}

async function identify(it, ops, seen, items) {
  if (it.blank) return { blank: true };
  const source = ops.source(it);
  let text = '';
  if (!source.image) {
    const page = await source.doc.getPage(it.page + 1);
    if ((await page.getAnnotations()).length) return { skipped: true };
    text = await pageText(source.doc, it.page + 1);
  }
  const canvas = await ops.canvas(it);
  try {
    const { width, height } = canvas;
    const pixels = canvas.getContext('2d').getImageData(0, 0, width, height).data;
    if (!text && paperOnly(pixels)) return { blank: true };
    if (!text && nearlyBlankScan(pixels)) return { blank: true, uncertain: true };
    const size = await ops.size(it);
    const key = visualBucket(pixels, text, width, height, size);
    for (const earlier of seen.get(key) || []) {
      if (!ops.active()) break;
      if (await samePage(items[earlier], ops, text, pixels)) return { earlier };
    }
    return { key };
  } finally { canvas.width = canvas.height = 0; }
}

export async function reviewPages(items, ops) {
  const status = h('p', { role: 'status', class: 'hint' });
  const summary = h('div', { class: 'po-summary' });
  const list = h('div', { class: 'po-choices' });
  const progress = h('progress', { max: items.length, value: 0 });
  const title = t('빈 쪽·중복 쪽 찾기', 'Find blank and duplicate pages');
  const note = h('p', { class: 'hint' }, t('흰 쪽과 같은 크기·화면·텍스트의 중복 후보를 찾습니다. 삭제 전에 각 쪽을 확인하세요.',
    'Find white pages and possible duplicates with matching size, appearance and text. Check each page before removal.'));
  const dialog = modal({ title, wide: true, body: h('div', { class: 'po-detect' }, note, progress, status, summary, list),
    actions: [{ label: t('닫기', 'Close'), value: false }, { label: t('고른 쪽 지우기', 'Remove selected pages'), value: true, primary: true }] });
  ops.onDialog(dialog);
  const apply = dialog.box.querySelector('.btn-primary');
  apply.disabled = true;
  const rows = [], seen = new Map();
  let skipped = 0;
  function refresh() {
    const count = rows.filter(r => r.box.checked).length;
    apply.disabled = !count || count >= items.length;
    status.textContent = t('선택 ', 'Selected ') + count + ' / ' + rows.length +
      (skipped ? ' · ' + t('주석이나 읽기 오류로 건너뜀 ', 'Skipped annotations or read errors ') + skipped : '') +
      (count >= items.length ? ' · ' + t('한 쪽 이상 남기세요.', 'Leave at least one page.') : '');
  }
  const open = () => dialog.element.open && ops.active();
  const preview = async index => {
    const item = items[index];
    const src = await ops.thumb(item);
    return h('button', { type: 'button', class: 'po-mini', onclick: () => ops.zoom(item.id),
      title: t('크게 보기', 'Enlarge') + ' · ' + pageLabel(index + 1) },
    h('img', { src, alt: '', loading: 'lazy', style: { transform: 'rotate(' + item.rot + 'deg)' } }),
    h('span', null, pageLabel(index + 1)));
  };
  for (let i = 0; i < items.length && open(); i++) {
    const item = items[i];
    status.textContent = t('확인 중 ', 'Checking ') + (i + 1) + ' / ' + items.length;
    try {
      const found = await identify(item, ops, seen, items);
      if (!open()) break;
      if (found.skipped) skipped++;
      else if (found.key) {
        if (!seen.has(found.key)) seen.set(found.key, []);
        seen.get(found.key).push(i);
      } else {
        const { earlier } = found;
        const earlierThumb = found.blank ? null : await preview(earlier);
        const candidate = await preview(i);
        if (!open()) break;
        const box = h('input', { type: 'checkbox', checked: !found.uncertain, onchange: refresh });
        const detail = found.blank ? t('빈 쪽', 'Blank') + (found.uncertain ? ' ?' : '') : t('중복 후보 · 비교 ', 'Possible duplicate of ') + pageLabel(earlier + 1);
        rows.push({ id: item.id, box, blank: !!found.blank });
        list.append(h('div', { class: 'po-choice' },
          h('label', null, box, h('span', null, h('strong', null, pageLabel(i + 1)), h('small', null, detail))), earlierThumb, candidate));
      }
    } catch { skipped++; }
    progress.value = i + 1;
    if (i % 6 === 0) await tick();
  }
  if (!open()) return null;
  progress.remove();
  if (rows.length) {
    for (const blank of [true, false]) {
      const group = rows.filter(r => r.blank === blank);
      if (!group.length) continue;
      const toggle = h('input', { type: 'checkbox', checked: true, onchange() {
        for (const r of group) r.box.checked = toggle.checked;
        refresh();
      } });
      function syncGroup() {
        toggle.checked = group.every(r => r.box.checked);
        toggle.indeterminate = !toggle.checked && group.some(r => r.box.checked);
      }
      syncGroup();
      for (const r of group) r.box.addEventListener('change', syncGroup);
      summary.append(h('label', null, toggle, (blank ? t('빈 쪽', 'Blank') : t('중복 후보', 'Possible duplicates')) + ' ' + group.length));
    }
    refresh();
  } else {
    apply.hidden = true;
    status.textContent = t('정리할 후보가 없습니다.', 'No candidates found.') +
      (skipped ? ' · ' + t('주석이나 읽기 오류로 건너뜀 ', 'Skipped annotations or read errors ') + skipped : '');
  }
  if (!await dialog) return null;
  return new Set(rows.filter(r => r.box.checked).map(r => r.id));
}

// Literal labels only. Never evaluate user-provided expressions against a PDF.
export function contentLabel(text, by, field = '') {
  const value = text.normalize('NFC').replace(/[\t \u0001\u00a0]+/g, ' ');
  // Limit lookahead around field separators on malformed or very long pages.
  const student = /(?:학 *번|수험 *번호|学籍番号|学生番号|学号|學號|准考证号|準考證號|student *(?:number|no\.?|id)|\bID\b)\s{0,12}[:：#-]?\s{0,12}([\p{L}\d][\p{L}\d._-]{0,34})/iu.exec(value);
  const name = /(?:성 *명|이 *름|姓 *名|氏 *名|お名前|\bname\b)\s{0,12}[:：]?\s{0,12}([가-힣]{2,9}|[\p{L}.'’-]+(?: [\p{L}.'’-]+){0,3})/iu.exec(value);
  const clean = s => s?.replace(/\s+(?:student|school|grade|ID|class|date|number)\b.*/i,'').trim() || '';
  if (by === 'label') {
    const label = field.trim().normalize('NFC');
    if (!label) return '';
    const idx = value.indexOf(label);
    if (idx < 0) return '';
    const suffix = value.slice(idx + label.length).replace(/^[ ：:#-]*/, '').split('\n')[0].trim();
    return suffix || label;
  }
  if (by === 'line') return value.trim().split('\n')[0].trim();
  if (by === 'title') return /(?:제 *목|문서명|タイトル|件名|标题|標題|主旨|\btitle\b|\bsubject\b)\s{0,12}[:：]?\s{0,12}([^\n]+)/i.exec(value)?.[1]?.trim() || '';
  if (by === 'id') return student?.[1] || '';
  if (by === 'name') return clean(name?.[1]);
  return [student?.[1], clean(name?.[1])].filter(Boolean).join('_');
}

function fileStem(raw, fallback) {
  const stem = String(raw).replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069]/gu, '')
    .trim().replace(/\.pdf$/i, '').replace(/^[. ]+/, '').replace(/[. ]+$/, '');
  return safeName(Array.from(stem || fallback).slice(0, 52).join(''));
}
export function splitRows(pages, repeat, stem) {
  let last = '';
  const prefix = Array.from(fileStem(stem, 'PDF')).slice(0, 35).join('');
  return pages.map((key, i) => {
    const start = !i || Boolean(key && (repeat || key !== last));
    if (key) last = key;
    return { key, start, name: fileStem(key, prefix + '_' + (i + 1)) };
  });
}
export function contentGroups(rows) {
  const groups = [];
  rows.forEach((row, i) => {
    if (!i || row.start) groups.push({ name: fileStem(row.name, 'PDF_' + (i + 1)) + '.pdf', pages: [] });
    groups.at(-1).pages.push(i);
  });
  const names = outputNames(groups);
  return groups.map((g, i) => ({ ...g, name: names[i] }));
}

const sessions = new WeakMap();
function signature(opts) { return JSON.stringify([opts.contentBy, opts.contentLabel, opts.contentRepeat]); }
export function reviewedGroups(ctx, file, opts) {
  const data = sessions.get(ctx);
  if (!data || data.file !== file || data.options !== signature(opts) || !data.rows) {
    throw new UserError(t('쪽과 파일 이름을 먼저 확인하세요.', 'Review pages and file names first.'));
  }
  const groups = contentGroups(data.rows);
  if (groups.length < 2) throw new UserError(t('두 번째 파일을 시작할 쪽도 선택하세요.', 'Select a page to start the second file.'));
  return groups;
}

export async function contentPreview(ctx, file, opts) {
  const options = signature(opts);
  let data = sessions.get(ctx);
  if (!data || data.file !== file || data.options !== options || !data.rows) {
    data = { file, options };
    sessions.set(ctx, data);
    if (opts.contentBy === 'label' && !opts.contentLabel?.trim()) throw new UserError(t('찾을 문구를 적어 주세요.', 'Enter a label to find.'));
    const doc = await openDoc(file);
    const labels = [], textRows = [];
    try {
      for (let i = 1; i <= doc.numPages; i++) {
        if (ctx.active === false || sessions.get(ctx) !== data) return null;
        const text = await pageText(doc, i);
        labels.push(Array.from(contentLabel(text, opts.contentBy, opts.contentLabel).slice(0, 222)).slice(0, 110).join(''));
        textRows.push(text.slice(0, 96));
        if (i % 10 === 0) await tick();
      }
    } finally { await doc.destroy(); }
    data.rows = splitRows(labels, opts.contentRepeat === 'each', baseName(file.name));
    data.textRows = textRows;
  }
  const { rows, textRows } = data;
  const list = h('div', { class: 'po-pages' });
  const summary = h('div', { class: 'og-plan-h', role: 'status' });
  const labels = [];
  function update() {
    const groups = contentGroups(rows);
    summary.textContent = english ? t('만들 파일 ', 'Files ') + groups.length + ' · ' + t('전체 쪽 ', 'Total pages ') + rows.length :
      '파일 ' + groups.length + '개 · 전체 ' + rows.length + '쪽';
    for (const g of groups) {
      for (const [i, index] of g.pages.entries()) {
        const view = labels[index];
        view.input.hidden = !!i;
        view.name.textContent = i ? '↳ ' + g.name : g.name;
        view.row.classList.toggle('po-start', !i);
      }
    }
  }
  rows.forEach((entry, i) => {
    const input = h('input', { class: 'inp', type: 'text', value: entry.name, autocomplete: 'off', maxLength: 90,
      'aria-label': pageLabel(i + 1) + ' · ' + t('파일 이름', 'File name'), oninput() { entry.name = input.value; update(); } });
    const name = h('small');
    const check = h('input', { type: 'checkbox', checked: entry.start, disabled: !i, onchange() { entry.start = check.checked; update(); } });
    const row = h('div', { class: 'po-page-row' },
      h('label', null, check, h('span', null, pageLabel(i + 1))),
      h('div', { class: 'po-page-label' }, h('span', null, entry.key || textRows[i] || t('글자 없음', 'No text')), input, name));
    labels.push({ input, name, row });
    list.append(row);
  });
  update();
  return h('div', { class: 'og-plan' }, summary,
    !rows.some(r => r.key) ? h('p', { class: 'note warn' }, textRows.some(s => s.trim()) ?
      t('일치하는 문구가 없어요. 기준을 바꾸거나 직접 시작 쪽을 고르세요.', 'No matches. Change the rule or select start pages.') :
      t('인식된 글자가 없습니다. 먼저 OCR을 실행하거나 시작 쪽을 직접 고르세요.', 'No text found. Run OCR first or select start pages.')) : null,
    h('p', { class: 'hint' }, t('체크한 쪽에서 새 파일을 시작합니다. 나머지 쪽은 앞 파일에 이어집니다. 저장 전에 이름과 범위를 확인하세요.',
      'Checked pages start new files. The rest continue the previous file. Check names and pages before saving.')), list);
}
