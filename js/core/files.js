import { uiText } from '../lang.js';
// 파일 읽기·이름·내려받기·ZIP 같은 공통 기능
import { lib, LibError } from './libs.js';

/** 사용자에게 그대로 보여 줘도 되는 오류 */
export class UserError extends Error {
  constructor(message) { super(message); this.name = 'UserError'; }
}

/** 어떤 오류든 사용자용 문장으로 바꿉니다. */
export function describeError(e) {
  if (!e) return uiText('알 수 없는 문제가 생겼습니다.');
  if (e instanceof UserError || e instanceof LibError) return e.message;
  const m = String(e.message || e);
  if (e.name === 'PasswordException') return uiText('암호가 걸린 PDF입니다. 암호를 입력해야 열 수 있습니다.');
  if (e.name === 'InvalidPDFException' || /Invalid PDF|No PDF header|Failed to parse PDF/i.test(m)) {
    return uiText('PDF 파일이 손상되었거나 PDF 형식이 아닙니다. ‘PDF 복구’ 도구를 먼저 써 보세요.');
  }
  if (/encrypted/i.test(m)) return uiText('암호가 걸린 PDF입니다. ‘PDF 암호 풀기’ 도구로 먼저 풀어 주세요.');
  if (/out of memory|allocation|Maximum call stack|Array buffer allocation/i.test(m)) {
    return uiText('파일이 너무 커서 브라우저 메모리가 부족합니다. 쪽 수를 나누거나 해상도를 낮춰 보세요.');
  }
  // A part of the page that was never saved for use offline. Every browser says it in its own words.
  if (/dynamically imported module|importing a module script failed/i.test(m)) {
    return uiText('필요한 구성 요소를 내려받지 못했습니다. 인터넷 연결을 확인한 뒤 다시 시도해 주세요.');
  }
  return uiText('처리하는 중에 문제가 생겼습니다. (') + m.slice(0, 160) + ')';
}

// Single-frame conversions beyond the native browser encoders.
export const extraImages = ['tiff', 'bmp', 'avif', 'gif', 'ico', 'psd', 'jxl', 'jp2', 'tga',
  'qoi', 'ppm', 'pbm', 'dds', 'pcx', 'exr', 'hdr'];
export const imageFormats = ['jpg', 'png', 'webp', ...extraImages];
export const rawFormats = ['dng','arw','nef','nrw','cr2','cr3','raf','rw2','orf','pef','srw'];
export const isRaw = f => rawFormats.includes(extOf(f.name));
export const ACCEPT = {
  pdf: '.pdf,application/pdf',
  image: 'image/*,.heic,.heif,.jpeg,.svg,.tif,' + [...imageFormats,...rawFormats].map(ext => '.' + ext).join(','),
};

export const MIME = {
  pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp',
  tiff: 'image/tiff', avif: 'image/avif', ico: 'image/x-icon', jxl: 'image/jxl', jp2: 'image/jp2',
  psd: 'image/vnd.adobe.photoshop', gif: 'image/gif', bmp: 'image/bmp', svg: 'image/svg+xml', txt: 'text/plain;charset=utf-8',
  html: 'text/html;charset=utf-8', md: 'text/markdown;charset=utf-8', csv: 'text/csv;charset=utf-8',
  json: 'application/json', zip: 'application/zip',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  hwp: 'application/x-hwp', hwpx: 'application/hwp+zip',
};

export const extOf = name => (/\.([^.\/\\]+)$/.exec(name || '') || [, ''])[1].toLowerCase();
export const baseName = name => String(name || uiText('파일')).replace(/\.[^.\/\\]+$/, '');
// ZIP을 Windows에서 풀 때도 장치 이름과 끝의 공백·마침표로 인한 충돌을 피합니다.
const deviceName = /^(?:con|prn|aux|nul|(?:com|lpt)[1-9¹²³]) *(?:\.|$)/i;
export function safeName(name) {
  const cleaned = String(name).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
    .trim().replace(/[. ]+$/u, '') || uiText('파일');
  return deviceName.test(cleaned) ? '_' + cleaned : cleaned;
}

