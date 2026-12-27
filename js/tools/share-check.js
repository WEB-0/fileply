import { h, fill, t, btn, panel, hint } from './_studio.js';
import { pdfDrafts, recheckPdf } from '../core/pdf-limit.js';
import { uiText } from '../lang.js';
import { reviewPatterns, scanText, structureFlags } from '../core/pdf-review.js';
import { pageRanges } from '../core/pdf-report.js';
import { icon } from '../core/dom.js';
import { dropzone, showResult } from '../core/ui.js';
import { baseName, tick, kbBytes, extOf, isImageFile, isPdfFile, describeError } from '../core/files.js';
import { imageType, nameSignals } from '../core/share-review.js';
import { fileToCanvas, encode } from '../core/image.js';
import { loadPdf, openDoc } from '../core/pdf.js';
import { readPhotoInfo } from './image-exif.js';

const labels = {
  phone: t('전화번호', 'phone'), id: t('식별번호', 'ID number'), email: t('이메일', 'email'),
};
const unknown = () => t('확인하지 못함', 'Not checked');
const empty = () => t('읽힌 항목 없음', 'None detected');
const line = (key, value, warn = false) => h('div', { class: warn ? 'review-warning' : '' },
  h('dt', null, key), h('dd', null, value));

function nameRow(file) {
  const signals = nameSignals(file.name);
  return line(t('파일명', 'File name'), signals.length
    ? signals.map(key => labels[key]).join(' · ') + t(' 형태 확인 필요', ' pattern — check before sharing')
    : t('검사한 번호·이메일 패턴 없음', 'No matching number or email pattern'), !!signals.length);
}

async function inspect(file) {
  const type = imageType(new Uint8Array(await file.slice(0, 12).arrayBuffer()));
  const rows = [];
  const ext = extOf(file.name).replace(/^jpeg$/, 'jpg');
  const mismatch = type && ext !== type;
  rows.push(line(t('파일 형식', 'Format'), mismatch
    ? type.toUpperCase() + t(' · 확장자 불일치', ' · extension mismatch')
    : type.toUpperCase() || file.type || ext.toUpperCase() || unknown(), mismatch));
  let actions = [], clean = '', summary = '', pages, pdfMetadata;
  if (type || isImageFile(file)) {
    const image = await fileToCanvas(file, { maxSide: 180 });
    const { width, height } = image._orig;
    image.width = image.height = 0;
    rows.push(line(t('해상도', 'Resolution'), width + ' × ' + height + ' px'));
    const info = type && file.size <= 64 * 1024 * 1024 ? await readPhotoInfo(file) : null;
    actions = ['image-mosaic', 'image-compress', 'photo-form'];
    if (info) {
      const found = [info.exif && 'EXIF', info.xmp && t('XMP 또는 문자 정보', 'XMP or text'),
        (info.make || info.model) && t('기기', 'device'), info.date && t('촬영 시각', 'date')].filter(Boolean);
      rows.push(line(t('위치', 'Location'), info.gps ? t('GPS 태그 있음', 'GPS tags found') : empty(), !!info.gps));
      rows.push(line(t('사진 정보', 'Photo data'), found.join(' · ') || empty(), !!found.length));
      if (found.length || info.gps) {
        summary = t('사진 정보 확인 필요', 'Review photo metadata');
        if (!mismatch && width * height <= 60000000) clean = type;
      } else summary = t('GPS·EXIF·XMP 미검출', 'No GPS, EXIF or XMP detected');
    } else {
      rows.push(line(t('GPS·사진 정보', 'GPS and metadata'),
        t('확인하지 못함 · 64MB 이하 JPG, PNG, WebP 지원', 'Not checked · JPEG, PNG and WebP up to 64 MB'), true));
      actions.unshift('image-exif');
    }
    if (mismatch) summary = t('확장자 확인 필요', 'Check file extension');
  } else if (isPdfFile(file)) {
    const doc = await openDoc(file, { promptPassword: false });
    try {
      const { info, metadata } = await doc.getMetadata();
      pages = doc.numPages;
      rows.push(line(t('문서 분량', 'Pages'), String(pages)));
      const tags = ['Author','Title','Subject','Keywords','Creator','Producer','CreationDate','ModDate'].filter(k => info?.[k]);
      if (metadata) tags.push('XMP');
      pdfMetadata = tags.length > 0;
      rows.push(line(t('문서 정보', 'Document metadata'), tags.join(' · ') || empty(), !!tags.length));
      summary = tags.length ? t('문서 정보 확인 필요', 'Review document metadata')
        : t('검사한 문서 정보 미검출', 'No matching PDF metadata detected');
      actions = ['redact','compress'];
      if (info?.EncryptFilterName || info?.IsSignaturesPresent) {
        rows.push(line(t('보호·서명', 'Protection'), t('보호·서명 PDF는 사본 정리를 지원하지 않습니다.',
          'Quick cleanup is unavailable for protected or signed PDFs.'), true));
        summary = t('보호·서명 확인 필요', 'Check protection or signatures');
      } else if (tags.length) clean = 'pdf';
    } finally { await doc.destroy(); }
  } else {
    rows.push(line(t('메타데이터', 'Metadata'), t('지원하지 않는 형식 · 이름과 용량만 확인', 'Unsupported format · name and size only'), true));
  }
  return { rows, actions, clean, pages, pdfMetadata, summary: summary || unknown() };
}

