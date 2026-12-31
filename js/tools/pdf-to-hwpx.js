import { uiText } from '../lang.js';
// PDF를 한글(HWPX)로 — rhwp 의 PDF 가져오기 기능을 씁니다 (시험판)
import { baseName, UserError, tick } from '../core/files.js';
import { pdfBytes, openDoc, exportPages, qpdf } from '../core/pdf.js';
import { lib } from '../core/libs.js';
import { plainText } from './_symbols.js';

/** 색인이 깨진 파일은 qpdf 가 열지 못하므로 내용을 훑어 다시 저장합니다. */
async function resaved(bytes) {
  const { PDFDocument } = await lib.pdflib();
  return (await PDFDocument.load(bytes, { ignoreEncryption: true, throwOnInvalidObject: false, updateMetadata: false })).save();
}

/** rhwp 가 알려 주는 오류 코드를 쉬운 말로 바꿉니다. */
function friendly(e) {
  const m = String(e?.message || e);
  if (/PDF_PASSWORD/.test(m)) return uiText('암호가 걸린 PDF입니다. ‘PDF 암호 풀기’ 도구로 먼저 풀어 주세요.');
  if (/PDF_RESOURCE_LIMIT|out of memory|unreachable|allocation/i.test(m)) return uiText('PDF가 너무 크거나 복잡해서 바꾸지 못했습니다. 쪽 범위를 나눠서 다시 해 보세요.');
  if (/PDF_INVALID_INPUT/.test(m)) return uiText('PDF 파일이 손상되었거나 PDF 형식이 아닙니다. ‘PDF 복구’ 도구를 먼저 써 보세요.');
  if (/PDF_\w*UNSUPPORTED/.test(m)) return uiText('이 PDF에는 아직 지원하지 않는 요소가 들어 있어 바꾸지 못했습니다. (') + (/PDF_\w+/.exec(m) || [''])[0] + ')';
  if (/PDF_IMPORT/.test(m)) return uiText('이 브라우저에서는 PDF 가져오기 기능을 쓸 수 없습니다. (') + m.slice(0, 100) + ')';
  return uiText('PDF를 한글 문서로 바꾸지 못했습니다. (') + m.slice(0, 140) + ')';
}

/** The character table of a symbol font with ordinary characters. */
function plainTable(table, font) {
  const plain = (code, by = 0) => '<' + plainText(String.fromCharCode(parseInt(code, 16) + by), font).charCodeAt(0).toString(16).padStart(4, '0') + '>';
  return table.replace(/beginbfchar[^]*?endbfchar/g, (list) => list.replace(/(<\w+>\s*)<(F0\w\w)>/gi, (_, code, mark) => code + plain(mark)))
    // The characters of a range follow one another. The ordinary ones do not, and have to be listed.
    .replace(/beginbfrange[^]*?endbfrange/g, (list) => list.replace(/(<(\w+)>\s*<(\w+)>\s*)<(F0\w\w)>/gi, (_, codes, first, last, mark) =>
      codes + '[' + Array.from({ length: Math.min(256, parseInt(last, 16) - parseInt(first, 16) + 1) }, (_, by) => plain(mark, by)).join('') + ']')
      .replace(/\[[^\]]*\]/g, (marks) => marks.replace(/<(F0\w\w)>/gi, (_, mark) => plain(mark))));
}

/**
 * A copy that the engine reads better, or the same bytes. Bullets of symbol fonts become ordinary characters, by which
 * the engine also tells the lines of a list apart. Browsers describe the spaces of some fonts once more (ActualText),
 * and the engine would then put every letter into a box of its own.
 */
async function plainCopy(bytes) {
  const { PDFDocument, PDFDict, PDFName, PDFRawStream, decodePDFRawStream } = await lib.pdflib();
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false }), { context } = pdf, key = (name) => PDFName.of(name);
  const textOf = (data) => new TextDecoder('latin1').decode(data);
  let changed = false;
  const plainFont = (font) => {
    const stream = font.lookup(key('ToUnicode'));
    if (!(stream instanceof PDFRawStream)) return;
    const table = textOf(decodePDFRawStream(stream).decode()), plain = plainTable(table, font.lookup(key('BaseFont'))?.decodeText?.());
    if (plain === table) return;
    changed = true;
    font.set(key('ToUnicode'), context.register(context.stream(plain)));
    if (/<F0\w\w>/i.test(plain)) return;
    // Symbol fonts have none of these characters. The usual font of Hangul does, and the engine asks an embedded one first.
    const own = font.lookup(key('DescendantFonts'))?.lookup?.(0) ?? font, about = own.lookup(key('FontDescriptor'));
    for (const entry of [font, own]) entry.set(key('BaseFont'), key('HCRBatang'));
    for (const name of ['FontFile', 'FontFile2', 'FontFile3']) about?.delete(key(name));
    about?.set(key('FontName'), key('HCRBatang'));
  };
  // A font is mostly an object of its own, but a page may hold it as well.
  const plainFonts = (dict) => {
    if (dict.get(key('Type')) === key('Font')) plainFont(dict);
    for (const value of dict.values()) if (value instanceof PDFDict) plainFonts(value);
  };
  for (const [ref, object] of context.enumerateIndirectObjects()) {
    if (object instanceof PDFDict) plainFonts(object);
    if (!(object instanceof PDFRawStream)) continue;
    const { dict } = object;
    plainFonts(dict);
    if (dict.get(key('Subtype')) !== key('Form') && ['Type', 'Subtype', 'Length1', 'N', 'FunctionType'].some((name) => dict.has(key(name)))) continue;
    const data = decodePDFRawStream(object).decode();
    const marks = [...textOf(data).matchAll(/\/ActualText\s*(?:\((?:[^()\\]|\\[^])*\)|<[^<>]*>)/g)];
    if (!marks.length) continue;
    changed = true;
    for (const { index, 0: mark } of marks) data.fill(32, index, index + mark.length);
    for (const name of ['Filter', 'DecodeParms']) dict.delete(key(name));
    context.assign(ref, PDFRawStream.of(dict, data));
  }
  return changed ? pdf.save() : bytes;
}

