import { uiText } from '../lang.js';
// PDF를 한글(HWPX)로 — rhwp 의 PDF 가져오기 기능을 씁니다 (시험판)
import { baseName, UserError, tick } from '../core/files.js';
import { pdfBytes, openDoc, exportPages, formatPages, qpdf, renderPage, embedCanvas } from '../core/pdf.js';
import { paintedGlyphs } from '../core/pdf-glyphs.js';
import { lib } from '../core/libs.js';
import { plainText } from './_symbols.js';
import { pageItems } from './_cv-text.js';
import { placesOf, scanOf } from './_pdf-pictures.js';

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

const textOf = (data) => new TextDecoder('latin1').decode(data);

/** Goes through the drawing instructions of all pages. `write` changes the bytes of a match where they are. */
function rewrite({ PDFName, PDFRawStream, decodePDFRawStream }, { context }, pattern, write) {
  const key = (name) => PDFName.of(name);
  let changed = false;
  for (const [ref, object] of context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFRawStream)) continue;
    const { dict } = object;
    // Pictures, fonts and tables are streams too.
    if (dict.get(key('Subtype')) !== key('Form') && ['Type', 'Subtype', 'Length1', 'N', 'FunctionType'].some((name) => dict.has(key(name)))) continue;
    const data = decodePDFRawStream(object).decode();
    const matches = [...textOf(data).matchAll(pattern)];
    if (!matches.length) continue;
    changed = true;
    for (const match of matches) write(data, match);
    for (const name of ['Filter', 'DecodeParms']) dict.delete(key(name));
    context.assign(ref, PDFRawStream.of(dict, data));
  }
  return changed;
}

/** Gives the character table of every font to `write`, which may put another one in its place. */
function eachTable({ PDFDict, PDFName, PDFRawStream, decodePDFRawStream }, { context }, write) {
  const key = (name) => PDFName.of(name);
  // A font is mostly an object of its own, but a page may hold it as well.
  const look = (dict) => {
    const table = dict.get(key('Type')) === key('Font') && dict.lookup(key('ToUnicode'));
    if (table instanceof PDFRawStream) write(textOf(decodePDFRawStream(table).decode()), dict, (text) => dict.set(key('ToUnicode'), context.register(context.stream(text))));
    for (const value of dict.values()) if (value instanceof PDFDict) look(value);
  };
  for (const [, object] of context.enumerateIndirectObjects()) {
    if (object instanceof PDFDict) look(object);
    else if (object instanceof PDFRawStream) look(object.dict);
  }
}

/**
 * A copy that the engine reads better, or the same bytes. Bullets of symbol fonts become ordinary characters, by which
 * the engine also tells the lines of a list apart. Browsers describe the spaces of some fonts once more (ActualText),
 * and the engine would then put every letter into a box of its own.
 */
async function plainCopy(bytes) {
  const pdflib = await lib.pdflib(), key = (name) => pdflib.PDFName.of(name);
  const pdf = await pdflib.PDFDocument.load(bytes, { updateMetadata: false });
  let changed = false;
  eachTable(pdflib, pdf, (table, font, put) => {
    const plain = plainTable(table, font.lookup(key('BaseFont'))?.decodeText?.());
    if (plain === table) return;
    changed = true;
    put(plain);
    if (/<F0\w\w>/i.test(plain)) return;
    // Symbol fonts have none of these characters. The usual font of Hangul does, and the engine asks an embedded one first.
    const own = font.lookup(key('DescendantFonts'))?.lookup?.(0) ?? font, about = own.lookup(key('FontDescriptor'));
    for (const entry of [font, own]) entry.set(key('BaseFont'), key('HCRBatang'));
    for (const name of ['FontFile', 'FontFile2', 'FontFile3']) about?.delete(key(name));
    about?.set(key('FontName'), key('HCRBatang'));
  });
  const marks = rewrite(pdflib, pdf, /\/ActualText\s*(?:\((?:[^()\\]|\\[^])*\)|<[^<>]*>)/g, (data, { index, 0: mark }) => data.fill(32, index, index + mark.length));
  return changed || marks ? pdf.save() : bytes;
}