async function reviewExtras(file, info) {
  const title = t('첨부·양식·주석·링크', 'Attachments, forms, annotations and links');
  const unchecked = reason => {
    info.rows.push(line(title, reason, true));
    info.summary += t(' · 추가 항목 미확인', ' · Extra items unchecked');
  };
  if (file.size > 64000000)
    return unchecked(t('64MB 초과 · 직접 확인하세요.', 'Over 64 MB · review manually.'));
  try {
    const doc = await loadPdf(new Uint8Array(await file.arrayBuffer()));
    if (doc.getPageCount() !== info.pages) return unchecked(unknown());
    const { attachments, forms, attached, widgets, comments, links } = structureFlags(doc, window.PDFLib);
    if (!attachments && !forms && !comments.length && !links.length) {
      info.rows.push(line(title, empty()));
      return;
    }
    const add = (label, pages) => info.rows.push(line(label,
      pages.length ? pageRanges(pages) + t('쪽', '') : t('문서에 있음', 'In document'), true));
    if (attachments) add(t('첨부 파일', 'Attachments'), attached);
    if (forms) add(t('양식', 'Forms'), widgets);
    if (comments.length) add(t('주석', 'Annotations'), comments);
    if (links.length) add(t('링크', 'Links'), links);
    info.summary += t(' · 추가 항목 확인 필요', ' · Review extra items');
  } catch { unchecked(unknown()); }
}

async function cleanCopy(file, id, format, pages) {
  if (format === 'pdf') {
    const { stripInfo } = await import('./metadata.js');
    // Passing raw bytes keeps the quick action out of the password/unlock workflow.
    const { bytes } = await stripInfo(new Uint8Array(await file.arrayBuffer()), { annotAuthors: false });
    const copy = new File([bytes], 'document-' + id + '.pdf', { type: 'application/pdf' });
    const check = await inspect(copy);
    if (check.pages !== pages || check.pdfMetadata !== false)
      throw Error(t('사본의 문서 정보와 쪽 수를 확인하지 못했습니다.', 'Could not verify PDF metadata and page count.'));
    return { name: copy.name, blob: copy,
      note: t('문서 속성과 쪽 수를 다시 확인했어요. 본문과 주석 작성자는 그대로예요.',
        'Properties and page count rechecked. Page content and annotation authors remain.') };
  }
  const image = await fileToCanvas(file);
  let blob;
  try { blob = await encode(image, format, 0.94); }
  finally { image.width = image.height = 0; }
  const meta = await readPhotoInfo(blob);
  if (!meta || meta.gps || meta.exif || meta.xmp) throw Error(t('사본 정보를 확인하지 못했습니다.', 'Could not verify the copy.'));
  return { name: 'photo-' + id + '.' + format, blob,
    note: t('사본에서 EXIF·GPS·XMP가 읽히지 않았습니다. 사진 내용도 확인하세요.',
      'No EXIF, GPS or XMP detected in the copy. Review visible content too.') };
}

function reviewActions(ctx, current, result, getLimit) {
  const { hits, pages, empty } = result;
  if (!ctx.go || (!hits.length && !empty.length)) return null;
  function open(tool) {
    const file = current();
    const drafts = pdfDrafts(tool, file, getLimit());
    if (tool === 'redact') drafts.set('reviewPages', { file, hits, pages });
    else drafts.set('ocr', { pages: pageRanges(empty) });
    ctx.go(tool, [file], drafts);
  }
  return h('div', { class: 'review-controls' },
    hits.length ? h('button', { class:'btn review-redact', type:'button', onclick:() => open('redact') },
      t('감지된 쪽 가리기', 'Review in Redact PDF')) : null,
    empty.length ? btn(t('글자 없는 쪽 OCR', 'OCR pages without text'), () => open('ocr')) : null);
}

