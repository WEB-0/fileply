import { english, localize } from '../lang.js';
import { h, fill, icon } from '../core/dom.js';
import { ACCEPT, baseName, describeError, safeName, tick, UserError } from '../core/files.js';
import { encode, fileToCanvas, hasAlpha } from '../core/image.js';
import { lib } from '../core/libs.js';
import { readPhotoInfo } from './image-exif.js';

const t = (ko, en) => english ? localize(en) : ko;
const perPage = [1, 2, 4, 6, 8];
const titleDefault = t('사진대지', 'Photo report');
const notes = new WeakMap();
const dates = new WeakMap();
const json = JSON.stringify;
const clean = text => String(text).replace(/[\u0000-\u001f\ufffe\uffff]/g, ' ').trim();

function capture(file) {
  if (!dates.has(file)) {
    // Read only the header, and keep only the recorded time. No GPS is exported.
    dates.set(file, readPhotoInfo(file.slice(0, 1024 * 1024)).then(info => {
      const stamp = info?.date || '';
      if (!/^\d{4}:\d\d:\d\d \d\d:\d\d:\d\d$/.test(stamp) || stamp.startsWith('0000')) return '';
      const iso = stamp.slice(0, 10).replaceAll(':', '-') + 'T' + stamp.slice(11);
      const date = new Date(iso + 'Z');
      return Number.isFinite(+date) && date.toISOString().slice(0, 19) === iso ? stamp : '';
    }).catch(() => ''));
  }
  return dates.get(file);
}

// Keep edits attached to the loaded photo, even when sorting or changing grids.
async function layout(files, opts, ctx, signal) {
  if (!files.length) throw new UserError(t('사진을 한 장 이상 넣어 주세요.', 'Add at least one photo.'));
  const size = perPage.includes(Number(opts.perPage)) ? Number(opts.perPage) : 4;
  const title = clean(opts.title || titleDefault) || titleDefault;
  if (Array.from(title).length > 42) throw new UserError(t('제목을 42자 이내로 줄여 주세요.', 'Use at most 42 characters for the title.'));
  // The drafts stay the same when the tab changes, and the captions with them.
  const key = ctx?.modeDrafts ?? ctx;
  const session = notes.get(key) || { fields: new WeakMap(), page: 0 };
  if (key) notes.set(key, session);
  const photos = [];
  for (const [i, file] of files.entries()) {
    signal?.throwIfAborted();
    photos.push({ file, original: i, date: opts.order === 'date' ? await capture(file) : '' });
  }
  if (opts.order === 'date') {
    photos.sort((a, b) => Number(!!b.date) - Number(!!a.date) || a.date.localeCompare(b.date));
  }
  const limit = 32;
  for (const [i, photo] of photos.entries()) {
    const label = t('사진 ', 'Photo ') + (i + 1);
    const stem = Array.from(clean(baseName(photo.file.name)));
    const shortName = stem.length <= limit ? stem.join('') : stem.slice(0, limit - 1).join('') + '…';
    const fallback = opts.caption === 'blank' ? '' : opts.caption === 'name' ? shortName : label;
    photo.caption = clean(opts.captions?.[photo.original] ?? session.fields.get(photo.file) ?? fallback);
    photo.label = label;
    if (Array.from(photo.caption).length > limit) {
      throw new UserError(label + ' · ' + t('사진 설명을 줄여 주세요.', 'Shorten this caption.') + ' (' + limit + ')');
    }
  }
  return { photos, session, limit, title, size, pages: Math.ceil(photos.length / size), cols: size <= 2 ? 1 : 2 };
}