// Attachment limits use decimal units. Internal memory thresholds are separate.
export const kbBytes = kb => Math.round(kb * 1000);
export function fmtBytes(n) {
  if (n == null || isNaN(n)) return '';
  if (n < 1000) return n + ' B';
  if (n < 1000000) return (n / 1000).toFixed(n < 10000 ? 1 : 0) + ' KB';
  if (n < 1000000000) return (n / 1000000).toFixed(n < 10000000 ? 2 : 1) + ' MB';
  return (n / 1000000000).toFixed(2) + ' GB';
}

export const isPdfFile = f => /pdf$/i.test(f.type || '') || extOf(f.name) === 'pdf';
export const isImageFile = f => isRaw(f) || extraImages.includes(extOf(f.name)) || /^image\//.test(f.type || '') || /^(jpe?g|png|webp|gif|bmp|svg|heic|heif|avif|tiff?)$/.test(extOf(f.name));

/** accept 문자열(".pdf,image/*")에 맞는 파일만 남깁니다. */
export function filterAccept(files, accept) {
  if (!accept) return files;
  const rules = accept.split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
  return files.filter(f => {
    const ext = '.' + extOf(f.name), type = (f.type || '').toLowerCase();
    return rules.some(r => r.startsWith('.') ? r === ext : r.endsWith('/*') ? type.startsWith(r.slice(0, -1)) : r === type);
  });
}

/** File/Blob → Uint8Array */
export async function readBytes(file) {
  if (file instanceof Uint8Array) return file;
  return new Uint8Array(await file.arrayBuffer());
}
export const readText = (file, enc = 'utf-8') => file.arrayBuffer().then(b => new TextDecoder(enc).decode(b));

// Windows에서 저장한 텍스트와 CSV는 UTF-16 BOM이 있거나 CP949일 수 있습니다.
// 브라우저의 EUC-KR 디코더는 CP949 확장 문자도 읽습니다.
export function decodeText(bytes, { fatal = false } = {}) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le', { fatal }).decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be', { fatal }).decode(bytes);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch {
    // 중간에 잘린 글자가 있는 UTF-8 파일도 있으므로 깨진 글자가 더 적은 쪽을 고릅니다.
    const korean = new TextDecoder('euc-kr', { fatal }).decode(bytes), utf8 = new TextDecoder().decode(bytes);
    const broken = text => text.split('\ufffd').length;
    return broken(utf8) < broken(korean) ? utf8 : korean;
  }
}