function textReview(file, ctx, onSummary, current, getLimit) {
  const start = t('본문에서 개인정보 찾기', 'Check page text');
  const status = h('span', { role: 'status' });
  const report = h('div', { class: 'text-findings' });
  let running = false, stopped = false;
  const control = btn(start, async () => {
    if (running) {
      stopped = true;
      control.disabled = true;
      status.textContent = t('중지 중…', 'Stopping…');
      return;
    }
    running = true;
    stopped = false;
    fill(report);
    onSummary?.('');
    const active = () => !stopped && control.isConnected && ctx.active;
    control.textContent = t('중지', 'Stop');
    status.textContent = t('PDF 여는 중…', 'Opening PDF…');
    let doc;
    try {
      doc = await openDoc(file, { promptPassword: false });
      const result = await scanText(doc, active, async (n, total) => {
        if (n === 1 || n % 5 === 0 || n === total) {
          status.textContent = n + ' / ' + total + t('쪽 검사 중', ' pages');
          await tick();
        }
      });
      if (!result) return;
      const { pages, hits, empty, failed, total } = result;
      const count = total - empty.length - failed.length;
      const summary = t(total + '쪽 중 ' + hits.length + '쪽에서 발견',
        'Possible matches on ' + hits.length + ' pages out of ' + total)
        + (count < total ? t(' · 미확인 ', ' · unchecked ') + (total - count) + t('쪽', ' pages') : '');
      status.textContent = summary;
      onSummary?.(summary);
      const rows = [];
      const add = (title, numbers) => {
        if (numbers.length) rows.push(line(title, pageRanges(numbers) + t('쪽', ''), true));
      };
      for (const { id, label } of reviewPatterns()) add(uiText(label), pages[id]);
      add(t('읽힌 글자 없음', 'No text extracted'), empty);
      add(t('읽기 실패', 'Could not read'), failed);
      fill(report, rows.length ? h('dl', { class: 'review-details' }, rows) : null,
        hint(t('쪽 번호만 표시해요. 이름과 이미지 속 글자, 인식 오류는 직접 확인하세요.',
          'Only page numbers are shown. Check names, images and recognition errors manually.')),
        reviewActions(ctx, current, result, getLimit));
    } catch {
      status.textContent = t('본문을 확인하지 못했어요.', 'Could not check page text.');
    } finally {
      if (!active()) status.textContent = t('검사를 중지했어요.', 'Check stopped.');
      if (!report.childElementCount) control.textContent = start;
      else control.textContent = t('다시 검사', 'Recheck text');
      control.disabled = running = false;
      doc?.destroy();
    }
  });
  return h('div', { class: 'text-review' },
    h('div', { class: 'review-controls' }, control, status),
    hint(t('선택 가능한 글자에서 전화번호·주민등록번호·이메일 형식을 찾아요.',
      'Checks selectable text for Korean phone numbers, resident IDs and email patterns.')), report);
}

// Both entry points use the same checks. Result rows check editable names separately.
export async function reviewFile(host, file, { ctx, id = 1, inline = false, onCopy, onSummary, current = () => file, getLimit = () => undefined }) {
  const info = await inspect(file);
  if (info.pages) await reviewExtras(file, info);
  const { rows, clean, actions, pages } = info;
  const pdf = clean === 'pdf';
  const deliver = output => onCopy(pages ? recheckPdf(output, getLimit()) : output);
  const controls = [];
  if (!inline && nameSignals(file.name).length) {
    const name = 'file-' + id + file.name.slice(baseName(file.name).length);
    controls.push(btn(t('이름만 바꾼 사본 만들기', 'Make a renamed copy'), () => deliver({
      name, blob: file, note: t('파일 내용과 메타데이터는 그대로예요.', 'Contents and metadata are unchanged.'),
    }), !clean));
  }
  if (clean) {
    const label = pdf ? t('문서 정보 뺀 사본 만들기', 'Make a copy without PDF metadata')
      : t('사진 정보 뺀 사본 만들기', 'Make a copy without photo metadata');
    controls.push(btn(label, async e => {
      const control = e.currentTarget;
      control.disabled = true;
      try {
        const out = await cleanCopy(file, id, clean, pages);
        if (control.isConnected && ctx.active) deliver(out);
      } finally { control.disabled = false; }
    }, true));
  }
  const note = pdf ? t('새 이름으로 문서 속성을 지웁니다. 본문·첨부·양식·주석·링크는 남을 수 있어요. 전자서명이 무효가 될 수 있어요.',
    'Creates a renamed copy. Content, attachments, forms, annotations and links may remain. Digital signatures may be invalidated.')
    : t('새 이름으로 다시 저장합니다. 화질이 바뀔 수 있고 움직이는 사진은 한 장만 남아요.',
      'Re-encodes with a neutral name. Quality may change and animations become a single frame.');
  fill(host, h('dl', { class: 'review-details' }, inline ? null : nameRow(file), rows),
    pages ? textReview(file, ctx, text => onSummary?.([info.summary, text].filter(Boolean).join(' · ')), current, getLimit) : null,
    controls.length ? h('div', { class: 'review-copy' }, clean ? hint(note) : null, controls) : null,
    inline ? hint(pages
      ? t('첨부·양식·주석·링크의 내용은 직접 확인하세요.', 'Check the contents of attachments, forms, annotations and links manually.')
      : t('얼굴과 사진 속 글자는 직접 확인하세요.', 'Check faces and visible text manually.')) : null,
    !inline && actions.length ? h('div', { class: 'review-controls' },
      actions.map(key => {
        const button = btn(ctx.tool(key).title, () => ctx.go(key, [file], pages ? pdfDrafts(key, file, getLimit()) : undefined));
        if (key === 'redact') button.classList.add('general-redact');
        return button;
      })) : null);
  return info.summary;
}

