import { uiText } from '../lang.js';
// 문서를 PDF로 — Word·Excel·CSV·텍스트·마크다운·HTML 을 문서 모양으로 보여 주고 인쇄 기능으로 PDF를 만듭니다
import { baseName, decodeText, extOf, readBytes, readVisibleWorkbook, readWorkbook, UserError, describeError } from '../core/files.js';
import { lib } from '../core/libs.js';
import { h, fill, icon, toast, debounce } from '../core/dom.js';
import { dropzone, optionsForm, withProgress } from '../core/ui.js';
import { esc, frameHtml, makeFrame, printFrame } from './_cv-print.js';

import { documents as OK } from '../core/file-actions.js';
const HWP = ['hwp', 'hwpx'];
const ELSE = ['doc', 'ppt', 'pptx', 'ppsx'];
const ACCEPT = [...OK, ...HWP, ...ELSE].map(e => '.' + e).join(',');
const PAPER_MM = { A4: [210, 297], B5: [182, 257], A3: [297, 420] };

/** Word 에서 숨긴 글자를 뺀 문서를 만듭니다. 변환 라이브러리는 숨김 서식을 구분하지 않습니다. 숨긴 것이 없으면 원본 그대로입니다. */
export async function visibleWord(file) {
  const bytes = await readBytes(file), zip = await (await lib.jszip()).loadAsync(bytes);
  const parts = await Promise.all(zip.file(/^word\/(?:document|footnotes|endnotes|styles)\d*\.xml$/i)
    .map(async entry => ({ name: entry.name, xml: await entry.async('string') })));
  let changed = false;
  if (parts.some(({ xml }) => /vanish|hidden/i.test(xml))) {
    const all = (doc, name) => [...doc.getElementsByTagNameNS('*', name)];
    const child = (el, ...path) => path.reduce((at, name) => at && [...at.children].find(c => c.localName === name), el);
    const attr = (el, name) => el?.getAttributeNS(el.namespaceURI, name);
    const on = el => el && !/^(0|false|off)$/.test(attr(el, 'val'));
    const styles = new Map(), defaults = new Map();
    let docHidden = false;
    for (const part of parts) {
      part.doc = new DOMParser().parseFromString(part.xml, 'application/xml');
      if (part.doc.querySelector('parsererror')) throw new Error(part.name);
      docHidden ||= !!on(child(part.doc.documentElement, 'docDefaults', 'rPrDefault', 'rPr', 'vanish'));
      for (const style of all(part.doc, 'style')) {
        const type = attr(style, 'type'), id = attr(style, 'styleId'), key = type + id;
        if (!styles.has(key)) styles.set(key, style);
        if (/^(1|true|on)$/.test(attr(style, 'default'))) defaults.set(type, id);
      }
    }
    // 스타일에 숨김이 없으면 바탕 스타일을 따릅니다.
    const hides = (style, seen = []) => style && !seen.includes(style) ? on(child(style, 'rPr', 'vanish'))
      ?? hides(styles.get(attr(style, 'type') + attr(child(style, 'basedOn'), 'val')), [...seen, style]) : false;
    const hiding = new Set([...styles.keys()].filter(key => hides(styles.get(key))));
    // 글자에 직접 지정한 값이 먼저입니다. 표·문단·글자 스타일에 숨김이 겹치면 Word 처럼 서로 상쇄합니다.
    const styled = run => [['table', 'tbl'], ['paragraph', 'p'], ['character', 'r']].reduce((state, [type, name]) => {
      const owner = run.closest(name);
      if (!owner) return state;
      // Word는 기본 스타일을 쓰는 문단 등에서 스타일 이름을 생략합니다.
      const id = attr(child(owner, name + 'Pr', name + 'Style'), 'val') ?? defaults.get(type);
      return state !== hiding.has(type + id);
    }, docHidden);
    const hidden = run => on(child(run, 'rPr', 'vanish')) ?? (hiding.size ? styled(run) : docHidden);
    // 필드의 시작과 끝이 없으면 뒤에 오는 글자까지 링크가 됩니다.
    const kept = 'rPr, fldChar, instrText';
    for (const { name, doc } of parts) {
      const gone = all(doc, 'r').filter(hidden).flatMap(run => [...run.children]).filter(el => !el.matches(kept));
      // 선택 창에서 숨긴 글상자와 그림
      for (const el of doc.querySelectorAll('docPr[hidden], [style]')) {
        if ((el.localName === 'docPr' && /^(1|true)$/.test(el.getAttribute('hidden'))) ||
          /(?:^|;)\s*visibility\s*:\s*hidden\s*(?:;|$)/i.test(el.getAttribute('style'))) gone.push(el.closest('drawing') || el);
      }
      for (const el of gone) el.remove();
      // 행 전체를 숨겼으면 빈 행도 남기지 않습니다.
      const rows = all(doc, 'tr').filter(row => on(child(row, 'trPr', 'hidden')) && !row.querySelector(`r > :not(${kept})`));
      for (const row of rows) {
        const table = row.closest('tbl');
        row.remove();
        if (!table.querySelector('tr')) table.remove();
      }
      if (!gone.length && !rows.length) continue;
      zip.file(name, new XMLSerializer().serializeToString(doc));
      changed = true;
    }
  }
  return changed ? zip.generateAsync({ type: 'arraybuffer' }) : bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

/** 행이나 열마다 그 앞에 보이는 것이 몇 개인지 셉니다. 크기가 0이어도 Excel 화면에는 보이지 않습니다. */
function visibleBefore(first, last, sizes) {
  const count = [0];
  for (let i = first; i <= last; i++) {
    const { hidden, hpt, width } = sizes?.[i] || {};
    count.push(count.at(-1) + (hidden || hpt === 0 || width === 0 ? 0 : 1));
  }
  return i => count[Math.max(0, Math.min(i - first, count.length - 1))];
}

/** 숨긴 행과 열을 뺀 시트를 만듭니다. 모두 숨겼으면 null 입니다. */
function visibleSheet(ws, { '!rows': rows, '!cols': cols }, utils) {
  const { s: first, e: last } = utils.decode_range(ws['!ref']);
  const row = visibleBefore(first.r, last.r, rows), col = visibleBefore(first.c, last.c, cols);
  const end = { r: row(last.r + 1) - 1, c: col(last.c + 1) - 1 };
  if (end.r < 0 || end.c < 0) return null;
  const out = { '!ref': utils.encode_range({ r: 0, c: 0 }, end), '!merges': [] };
  // 화면에 표시되는 글자만 옮깁니다. 표시 형식(;;;)으로 가린 값은 빈칸이 됩니다.
  const put = ({ r, c }, cell) => {
    const text = utils.format_cell(cell);
    out[utils.encode_cell({ r: row(r), c: col(c) })] = text
      ? { t: 's', v: text, h: text === cell.v ? cell.h : undefined, l: cell.l } : undefined;
  };
  for (const [name, cell] of Object.entries(ws)) {
    if (name.startsWith('!')) continue;
    const at = utils.decode_cell(name);
    if (row(at.r) < row(at.r + 1) && col(at.c) < col(at.c + 1)) put(at, cell);
  }
  for (const { s, e } of ws['!merges'] || []) {
    const merge = { s: { r: row(s.r), c: col(s.c) }, e: { r: row(e.r + 1) - 1, c: col(e.c + 1) - 1 } };
    if (merge.s.r > merge.e.r || merge.s.c > merge.e.c) continue;
    // 병합한 칸은 첫 행이나 열을 숨겨도 남은 자리에 내용이 보입니다.
    put(s, ws[utils.encode_cell(s)]);
    out['!merges'].push(merge);
  }
  return out;
}

const sanitize = async html => (await lib.purify()).sanitize(html, { FORBID_TAGS: ['style', 'link', 'form', 'input', 'button', 'iframe', 'object', 'embed', 'video', 'audio'], FORBID_ATTR: ['id', 'srcset'] });

/** 파일을 문서용 HTML 조각으로 바꿉니다. → { html, note } */
export async function toHtml(file) {
  const ext = extOf(file.name);
  const bytes = await readBytes(file);
  if (ext === 'docx') {
    const [mammoth] = await Promise.all([lib.mammoth(), lib.jszip()]);
    let r;
    try { r = await mammoth.convertToHtml({ arrayBuffer: await visibleWord(bytes) }); }
    catch { throw new UserError(uiText('Word 문서를 읽지 못했습니다. 암호가 걸려 있거나 손상된 파일일 수 있습니다.')); }
    if (!r.value.trim()) throw new UserError(uiText('문서에서 내용을 찾지 못했습니다.'));
    return { html: await sanitize(r.value), note: uiText('Word 문서는 글·표·그림 위주로 옮깁니다. 머리말·쪽 번호·글상자·단 나눔 같은 꾸밈은 빠지므로, 모양이 중요하면 Word의 ‘PDF로 내보내기’를 쓰세요.') };
  }
  if (ext === 'xlsx' || ext === 'xls' || ext === 'csv') {
    const XLSX = await lib.xlsx();
    let wb, sizes;
    try {
      wb = sizes = ext === 'csv' ? XLSX.read(decodeText(bytes), { type: 'string', raw: true }) : readVisibleWorkbook(XLSX, bytes);
      // 숨긴 행과 열은 cellStyles 로 읽어야 나옵니다. 그러면 서식만 있는 빈칸까지 표 범위에 들어가므로 내용은 따로 읽은 것을 씁니다.
      if (ext !== 'csv' && wb.bookType !== 'html') sizes = readWorkbook(XLSX, bytes, { cellStyles: true, cellText: false, cellFormula: false, cellHTML: false });
    } catch { throw new UserError(uiText('표 파일을 읽지 못했습니다. 암호가 걸려 있거나 손상된 파일일 수 있습니다.')); }
    const parts = [];
    for (const [i, name] of wb.SheetNames.entries()) {
      const ws = wb.Sheets[name];
      // 차트 시트에는 차트를 그린 값이 남아 있고, 숨긴 시트의 값일 수 있습니다.
      if (!ws || !ws['!ref'] || ws['!type'] === 'chart' || wb.Workbook?.Sheets?.[i]?.Hidden) continue;
      const range = XLSX.utils.decode_range(ws['!ref']);
      if (range.e.r - range.s.r > 3000) throw new UserError(uiText`“${name}” 시트가 너무 깁니다(3,000행 초과). Excel의 ‘PDF로 내보내기’를 써 주세요.`);
      const visible = visibleSheet(ws, sizes.Sheets[name], XLSX.utils);
      if (!visible) continue;
      const table = XLSX.utils.sheet_to_html(visible, { header: '', footer: '' });
      parts.push((wb.SheetNames.length > 1 ? `<h2>${esc(name)}</h2>` : '') + table);
    }
    if (!parts.length) throw new UserError(uiText('내용이 있는 시트가 없습니다.'));
    return { html: await sanitize(parts.join('\n')), note: uiText('칸의 색·테두리·열 너비·차트는 옮겨지지 않고, 값만 표로 옮깁니다.') };
  }
  const text = decodeText(bytes);
  if (ext === 'md' || ext === 'markdown') {
    const marked = await lib.marked();
    return { html: await sanitize(marked.parse(text, { gfm: true, breaks: true })) };
  }
  if (ext === 'html' || ext === 'htm') {
    return { html: await sanitize(text), note: uiText('안전을 위해 스크립트·스타일시트·바깥 주소의 그림은 빼고 보여 줍니다.') };
  }
  return { html: `<div class="txt">${esc(text)}</div>` };
}

const BASE_CSS = `
*{box-sizing:border-box}
html{background:#e9edf3}
body{margin:0 auto;background:#fff;color:#111;line-height:1.65;word-break:keep-all;overflow-wrap:anywhere}
h1,h2,h3,h4{line-height:1.35;margin:1.1em 0 .5em;break-after:avoid}
h1{font-size:1.9em}h2{font-size:1.45em}h3{font-size:1.2em}h4{font-size:1.05em}
h1:first-child,h2:first-child,h3:first-child,p:first-child{margin-top:0}
p{margin:0 0 .7em}
img{max-width:100%;height:auto}
ul,ol{margin:0 0 .7em;padding-left:1.6em}
table{border-collapse:collapse;margin:.4em 0 1em;max-width:100%;font-size:.95em}
td,th{padding:.25em .5em;vertical-align:top;text-align:left}
th{font-weight:700}
td p:last-child,th p:last-child,li p:last-child{margin-bottom:0}
tr{break-inside:avoid}
blockquote{margin:0 0 .7em;padding:.1em 1em;border-left:3px solid #c9d3e0;color:#444}
pre{white-space:pre-wrap;background:#f4f6f9;padding:.7em .9em;border-radius:4px;font-size:.9em}
code{font-family:Consolas,Menlo,monospace;font-size:.92em}
hr{border:0;border-top:1px solid #bbb;margin:1.2em 0}
a{color:inherit}
.txt{white-space:pre-wrap}
@media screen{html{padding:16px 12px}body{box-shadow:0 2px 14px rgba(35,65,107,.18)}}
@media print{html{background:#fff}body{width:auto!important;padding:0!important;min-height:0!important}}
`;

function optCss(o, paneWidth = 0) {
  let [w, hgt] = PAPER_MM[o.paper] || PAPER_MM.A4;
  if (o.orient === 'landscape') [w, hgt] = [hgt, w];
  const font = o.font === 'serif'
    ? `'바탕','Batang','함초롬바탕','AppleMyungjo','Noto Serif KR',serif`
    : `'맑은 고딕','Malgun Gothic','Apple SD Gothic Neo','Noto Sans KR',sans-serif`;
  return `@page{size:${w}mm ${hgt}mm;margin:${o.margin}mm}`
    + `body{width:${w}mm;min-height:${hgt}mm;padding:${o.margin}mm;font-family:${font};font-size:${o.size}pt}`
    + (o.border ? 'td,th{border:1px solid #555}' : 'td,th{border:0}')
    // 화면에서는 종이가 미리 보기 칸 너비에 들어오도록 줄여 보여 줍니다(인쇄에는 영향 없음).
    + (paneWidth ? `@media screen{html{zoom:${Math.min(1, (paneWidth - 28) / (w * 96 / 25.4)).toFixed(3)}}}` : '');
}

const OPTIONS = [
  { id: 'paper', type: 'seg', label: uiText('용지'), default: 'A4', choices: [['A4', 'A4'], ['B5', 'B5'], ['A3', 'A3']] },
  { id: 'orient', type: 'seg', label: uiText('방향'), default: 'portrait', choices: [['portrait', uiText('세로')], ['landscape', uiText('가로')]] },
  { id: 'margin', type: 'range', label: uiText('여백'), min: 5, max: 35, step: 1, default: 20, unit: 'mm' },
  { id: 'size', type: 'range', label: uiText('글자 크기'), min: 7, max: 18, step: 0.5, default: 11, unit: 'pt' },
  { id: 'font', type: 'seg', label: uiText('글꼴'), default: 'sans', choices: [['sans', uiText('고딕')], ['serif', uiText('명조')]] },
  { id: 'border', type: 'check', label: uiText('표 테두리'), default: true },
];

export default {
  help: [
    uiText('Word(docx)·Excel(xlsx)·CSV·텍스트·마크다운·HTML 파일을 넣습니다.'),
    uiText('미리 보기를 보면서 용지·여백·글자 크기를 맞춥니다.'),
    uiText('‘PDF로 저장’을 누르고, 인쇄 창의 ‘대상(프린터)’을 “PDF로 저장”으로 고릅니다.'),
  ],
  /** 화면 없이 HTML 만 만들어 봅니다(점검용). */
  toHtml,

  async mount(root, ctx) {
    const drop = dropzone({
      accept: ACCEPT, title: uiText('문서 파일을 골라 주세요'),
      hint: uiText('Word(docx) · Excel(xlsx, xls) · CSV · 텍스트(txt) · 마크다운(md) · HTML'),
      onFiles: fs => load(fs[0]),
    });
    let activeFile = null;
    ctx.shareInputs?.(() => activeFile ? [activeFile] : []);
    const showDrop = () => { activeFile = null; fill(root, drop); };

    async function load(file) {
      const ext = extOf(file.name);
      if (HWP.includes(ext)) { toast(uiText('한글 파일은 ‘한글(HWP)을 PDF로’ 도구에서 엽니다.'), 'info'); return ctx.go('hwp-to-pdf', [file]); }
      if (ext === 'ppt' || ext === 'pptx' || ext === 'ppsx') return ctx.go('slides-export', [file]);
      if (ext === 'doc') {
        return toast(uiText('옛 Word(.doc) 파일은 열 수 없습니다. Word에서 .docx 로 다시 저장하거나 ‘PDF로 내보내기’를 써 주세요.'), 'warn', 8000);
      }
      if (!OK.includes(ext)) return toast(uiText('이 도구에서 쓸 수 없는 파일 형식입니다.'), 'warn');
      showDrop();
      let conv;
      try { conv = await withProgress(root, () => toHtml(file), uiText('문서를 읽는 중')); }
      catch (e) { console.error(e); return toast(describeError(e), 'error', 7000); }
      if (!ctx.active) return;
      activeFile = file;
      await showDoc(file, conv);
    }

    async function showDoc(file, conv) {
      const base = baseName(file.name);
      let frame = null;
      const apply = debounce(() => {
        const st = frame?.contentDocument?.getElementById('opt');
        if (st) st.textContent = optCss(form.values, holder.clientWidth);
      }, 60);
      const form = optionsForm(OPTIONS, ctx.modeDrafts?.get(ctx.id) || {}, apply);
      ctx.shareInputs?.(() => activeFile ? [activeFile] : [], form.values);
      const holder = h('div', { class: 'cv-doc-holder' });
      const side = h('aside', { class: 'work-side' }, h('div', { class: 'panel' },
        h('div', { class: 'panel-h' }, uiText('문서 모양')),
        form.el,
        h('button', { class: 'btn btn-primary btn-lg btn-block', onclick: () => { if (frame) printFrame(frame, base); } }, icon('print'), uiText('PDF로 저장')),
        h('p', { class: 'note' }, uiText('인쇄 창이 열리면 ‘대상(프린터)’을 “PDF로 저장”으로 고른 뒤 저장하세요. 글자를 선택·검색할 수 있는 PDF가 만들어집니다.')),
        conv.note ? h('p', { class: 'note warn' }, conv.note) : null,
        h('p', { class: 'hint' }, uiText('쪽이 나뉘는 자리는 인쇄 창의 미리 보기에서 확인할 수 있습니다. 머리글·바닥글(날짜, 주소)이 찍히면 인쇄 창의 ‘설정 더보기’에서 끄세요.'))));
      const main = h('div', { class: 'work-main' }, h('div', { class: 'panel' },
        h('div', { class: 'cv-filebar' }, icon('doc'), h('span', { class: 'cv-filebar-name', title: file.name }, file.name),
          h('span', { class: 'grow' }), h('button', { class: 'btn btn-sm', onclick: showDrop }, uiText('다른 파일'))),
        holder));
      fill(root, h('div', { class: 'work' }, main, side));
      frame = await makeFrame(frameHtml({ title: base, css: BASE_CSS, optCss: optCss(form.values, holder.clientWidth), body: conv.html }), { parent: holder, cls: 'cv-doc-frame' });
      frame.title = uiText('문서 미리 보기');
      window.addEventListener('resize', apply);
      ctx.onCleanup(() => window.removeEventListener('resize', apply));
    }

    root.addEventListener('dragover', e => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
    root.addEventListener('drop', e => {
      if (!e.dataTransfer?.files.length) return;
      e.preventDefault();
      load(e.dataTransfer.files[0]);
    });

    showDrop();
    if (ctx.initialFiles?.length) load(ctx.initialFiles[0]);
  },
};