// '표', '홍철'처럼 CP949 바이트가 유효한 UTF-8이기도 한 경우가 있습니다.
// BOM이 없으면 HTML 머리말의 한국어 문자셋 선언을 우선합니다.
function decodeWorkbookText(bytes) {
  if (bytes[0] !== 0xff && bytes[0] !== 0xfe &&
      !(bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf)) {
    const head = new TextDecoder().decode(bytes.subarray(0, 4096))
      .replace(/<!--[\s\S]*?(?:-->|$)/g, '').split(/<\/head\s*>|<body\b|<table\b/i, 1)[0];
    const meta = head.match(/<meta\b[^>]*\bcharset\s*=\s*["']?([\w-]+)/i);
    if (meta && /^(?:euc-?kr|(?:x-)?windows-949|cp949|ms949|ks_c_5601-1987)$/i.test(meta[1])) {
      try { return new TextDecoder('euc-kr', { fatal: true }).decode(bytes); }
      catch { /* 잘못된 선언이 있을 때는 원래 자동 판별을 사용합니다. */ }
    }
  }
  return decodeText(bytes);
}

/** 엑셀 파일을 읽습니다. 웹페이지로 저장된 .xls 는 라이브러리가 늘 UTF-8 로 읽으므로, CP949 한글이 깨지지 않게 글자로 바꿔 넘깁니다. */
export function readWorkbook(XLSX, bytes, options) {
  const web = /^\s*</.test(decodeText(bytes.subarray(0, 1024)));
  return XLSX.read(web ? decodeWorkbookText(bytes).trimStart() : bytes, { ...options, type: web ? 'string' : 'array' });
}

// HTML로 저장한 .xls에는 행·열의 숨김 정보가 태그와 스타일에만 있습니다.
// 문서에 붙이지 않는 템플릿과 스타일시트로 읽어 그림·외부 CSS를 불러오지 않습니다.
export function readVisibleWorkbook(XLSX, bytes, options) {
  const book = readWorkbook(XLSX, bytes, options);
  if (book.bookType !== 'html') return book;
  const template = document.createElement('template');
  template.innerHTML = decodeWorkbookText(bytes);
  const root = template.content, tables = root.querySelectorAll('table');
  if (tables.length !== book.SheetNames.length) throw new Error('Inconsistent HTML tables');

  // 내보낸 표에서 쓰는 .클래스와 tr.클래스 같은 간단한 선택자만 읽습니다.
  const classes = new Map();
  for (const node of root.querySelectorAll('style')) {
    const css = new CSSStyleSheet();
    css.replaceSync(node.textContent);
    for (const rule of css.cssRules) {
      for (const selector of rule.selectorText?.split(',') || []) {
        const match = /^(\w*)\.([\w-]+)$/u.exec(selector.trim());
        if (!match) continue;
        const [, tag, name] = match;
        if (!classes.has(name)) classes.set(name, []);
        classes.get(name).push({ tag: tag.toLowerCase(), style: rule.style });
      }
    }
  }
  const zero = value => /^0+(?:\.0+)?(?:[a-z]+|%)?$/i.test(value?.trim());
  const hidden = (el, size) => {
    const hides = style => style.display === 'none' || ['hidden', 'collapse'].includes(style.visibility) || zero(style[size]);
    if (el.hidden || zero(el.getAttribute(size)) || hides(el.style)) return true;
    return [...el.classList].some(name => classes.get(name)?.some(({ tag, style }) =>
      (!tag || tag === el.localName) && hides(style)));
  };
  for (const [i, table] of tables.entries()) {
    if (table.querySelector('table')) throw new Error('Nested HTML tables');
    const hideTable = hidden(table, 'height') || hidden(table, 'width');
    const rows = [...table.querySelectorAll('tr')].map(row => ({
      hidden: hideTable || hidden(row.parentElement, 'height') || hidden(row, 'height'),
    }));
    const cols = [];
    for (const group of table.querySelectorAll('colgroup')) {
      const hideGroup = hidden(group, 'width');
      const children = group.querySelectorAll('col');
      for (const col of children.length ? children : [group]) {
        if (cols.length + col.span > 16384) throw new Error('Too many HTML columns');
        cols.push(...Array(col.span).fill({ hidden: hideGroup || hidden(col, 'width') }));
      }
    }
    // 일부 업무 시스템은 열 대신 각 셀에 숨김을 지정합니다. 빈 셀로 바꿔
    // 열 위치와 병합 범위만 남기고 원본 값(data-v), 링크 등은 넘기지 않습니다.
    let cleared = false;
    for (const cell of table.querySelectorAll(':is(td, th):is([hidden], [style], [class], [height], [width])')) {
      if (!hidden(cell, 'height') && !hidden(cell, 'width')) continue;
      const blank = cell.ownerDocument.createElement(cell.localName);
      blank.colSpan = cell.colSpan;
      blank.rowSpan = cell.rowSpan;
      cell.replaceWith(blank);
      cleared = true;
    }
    if (!cleared && !rows.some(row => row.hidden) && !cols.some(col => col.hidden)) continue;
    // 문자열로 읽으면 빈 tr을 건너뛰어 숨김 위치가 달라집니다. 같은 DOM의 행 순서를 씁니다.
    const sheet = XLSX.utils.table_to_sheet(table, options);
    sheet['!rows'] = rows;
    sheet['!cols'] = cols;
    book.Sheets[book.SheetNames[i]] = sheet;
  }
  return book;
}

// 대소문자나 한글 자모 표현만 다른 파일도 압축 해제할 때 겹칠 수 있습니다.
const nameKey = name => name.normalize('NFC').toLowerCase();
export const archiveSuffix = /\.tar\.(?:gz|bz2|xz|zst)$/i;

/** 결과 화면에서 입력한 이름을 반영해 개별 저장, ZIP, 다음 도구에서 같이 씁니다. */
export function outputNames(outputs, edits = []) {
  const names = outputs.map((o, i) => {
    const original = safeName(o.name || uiText('결과'));
    const stem = edits[i]?.trim();
    if (!stem) return original;
    const initial = baseName(original);
    if (stem === initial) return original;
    const suffix = original.slice(initial.length);
    // 전체 파일 이름을 붙여 넣어도 확장자는 한 번만 붙입니다.
    const typed = suffix && extOf(stem) === extOf(original) ? baseName(stem) : stem;
    return safeName((typed.trim() || initial) + suffix);
  });
  // 이미 번호가 붙은 원래 이름도 먼저 확보합니다.
  const reserved = new Set(names.map(nameKey));
  const nextSuffix = new Map();
  return names.map(name => {
    const key = nameKey(name);
    if (!nextSuffix.has(key)) {
      nextSuffix.set(key, 2);
      return name;
    }
    const dot = name.match(archiveSuffix)?.index ?? name.lastIndexOf('.');
    const stem = dot > 0 ? name.slice(0, dot) : name;
    const extension = name.slice(stem.length);
    let suffix = nextSuffix.get(key);
    let candidate;
    do {
      candidate = `${stem} (${suffix++})${extension}`;
    } while (reserved.has(nameKey(candidate)));
    nextSuffix.set(key, suffix);
    reserved.add(nameKey(candidate));
    return candidate;
  });
}

/**
 * 도구가 돌려준 결과를 { name, blob } 배열로 맞춥니다.
 * 결과 하나는 { name, blob } 또는 { name, bytes } 형태입니다.
 */
export function normOutputs(out) {
  const list = (Array.isArray(out) ? out : [out]).filter(Boolean);
  const names = outputNames(list);
  return list.map((o, i) => {
    const name = names[i];
    const type = MIME[extOf(name)] || (o.blob && o.blob.type) || 'application/octet-stream';
    const blob = o.blob ? (o.blob.type ? o.blob : new Blob([o.blob], { type })) : new Blob([o.bytes ?? o.text ?? ''], { type });
    return { ...o, name, blob };
  });
}

/** 결과를 File 로 바꿉니다(다른 도구로 넘길 때). */
export const toFile = o => new File([o.blob], o.name, { type: o.blob.type });

/** 브라우저의 ‘다운로드’ 로 저장합니다. */
export function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = safeName(name);
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/** 여러 결과를 ZIP 하나로 묶습니다. */
export async function zipOutputs(outputs, onProgress) {
  const JSZip = await lib.jszip();
  const zip = new JSZip();
  const names = outputNames(outputs);
  for (const [i, o] of outputs.entries()) {
    // 이미 압축된 형식은 다시 압축하지 않습니다.
    const stored = /^(jpe?g|png|webp|pdf|zip|docx|xlsx|pptx|hwpx)$/.test(extOf(o.name));
    zip.file(names[i], o.blob, { compression: stored ? 'STORE' : 'DEFLATE' });
  }
  return zip.generateAsync({ type: 'blob' }, m => onProgress && onProgress(m.percent / 100));
}

/** 1 → "01" 처럼 전체 개수에 맞춰 자릿수를 채웁니다. */
export const padNum = (n, total) => String(n).padStart(String(total).length, '0');

/**
 * 화면이 멈추지 않도록 잠깐 쉬어 갑니다.
 * setTimeout 은 다른 탭을 보고 있을 때 1초씩 늦어지므로 MessageChannel 을 씁니다.
 */
const waiters = [];
let channel;
export const tick = () => new Promise(resolve => {
  if (!channel) {
    channel = new MessageChannel();
    channel.port1.onmessage = () => waiters.shift()?.();
  }
  waiters.push(resolve);
  channel.port2.postMessage(0);
});