export default {
  help: [
    t('파일명에서 한국 전화번호, 주민등록번호와 비슷한 숫자, 이메일 패턴을 찾습니다.',
      'Checks names for likely Korean phone and resident ID numbers and email addresses.'),
    t('PDF 본문 검사를 누르면 번호나 이메일 형식이 있는 쪽을 찾습니다. 64MB 이하 PDF는 첨부·양식·주석·링크가 있는지도 확인합니다.',
      'Run a page check to locate number and email patterns in PDF text. PDFs up to 64 MB are also checked for attachment, form, annotation and link references.'),
  ],
  mount(root, ctx) {
    const entries = new Map();
    const list = h('div', { class: 'form' });
    const status = h('span', { role: 'status', class: 'muted' });
    const limit = h('input', { type: 'number', class: 'inp', min: 1, max: 10000000, value: 5000,
      oninput: update });
    const bar = h('div', { class: 'review-bar' }, h('label', null,
      t('파일당 기준 (KB)', 'Limit per file (KB)'), limit), status,
      btn(t('목록 비우기', 'Clear list'), () => { entries.clear(); fill(list); update(); }));
    const intro = panel(dropzone({ multiple: true, onFiles: add, title: t('공유할 파일 선택', 'Choose files to review'),
      hint: t('사진·PDF는 메타데이터까지, 다른 파일은 이름과 용량을 확인해요.', 'Check photo and PDF metadata, plus file names and sizes for any format.') }),
      bar, hint(t('PDF 본문은 따로 검사할 수 있어요. 사진 속 얼굴과 글자, 첨부 파일은 직접 확인하세요.',
        'Page text checks are optional. Review faces, images and attachments manually.')));
    intro.classList.add('review-intro');
    const view = h('div', { class: 'form' }, intro, list);
    root.append(view);
    let sequence = 0, queue = Promise.resolve();
    ctx.onCleanup(() => entries.clear());
    add(ctx.initialFiles || []);

    function getLimit() {
      const kb = limit.valueAsNumber;
      return Number.isInteger(kb) && kb >= 1 && kb <= 10000000 ? kb / 1000 : undefined;
    }

    function update() {
      intro.classList.toggle('has-review', entries.size > 0);
      const kb = limit.valueAsNumber;
      const valid = getLimit() != null;
      let over = 0;
      for (const [file, item] of entries) {
        const exceeds = valid && file.size > kbBytes(kb);
        if (exceeds) over++;
        item.size.classList.toggle('review-warning', exceeds);
        item.size.textContent = file.size.toLocaleString() + ' B' + (exceeds ? t(' · 초과', ' · over') : '');
      }
      status.textContent = valid
        ? entries.size + t('개 중 기준 초과 ', ' files · over limit ') + over + t('개', '')
        : t('1~10,000,000 사이의 정수를 입력하세요.', 'Enter an integer from 1 to 10,000,000.');
    }

    function add(files) {
      for (const file of files) {
        if (entries.has(file)) continue;
        const id = ++sequence;
        const size = h('small');
        const info = h('div', null, t('확인 중…', 'Inspecting…'));
        const card = panel(h('div', { class: 'review-head' },
          h('div', null, h('strong', null, file.name), size),
          h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('빼기 ', 'Remove ') + file.name,
            onclick() { entries.delete(file); card.remove(); update(); } }, icon('close'))), info);
        list.append(card);
        const item = { size };
        entries.set(file, item);
        queue = queue.then(async () => {
          if (entries.get(file) !== item) return;
          await reviewFile(info, file, { ctx, id, getLimit, onCopy(outputs) {
            if (!ctx.active || entries.get(file) !== item) return;
            showResult(root, {
              inputs: [file], outputs, ctx, backLabel: t('검사 목록으로', 'Back to review'),
              onBack: () => { fill(root, view); card.scrollIntoView({ block: 'center' }); },
            });
            root.scrollIntoView({ block: 'start' });
          } });
        }).catch(error => fill(info, h('dl', { class: 'review-details' }, nameRow(file)),
          hint(t('내부 정보 확인 실패 · ', 'Could not inspect contents · ') + describeError(error))));
      }
      update();
    }
  },
};