export default {
  action: uiText('한글(HWPX)로 바꾸기'),
  help: [
    uiText('PDF를 넣고 변환 방식을 고릅니다.'),
    uiText('모양이 중요하면 ‘모양 우선’, 내용을 많이 고칠 거라면 ‘고치기 쉽게’를 고릅니다.'),
    uiText('내려받은 HWPX 파일을 한글에서 열어 어긋난 곳을 손봅니다.'),
  ],
  options: [
    { id: 'layout', type: 'seg', label: uiText('변환 방식'), default: 'fidelity', choices: [['fidelity', uiText('모양 우선')], ['editable', uiText('고치기 쉽게')]], hint: uiText('모양 우선: 글자를 원래 자리에 그대로 놓습니다. 고치기 쉽게: 글을 문단으로 이어 붙여 쪽 나눔이 달라질 수 있습니다.') },
    { id: 'pages', type: 'pages', label: uiText('바꿀 쪽') },
  ],
  note: uiText('시험판 기능입니다. 스캔본(이미지 PDF)은 글자가 변환되지 않으며, 표·글꼴·줄 간격은 원본과 다를 수 있습니다. 중요한 문서는 한글에서 열어 꼭 확인해 주세요.'),
  resultNote: uiText('HWPX는 한글 2014 이상(한컴오피스)에서 열 수 있습니다. 열었을 때 모양이 많이 어긋나면 다른 변환 방식으로 다시 해 보세요.'),
  async run({ files, opts, progress }) {
    const file = files[0];
    let bytes = await pdfBytes(file);
    // 쪽 수 확인(쪽 범위를 풀기 위해)
    const pj = await openDoc(file);
    const total = pj.numPages, textless = [];
    let idx, hasEntries = false;
    try {
      idx = [...new Set(exportPages(opts.pages, total))].sort((a, b) => a - b);
      if (idx.length > 1024) throw new UserError(uiText('한 번에 1,024쪽까지만 바꿀 수 있습니다. 쪽 범위를 나눠 주세요.'));
      for (const i of idx) {
        const page = await pj.getPage(i + 1);
        if (!(await page.getTextContent()).items.some(it => it.str?.trim())) textless.push(i);
        hasEntries ||= (await page.getAnnotations()).some(({ subtype }) => ['Widget', 'FreeText', 'Stamp'].includes(subtype));
        page.cleanup();
      }
    } finally { pj.destroy(); }
    // 엔진은 본문만 읽으므로 입력칸에 적은 값과 글상자를 본문에 합칩니다.
    if (hasEntries) bytes = await qpdf(bytes, ['--generate-appearances', '--flatten-annotations=all']).catch(() => bytes);
    if (textless.length < idx.length) bytes = await plainCopy(bytes).catch(() => bytes);
    progress(null, uiText('한글 문서 엔진을 불러오는 중… (처음 한 번, 약 8MB)'));
    const mod = await lib.rhwp();
    if (typeof mod.HwpDocument?.importPdf !== 'function') throw new UserError(uiText('이 브라우저에서는 PDF 가져오기 기능을 쓸 수 없습니다.'));
    progress(null, uiText`${idx.length}쪽을 한글 문서로 바꾸는 중… (화면이 잠시 멈출 수 있어요)`);
    await tick();
    await new Promise(r => setTimeout(r, 30));          // 진행 문구가 화면에 그려질 틈
    let doc;
    try {
      const o = { layout: opts.layout === 'editable' ? 'editable' : 'fidelity' };
      if (idx.length < total) o.sourcePages = idx;
      try { doc = mod.HwpDocument.importPdf(bytes.slice(), o); }
      catch (e) {
        // 색인이 깨졌거나 돌려 놓은 쪽이 있으면, 내용은 그대로 두고 정리한 사본으로 한 번 더 해 봅니다.
        if (!/PDF_(PARSE|INVALID|GEOMETRY)/.test(String(e?.message || e))) throw e;
        const tidy = await qpdf(bytes, ['--flatten-rotation']).catch(() => resaved(bytes)).catch(() => { throw e; });
        doc = mod.HwpDocument.importPdf(tidy, o);
      }
    } catch (e) { console.error(e); throw new UserError(friendly(e)); }
    try {
      const pages = doc.pageCount();
      const out = doc.exportHwpx();
      if (!out || !out.length) throw new UserError(uiText('한글 문서를 만들지 못했습니다.'));
      return { name: baseName(file.name) + '.hwpx', bytes: out, textless, note: uiText`한글 문서 ${pages}쪽` };
    } catch (e) {
      if (e instanceof UserError) throw e;
      console.error(e);
      throw new UserError(friendly(e));
    } finally { doc.free(); }
  },
};