/** A copy whose fonts list only the characters in use. Some files list all there are for every font, too many for the engine. */
async function shortTables(bytes, pages) {
  const used = new Set(), { OPS } = await lib.pdfjs(), doc = await openDoc(bytes);
  try {
    for (const i of pages) {
      const page = await doc.getPage(i + 1), { fnArray, argsArray } = await page.getOperatorList();
      fnArray.forEach((fn, at) => { if (fn === OPS.showText) for (const letter of argsArray[at][0]) used.add(letter.originalCharCode); });
      page.cleanup();
    }
  } finally { doc.destroy(); }
  const short = (table) => {
    const lines = [], hex = (code, digits) => '<' + code.toString(16).padStart(digits, '0') + '>';
    for (const [, kind, list] of table.matchAll(/beginbf(char|range)([^]*?)endbf/g)) {
      if (kind === 'char') for (const [line, code] of list.matchAll(/<(\w+)>\s*<\w*>/g)) used.has(parseInt(code, 16)) && lines.push(line);
      else for (const [, first, last, mark, marks] of list.matchAll(/<(\w+)>\s*<(\w+)>\s*(?:<(\w+)>|\[([^\]]*)\])/g)) {
        const from = parseInt(first, 16), to = parseInt(last, 16), listed = marks?.match(/<\w*>/g);
        for (const code of used) if (code >= from && code <= to) lines.push(hex(code, first.length) +
          (listed ? listed[code - from] ?? '<>' : '<' + mark.slice(0, -4) + hex(parseInt(mark.slice(-4), 16) + code - from, 4).slice(1)));
      }
    }
    return table.replace(/\d+\s+beginbf[^]*endbf(char|range)/, `${lines.length} beginbfchar\n${lines.join('\n')}\nendbfchar`);
  };
  const pdflib = await lib.pdflib(), pdf = await pdflib.PDFDocument.load(bytes, { updateMetadata: false });
  eachTable(pdflib, pdf, (table, font, put) => put(short(table)));
  return pdf.save();
}

/** Puts a picture of a page in its place. It holds what can be seen there and nothing else. */
async function drawPage(pdf, source, i) {
  const canvas = await renderPage(source, i + 1, { dpi: 200 }), { width, height } = canvas._pt;
  const picture = await embedCanvas(pdf, canvas, { quality: .9 });
  canvas.width = canvas.height = 0;
  pdf.removePage(i);
  pdf.insertPage(i, [width, height]).drawImage(picture, { x: 0, y: 0, width, height });
}

/** The letters and digits of a text. Spaces and signs can change on the way. */
const core = (text) => text.replace(/[^\p{L}\p{N}]/gu, ''), startOf = (text) => core(text).slice(0, 6);
/** How the lines begin that the form fields and text boxes of a page show. */
async function shownStarts(page) {
  const notes = new Map(), lines = [];
  await paintedGlyphs(page, await lib.pdfjs(), notes);
  for (const glyphs of notes.values()) {
    let end;
    for (const { text, from, to, scan } of glyphs) if (!scan) {
      if (!end || Math.hypot(from[0] - end[0], from[1] - end[1]) > 6) lines.push('');
      lines[lines.length - 1] += text;
      end = to;
    }
  }
  return lines.map(startOf);
}
const lettersIn = (items) => items.reduce((sum, { str }) => sum + str.replace(/\s/g, '').length, 0);

/**
 * A copy without what makes the engine turn a whole document down: pages that show only a part of their paper, text
 * that lies across the edge of it, and the outline by which Hangul draws bold letters of 14 pt and more. The engine
 * ignores that outline where it accepts it. Where the edge cuts a text, the engine would bring out the letters that cannot
 * be seen. `hide` gets such a page and tells by a place on the page made of it, in points from the top left, whether that
 * was visible. A page with a picture that is cut, or whose text would come out smaller or pushed aside, is given to `draw`.
 */