async function preview({ files, opts, ctx }) {
  const { photos, session, limit, title, size, pages, cols } = await layout(files, opts, ctx);
  const previous = h('button', { type: 'button', class: 'btn btn-sm', 'aria-label': t('이전 쪽', 'Previous page'),
    onclick: () => show(session.page - 1) }, icon('arrowL'));
  const next = h('button', { type: 'button', class: 'btn btn-sm', 'aria-label': t('다음 쪽', 'Next page'),
    onclick: () => show(session.page + 1) }, icon('arrowR'));
  const number = h('strong', { 'aria-live': 'polite' });
  const grid = h('div', { class: 'report-grid', style: { gridTemplateColumns: 'repeat(' + cols + ',minmax(0,1fr))' } });
  let revision = 0;
  async function show(page) {
    const ticket = ++revision;
    session.page = Math.max(0, Math.min(page, pages - 1));
    const start = session.page * size;
    previous.disabled = !start;
    next.disabled = session.page + 1 === pages;
    number.textContent = session.page + 1 + ' / ' + pages;
    const items = photos.slice(start, start + size);
    const frames = items.map(photo => {
      const frame = h('div', { class: 'report-frame' }, h('div', { class: 'spinner' }));
      const input = h('input', { class: 'inp', type: 'text', maxLength: limit, value: photo.caption,
        placeholder: t('사진 설명', 'Caption'), 'aria-label': photo.label + ' · ' + photo.file.name,
        autocomplete: 'off', oninput() {
          photo.caption = input.value;
          session.fields.set(photo.file, input.value);
        } });
      return { frame, card: h('div', { class: 'report-item' }, frame, input,
        h('small', { title: photo.file.name }, photo.date ? photo.date.slice(0, 10).replaceAll(':', '.') + ' · ' : '', photo.file.name)) };
    });
    fill(grid, frames.map(x => x.card));
    for (const [i, photo] of items.entries()) {
      if (ticket !== revision || ctx?.active === false) return;
      try {
        const canvas = await fileToCanvas(photo.file, { maxSide: cols === 1 ? 600 : 380, raw: { preview: true } });
        fill(frames[i].frame, canvas);
      } catch (e) { fill(frames[i].frame, h('small', null, describeError(e))); }
    }
  }
  await show(session.page);
  return h('section', { class: 'doc-report' },
    h('div', { class: 'report-pager' }, previous, number, next),
    h('h3', null, title), grid,
    h('p', { class: 'hint' }, t('사진 아래 칸에서 설명을 수정하세요.', 'Edit the caption under each photo.')),
    opts.order === 'date' && photos.some(x => !x.date) ? h('p', { class: 'hint' },
      t('촬영 시각이 없는 사진은 뒤에 선택한 순서대로 놓습니다.', 'Undated photos come last in selection order.')) : null);
}

function table(doc, index, { pages, title, size, photos, cols }) {
  const page = index * 2;
  if (index) doc.insertPageBreak(0, page - 1, 0);
  const heading = title + (pages > 1 ? '   ' + (index + 1) + '/' + pages : '');
  doc.insertText(0, page, 0, heading);
  const length = doc.getParagraphLength(0, page);
  doc.splitParagraph(0, page, length);
  doc.applyCharFormat(0, page, 0, length, json({ fontSize: 1550, bold: true }));
  doc.applyParaFormat(0, page, json({ alignment: 'center', spacingAfter: 500 }));
  return { paraIdx: page + 1, rowCount: 2 * Math.ceil(Math.min(size, photos.length - index * size) / cols) };
}

// Embed real HWPX pictures, with separately editable caption cells. Allocate all
// page breaks before inserting controls so a break cannot move a previous table.
async function makeHwpx(plan, quality, progress, signal) {
  const { HwpDocument } = await lib.rhwp();
  const doc = HwpDocument.createEmpty();
  try {
    doc.createBlankDocument();
    const { size, pages, photos, cols } = plan;
    const tables = [];
    for (let i = 0; i < pages; i++) {
      signal?.throwIfAborted();
      tables.push(table(doc, i, plan));
      if (i % 10 === 9) await tick();
    }
    const line = { type: 1, width: 1, color: '#bdc6d1' };
    const border = { borderLeft: line, borderRight: line, borderTop: line, borderBottom: line };
    // Units are 1/7200 inch. Reserve room for the page heading, line and cell margins.
    const cellH = Math.floor(56000 * cols / size) - 3500;
    const maxW = Math.floor(41954 / cols) - 1900;
    const maxH = cellH - 1100;
    const maxSide = Math.ceil(Math.max(maxW, maxH) / 7200 * (quality === 'print' ? 260 : 170));
    for (const [i, photo] of photos.entries()) {
      signal?.throwIfAborted();
      progress(i / photos.length, photo.label + ' / ' + photos.length);
      const page = tables[Math.floor(i / size)];
      const p = page.paraIdx;
      const n = i % size;
      if (!n) page.control = JSON.parse(doc.createTableEx(json({
        sectionIdx: 0, paraIdx: p, charOffset: 0, rowCount: page.rowCount, colCount: cols, treatAsChar: true,
      }))).controlIdx;
      const ctrl = page.control, cell = Math.floor(n / cols) * 2 * cols + n % cols;
      const path = json([{ controlIndex: ctrl, cellIndex: cell, cellParaIndex: 0 }]);
      let canvas;
      try {
        canvas = await fileToCanvas(photo.file, { maxSide });
        const format = hasAlpha(canvas) ? 'png' : 'jpg';
        const blob = await encode(canvas, format, quality === 'print' ? 0.94 : 0.87);
        const data = new Uint8Array(await blob.arrayBuffer());
        const scale = Math.min(maxW / canvas.width, maxH / canvas.height);
        const width = Math.max(1, Math.round(canvas.width * scale));
        const height = Math.max(1, Math.round(canvas.height * scale));
        doc.setCellProperties(0, p, ctrl, cell, json({ ...border, height: cellH }));
        doc.setCellProperties(0, p, ctrl, cell + cols, json({ ...border, height: 3500,
          fillType: 'solid', fillColor: '#f2f4f7' }));
        if (photo.caption) doc.insertTextInCell(0, p, ctrl, cell + cols, 0, 0, photo.caption);
        doc.applyParaFormatInCell(0, p, ctrl, cell + cols, 0, json({ alignment: 'center', lineSpacing: 125 }));
        const result = JSON.parse(doc.insertPictureInCell(0, p, 0, path, data, width, height,
          canvas.width, canvas.height, format, photo.label));
        if (!result.ok) throw new UserError(t('사진을 넣지 못했습니다.', 'The photo could not be added.'));
        doc.setCellPicturePropertiesByPath(0, p, path, result.controlIdx, json({ treatAsChar: true }));
        doc.applyParaFormatInCell(0, p, ctrl, cell, 0, json({ alignment: 'center', lineSpacing: 100 }));
      } catch (e) { throw new UserError(photo.file.name + ' — ' + describeError(e)); }
      finally { if (canvas) canvas.width = canvas.height = 0; }
      await tick();
    }
    signal?.throwIfAborted();
    const bytes = doc.exportHwpx();
    if (!bytes.length || doc.pageCount() !== pages) throw new UserError(t('쪽 배치를 확인해 주세요. 제목이나 설명을 줄여 보세요.', 'Check pagination. Try a shorter title or caption.'));
    return bytes;
  } finally { doc.free(); }
}

