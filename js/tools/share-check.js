import { h, fill, t, btn, panel, hint } from './_studio.js';
import { icon } from '../core/dom.js';
import { dropzone, showResult } from '../core/ui.js';
import { baseName, kbBytes, extOf, isImageFile, isPdfFile, describeError } from '../core/files.js';
import { imageType, nameSignals } from '../core/share-review.js';
import { fileToCanvas, encode } from '../core/image.js';
import { openDoc } from '../core/pdf.js';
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
    } finally { doc.destroy(); }
  } else {
    rows.push(line(t('메타데이터', 'Metadata'), t('지원하지 않는 형식 · 이름과 용량만 확인', 'Unsupported format · name and size only'), true));
  }
  return { rows, actions, clean, pages, pdfMetadata, summary: summary || unknown() };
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

// Both entry points use the same checks. Result rows check editable names separately.
export async function reviewFile(host, file, { ctx, id = 1, inline = false, onCopy }) {
  const info = await inspect(file);
  const { rows, clean, actions, pages } = info;
  const pdf = clean === 'pdf';
  const controls = [];
  if (!inline && nameSignals(file.name).length) {
    const name = 'file-' + id + file.name.slice(baseName(file.name).length);
    controls.push(btn(t('이름만 바꾼 사본 만들기', 'Make a renamed copy'), () => onCopy({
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
        if (control.isConnected && ctx.active) onCopy(out);
      } finally { control.disabled = false; }
    }, true));
  }
  const note = pdf ? t('새 이름으로 문서 속성을 지웁니다. 본문·첨부와 주석 작성자는 남습니다. 전자서명이 무효가 될 수 있어요.',
    'Creates a renamed copy. Content, attachments and annotation authors remain. Digital signatures may be invalidated.')
    : t('새 이름으로 다시 저장합니다. 화질이 바뀔 수 있고 움직이는 사진은 한 장만 남아요.',
      'Re-encodes with a neutral name. Quality may change and animations become a single frame.');
  fill(host, h('dl', { class: 'review-details' }, inline ? null : nameRow(file), rows),
    controls.length ? h('div', { class: 'review-copy' }, clean ? hint(note) : null, controls) : null,
    inline ? hint(pages
      ? t('본문과 첨부, 주석은 직접 확인하세요.', 'Check page content, attachments and annotations manually.')
      : t('얼굴과 사진 속 글자는 직접 확인하세요.', 'Check faces and visible text manually.')) : null,
    !inline && actions.length ? h('div', { class: 'review-controls' },
      actions.map(key => btn(ctx.tool(key).title, () => ctx.go(key, [file])))) : null);
  return info.summary;
}

export default {
  help: [
    t('파일명에서 한국 전화번호, 주민등록번호와 비슷한 숫자, 이메일 패턴을 찾습니다.',
      'Checks names for likely Korean phone and resident ID numbers and email addresses.'),
    t('PDF는 문서 정보만 확인합니다. 본문, 첨부 파일, 사진 속 얼굴과 글자는 직접 살펴보세요.',
      'PDF inspection covers document metadata only. Review page content, attachments, faces and visible text yourself.'),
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
      bar, hint(t('이름과 메타데이터는 일부만 인식합니다. 얼굴, 화면 속 글자, PDF 본문·첨부는 직접 확인하세요.',
        'Detection is partial. Review faces, visible text, PDF contents and attachments manually.')));
    intro.classList.add('review-intro');
    const view = h('div', { class: 'form' }, intro, list);
    root.append(view);
    let sequence = 0, queue = Promise.resolve();
    ctx.onCleanup(() => entries.clear());
    add(ctx.initialFiles || []);

    function update() {
      intro.classList.toggle('has-review', entries.size > 0);
      const kb = limit.valueAsNumber;
      const valid = Number.isInteger(kb) && kb >= 1 && kb <= 10000000;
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
          await reviewFile(info, file, { ctx, id, onCopy(outputs) {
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