async function acceptedCopy(bytes, pages, { isScan, draw, hide }) {
  const pdflib = await lib.pdflib(), pdf = await pdflib.PDFDocument.load(bytes, { updateMetadata: false });
  rewrite(pdflib, pdf, /\b2(?=\s+Tr\b)/g, (data, { index }) => { data[index] = 48; });
  const papers = pages.map((i) => ({ i, page: pdf.getPage(i), all: pdf.getPage(i).getMediaBox(), ...pdf.getPage(i).getCropBox() }));
  const cut = ({ page, x, y, width, height }, more) => {
    for (const box of ['setMediaBox', 'setCropBox']) page[box](x - more, y - more, width + 2 * more, height + 2 * more);
  };
  // pdf.js passes over letters outside the paper. On larger paper it tells how far a text goes.
  for (const paper of papers) cut(paper, 1000);
  const seen = await openDoc(bytes), doc = await openDoc(await pdf.save());
  try {
    for (const paper of papers) {
      cut(paper, 0);
      const page = await doc.getPage(paper.i + 1), { items } = await page.getTextContent(), { places } = await placesOf(page, 0);
      page.cleanup();
      const [left, bottom, right, top] = [paper.x + 1, paper.y + 1, paper.x + paper.width - 1, paper.y + paper.height - 1];
      const texts = new Map(), boxes = items.filter(({ str }) => str.trim()).map((item) => {
        const { width, transform: [a, b, c, d, x, y] } = item;
        const along = width / (Math.hypot(a, b) || 1), xs = [x, x + a * along, x + c, x + a * along + c], ys = [y, y + b * along, y + d, y + b * along + d];
        const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
        texts.set(box, item);
        return box;
      });
      const meets = ([x0, y0, x1, y1]) => x1 > left && y1 > bottom && x0 < right && y0 < top;
      const fits = ([x0, y0, x1, y1]) => x0 >= left && y0 >= bottom && x1 <= right && y1 <= top;
      let size = 1, dx = 0, dy = 0;
      const moved = ([x0, y0, x1, y1]) => [x0 * size + dx, y0 * size + dy, x1 * size + dx, y1 * size + dy];
      // All that is on the paper moves together, as little as possible, and gets smaller only where it takes more room
      // than there is. What was beside the paper stays there, unless the move brings a part of it in.
      const kept = new Set(), crosses = (box) => meets(moved(box)) && !fits(moved(box));
      for (let round = 0; round < 4 && boxes.some(crosses); round++) {
        for (const box of boxes) if (meets(moved(box))) kept.add(box);
        const [x0, y0, x1, y1] = [...kept].reduce((all, box) => all.map((edge, side) => (side < 2 ? Math.min : Math.max)(edge, box[side])));
        const place = (low, high, from, to) => Math.max(from - low * size, Math.min(to - high * size, 0));
        size = Math.min(1, (right - left - .1) / (x1 - x0), (top - bottom - .1) / (y1 - y0));
        [dx, dy] = [place(x0, x1, left + .05, right - .05), place(y0, y1, bottom + .05, top - .05)];
      }
      // Pictures go over the edge of the paper in many designs. They hide something only where a page was cropped, and not
      // in the few millimetres that a printing house cuts off. In a scan that could be a line of text.
      const more = isScan(paper.i) ? 3 : 15, { all } = paper, isCropped = [paper.x - all.x, paper.y - all.y, all.x + all.width - paper.x - paper.width, all.y + all.height - paper.y - paper.height].some((more) => more > 3);
      const isCut = ({ x0, x1, y, bottom: end }) => x1 > 1001 && x0 < paper.width + 999 && end > 1001 && y < paper.height + 999
        && (Math.min(x0, y) < 1000 - more || x1 - paper.width > 1000 + more || end - paper.height > 1000 + more);
      const hides = kept.size > 0 && lettersIn([...kept].map((box) => texts.get(box))) > lettersIn((await (await seen.getPage(paper.i + 1)).getTextContent()).items);
      // The engine does not tell where the letters of a turned text are.
      const isTurned = paper.page.getRotation().angle || [...texts.values()].some(({ transform: [a, b] }) => a <= 0 || Math.abs(b) > a * .02);
      if (isCropped && places.some(isCut) || hides && (!hide || isTurned || size < .95 || Math.hypot(dx, dy) > 40)) {
        await draw(pdf, paper.i);
        continue;
      }
      if (!kept.size) continue;
      if (hides) hide(paper.i, (x, y) => {
        const before = [(paper.x + x - dx) / size, (paper.y + paper.height - y - dy) / size];
        return before[0] >= paper.x && before[0] <= paper.x + paper.width && before[1] >= paper.y && before[1] <= paper.y + paper.height;
      });
      if (size < 1) paper.page.scaleContent(size, size);
      paper.page.translateContent(dx, dy);
    }
  } finally { doc.destroy(); seen.destroy(); }
  return pdf.save();
}