export default {
  accept: ACCEPT.image, multiple: true, canStop: true,
  dropTitle: t('사진대지에 넣을 사진을 고르세요', 'Select photos for your report'),
  dropHint: t('사진을 선택하면 설명과 배치를 편집할 수 있어요.', 'Add captions and choose a layout after selecting photos.'),
  action: t('사진대지 만들기', 'Create photo report'),
  help: [
    t('사진을 추가한 뒤 한 쪽에 넣을 사진 수를 정하세요.', 'Add photos and select how many fit on a page.'),
    t('제목과 사진 설명을 입력하고 화살표로 다음 쪽을 확인하세요.', 'Edit the title and captions. Use the arrows to review each page.'),
    t('한글에서 편집할 HWPX와 인쇄용 PDF로 저장하세요.', 'Save an editable HWPX or a printable PDF.'),
  ],
  options: [
    { id: 'title', type: 'text', label: t('문서 제목', 'Report title'), default: titleDefault },
    { id: 'perPage', type: 'seg', label: t('한 쪽에 넣을 사진 수', 'Photos per page'),
      choices: perPage.map(n => [n, String(n)]), default: 4 },
    { id: 'order', type: 'seg', label: t('사진 순서', 'Photo order'), default: 'manual',
      choices: [['manual', t('목록 순서', 'List order')], ['date', t('촬영 시각순', 'Capture time')]] },
    { id: 'caption', type: 'select', label: t('기본 설명', 'Default caption'), default: 'number',
      choices: [['number', t('사진 번호', 'Photo number')], ['name', t('파일 이름', 'File name')], ['blank', t('빈칸', 'Blank')]] },
    { id: 'quality', type: 'seg', label: t('사진 품질', 'Image quality'), default: 'auto',
      choices: [['auto', t('용량 최적화', 'Optimize size')], ['print', t('인쇄용', 'Print')]] },
    { id: 'output', type: 'select', label: t('저장 형식', 'Output'), default: 'both',
      choices: [['both', 'HWPX + PDF'], ['hwpx', 'HWPX'], ['pdf', 'PDF']] },
  ],
  note: t('원본 비율을 유지합니다. 사진 설명은 한글에서 다시 편집할 수 있어요.', 'Photos keep their proportions. Captions remain editable in HWPX.'),
  preview,
  async run({ files, opts = {}, ctx, signal, progress = () => {} }) {
    const plan = await layout(files, opts, ctx, signal);
    const output = opts.output || 'both';
    const weight = output === 'hwpx' ? 1 : 0.6;
    const data = await makeHwpx(plan, opts.quality, (v, m) => progress(v * weight, m), signal);
    const name = safeName(plan.title);
    const document = { bytes: data, name: name + '.hwpx' };
    if (output === 'hwpx') return document;
    const converter = (await import('./hwp-to-pdf.js')).default;
    const pdf = await converter.run({ files: [new File([data], document.name)], opts: { dpi: opts.quality === 'print' ? 250 : 170 },
      progress: (v, m) => { signal?.throwIfAborted(); progress(weight + (v || 0) * (1 - weight), m); } });
    return output === 'pdf' ? pdf : [document, pdf];
  },
};