/** Takes out the letters of a page that cannot be seen. → false if others would move into their place */
function trim(doc, at, isSeen) {
  const begun = new Set(), { runs } = JSON.parse(doc.getPageTextLayout(at));
  for (const { secIdx, parentParaIdx, cellPath, charStart, charX, x, y, h } of runs.sort((a, b) => b.charStart - a.charStart)) {
    const path = JSON.stringify(cellPath), paragraph = [secIdx, parentParaIdx, path].join();
    for (let k = charX.length - 2; k >= 0; k--) {
      if (isSeen((x + (charX[k] + charX[k + 1]) / 2) * .75, (y + h / 2) * .75)) begun.add(paragraph);
      else if (!cellPath || begun.has(paragraph)) return false;
      else doc.deleteTextInCellByPath(secIdx, parentParaIdx, path, charStart + k, 1);
    }
  }
  return true;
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
  resultNote: ([{ remarks }]) => [...remarks, uiText('HWPX는 한글 2014 이상(한컴오피스)에서 열 수 있습니다. 열었을 때 모양이 많이 어긋나면 다른 변환 방식으로 다시 해 보세요.')].join(' '),
  async run({ files, opts, progress, signal }) {
    const file = files[0];
    let bytes = await pdfBytes(file);
    // 쪽 수 확인(쪽 범위를 풀기 위해)
    const pj = await openDoc(file);
    let doc;
    try {
      const total = pj.numPages, textless = [], pictured = [], refused = [], cut = [], typed = new Map(), hidden = new Map();
      const isScan = (i) => textless.includes(i) || pictured.includes(i);
      const idx = [...new Set(exportPages(opts.pages, total))].sort((a, b) => a - b);
      if (idx.length > 1024) throw new UserError(uiText('한 번에 1,024쪽까지만 바꿀 수 있습니다. 쪽 범위를 나눠 주세요.'));
      let hasEntries = false;
      for (const i of idx) {
        const page = await pj.getPage(i + 1);
        if (!(await page.getTextContent()).items.some(it => it.str?.trim())) textless.push(i);
        else if (await scanOf(pj, i + 1).catch(() => null)) pictured.push(i);
        if ((await page.getAnnotations()).some(({ subtype }) => ['Widget', 'FreeText', 'Stamp'].includes(subtype))) {
          hasEntries = true;
          typed.set(i, (await pageItems(page, { typed: true })).items.filter((item) => item.typed).map(({ str }) => startOf(str)));
        }
        page.cleanup();
      }
      // 엔진은 본문만 읽으므로 입력칸에 적은 값과 글상자를 본문에 합칩니다.
      if (hasEntries) bytes = await qpdf(bytes, ['--generate-appearances', '--flatten-annotations=all']).catch(() => bytes);
      if (textless.length < idx.length) bytes = await plainCopy(bytes).catch(() => bytes);
      progress(null, uiText('한글 문서 엔진을 불러오는 중… (처음 한 번, 약 8MB)'));
      const mod = await lib.rhwp();
      if (typeof mod.HwpDocument?.importPdf !== 'function') throw new UserError(uiText('이 브라우저에서는 PDF 가져오기 기능을 쓸 수 없습니다.'));
      progress(null, uiText`${idx.length}쪽을 한글 문서로 바꾸는 중… (화면이 잠시 멈출 수 있어요)`);
      await tick();
      await new Promise(r => setTimeout(r, 30));          // 진행 문구가 화면에 그려질 틈
      const o = { layout: opts.layout === 'editable' ? 'editable' : 'fidelity' };
      const repairs = [
        // 색인이 깨졌거나 돌려 놓은 쪽이 있으면, 내용은 그대로 두고 정리한 사본으로 한 번 더 해 봅니다.
        [/PDF_(PARSE|INVALID|GEOMETRY)/, () => qpdf(bytes, ['--flatten-rotation']).catch(() => resaved(bytes))],
        [/PDF_(GEOMETRY|RECOGNITION|TEXT)/, () => acceptedCopy(bytes, idx, {
          isScan,
          draw: async (pdf, i) => { await drawPage(pdf, pj, i); cut.push(i); },
          hide: o.layout === 'fidelity' && ((i, isSeen) => hidden.set(i, isSeen)),
        })],
        [/PDF_RESOURCE_LIMIT: CMap/, () => shortTables(bytes, idx)],
      ];
      const load = async (pages) => {
        for (;;) try { return mod.HwpDocument.importPdf(bytes.slice(), pages.length < total ? { ...o, sourcePages: pages } : o); }
        catch (e) {
          const at = repairs.findIndex(([reason]) => reason.test(String(e?.message || e)));
          if (at < 0) throw e;
          bytes = await repairs.splice(at, 1)[0][1]().catch(() => { throw e; });
        }
      };
      const withPictures = async (pages) => {
        const { PDFDocument } = await lib.pdflib();
        const pdf = pages.length < idx.length ? await PDFDocument.load(bytes, { updateMetadata: false }) : await PDFDocument.create();
        while (pdf.getPageCount() < total) pdf.addPage();
        for (const i of pages) await drawPage(pdf, pj, i);
        bytes = await pdf.save();
        return load(idx);
      };
      try {
        doc = await load(idx).catch(async (e) => {
          if (/PDF_PASSWORD/.test(String(e?.message || e))) throw e;
          // 무늬 하나 때문에 문서 전체가 멈추지 않도록, 엔진이 받지 않는 쪽만 찾아 그림으로 바꿉니다.
          for (const [k, i] of idx.entries()) {
            progress(k / idx.length, uiText`${k + 1} / ${idx.length}쪽 읽는 중`);
            await tick();
            signal?.throwIfAborted();
            await load([i]).then((one) => one.free(), () => refused.push(i));
          }
          if (!refused.length) throw e;
          return withPictures(refused);
        });
        // The engine passes over a typed value that is longer than its box. A field may show its value in another way, as a date.
        const lost = [], count = doc.pageCount(), textAt = (at) => core(JSON.parse(doc.getPageTextLayout(at)).runs.map(({ text }) => text).join(''));
        let whole;
        for (const [at, i] of idx.entries()) {
          if (!typed.get(i)?.length || refused.includes(i) || cut.includes(i)) continue;
          const text = count === idx.length ? textAt(at) : whole ??= Array.from({ length: count }, (_, at) => textAt(at)).join('');
          const isMissing = (start) => !text.includes(start);
          if (typed.get(i).some(isMissing) && (await shownStarts(await pj.getPage(i + 1))).some(isMissing)) lost.push(i);
        }
        /** The pages that still hold letters one cannot see. */
        const open = () => [...hidden].filter(([i, isSeen]) => !refused.includes(i) && !cut.includes(i)
          && !(doc.pageCount() === idx.length && trim(doc, idx.indexOf(i), isSeen))).map(([i]) => i);
        const left = open();
        if (left.length || lost.length) {
          const other = await withPictures([...left, ...lost]).catch((e) => { if (left.length) throw e; });
          if (other) {
            doc.free();
            doc = other;
            refused.push(...lost);
            cut.push(...left);
            if (open().length) throw new Error('PDF_TEXT_UNSUPPORTED: letters beyond the edge');
          }
        }
      } catch (e) {
        if (signal?.aborted) throw e;
        console.error(e);
        throw new UserError(friendly(e));
      }
      try {
        const pages = doc.pageCount();
        const out = doc.exportHwpx();
        if (!out || !out.length) throw new UserError(uiText('한글 문서를 만들지 못했습니다.'));
        // A scan may have its letters lie over the picture unseen. The engine keeps the picture alone.
        const hasText = ({ text }) => text.trim();
        if (pages === idx.length) idx.forEach((i, at) => {
          if (!isScan(i) && !refused.includes(i) && !cut.includes(i) && !JSON.parse(doc.getPageTextLayout(at)).runs.some(hasText)) textless.push(i);
        });
        textless.sort((a, b) => a - b);
        const list = (pages) => formatPages(pages.filter((i) => !isScan(i))), remarks = [];
        if (list(refused)) remarks.push(uiText`${list(refused)}쪽은 한글 파일로 옮길 수 없는 무늬나 그림, 입력값이 있어 쪽 전체를 그림으로 넣었습니다.`);
        if (list(cut)) remarks.push(uiText`${list(cut)}쪽은 가장자리에서 잘린 내용이 있어, 보이지 않는 부분이 들어가지 않도록 쪽 전체를 그림으로 넣었습니다.`);
        return { name: baseName(file.name) + '.hwpx', bytes: out, textless, pictured, remarks, note: uiText`한글 문서 ${pages}쪽` };
      } catch (e) {
        if (e instanceof UserError) throw e;
        console.error(e);
        throw new UserError(friendly(e));
      }
    } finally {
      doc?.free();
      pj.destroy();
    }
  },
};
