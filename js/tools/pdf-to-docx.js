import { uiText } from '../lang.js';
// PDF를 Word로 — 글자를 뽑아 문단으로 옮기거나(글자 위주), 쪽을 그림으로 넣거나(모양 그대로)
import { baseName, tick } from '../core/files.js';
import { openDoc, renderPage, exportPages, canvasBlob } from '../core/pdf.js';
import { lib } from '../core/libs.js';
import { h } from '../core/dom.js';
import { noText, partHint, widthIn } from './_cv-text.js';
import { pagePictures } from './_pdf-pictures.js';
import { isUnread, place, plainBlocks, readPdf, unread } from './_pdf-text.js';
import { blockLines } from './_text-export.js';

const TW = 20;                       // 1pt = 20twip
const PX = 96 / 72;                  // 1pt = 1.333px (docx 의 그림 크기 단위)
const EMU = 12700;                   // 1pt = 12700EMU (docx 의 그림 위치 단위)
/** docx 의 쪽 크기. 가로 문서는 짧은 변·긴 변을 바꿔 적어야 합니다(라이브러리가 다시 뒤집음). */
function pageSize(D, w, hgt) {
  const land = w > hgt;
  return { width: Math.round(Math.min(w, hgt) * TW), height: Math.round(Math.max(w, hgt) * TW), orientation: land ? D.PageOrientation.LANDSCAPE : D.PageOrientation.PORTRAIT };
}

async function pageJpeg(doc, n, dpi, rotation) {
  const c = await renderPage(doc, n, { dpi, rotation });
  const bytes = new Uint8Array(await (await canvasBlob(c, 'image/jpeg', 0.88)).arrayBuffer());
  c.width = c.height = 0;
  return bytes;
}

function textRun(D, text, opt) {
  if (!text.includes('\t') || !D.Tab) return new D.TextRun({ text: text.replace(/\t/g, '    '), ...opt });
  const kids = [];
  text.split('\t').forEach((t, i) => { if (i) kids.push(new D.Tab()); if (t) kids.push(t); });
  return new D.TextRun({ children: kids, ...opt });
}

const twips = pt => Math.round(pt * TW);
const sum = list => list.reduce((a, b) => a + b, 0);
// 맑은 고딕 한 줄의 높이와 그중 글자 아래로 내려가는 부분 (글자 크기의 배수)
const LINE = 1.33, BELOW = 0.24;

/** 그 폭에서 차지할 줄 수. Word는 낱말 사이에서 줄을 바꿉니다. */
function linesIn(text, size, width) {
  let lines = 1, x = 0;
  for (const word of text.split(/\s+/)) {
    const w = widthIn(word, size);
    if (x && x + w > width) { lines++; x = 0; }
    lines += Math.floor(w / width);
    x += w % width + widthIn(' ', size);
  }
  return lines;
}

const cellWidth = ({ col, colSpan }, widths) => sum(widths.slice(col, col + colSpan));
/**
 * 칸 안 양옆 여백의 합. 글꼴이 바뀌고 숫자와 한글 사이가 벌어지면 글이 조금 길어집니다.
 * 한 줄짜리 글과 좁은 칸의 글이 더 접히지 않도록 여백을 줄입니다.
 */
function insetsOf(cell, widths) {
  const width = cellWidth(cell, widths);
  return Math.max(0, Math.min(6, ...cell.blocks.filter(block => block.lines).map(({ lines, text, size }) => {
    const words = text.split(/\s+/).map(word => widthIn(word, size) * 1.05), longest = Math.max(...lines.map(line => line.x1 - line.x0)) * 1.2;
    return width - (lines.length === 1 ? longest : Math.max(...words, width < size * 8 ? longest : 0));
  })));
}

/** 칸에 든 것의 높이 */
const cellHeight = (cell, widths) => sum(cell.blocks.map(block => block.rows ? tableHeight(block) : block.data ? block.bottom - block.y
  : linesIn(block.text, block.size, cellWidth(cell, widths) - insetsOf(cell, widths)) * block.size * LINE * (block.line ?? 1)));

/** 표의 높이. 글꼴이 바뀌어 칸에서 줄이 늘면 그 행도 높아집니다. 줄의 굵기도 행마다 더해집니다. */
function tableHeight({ rows, widths, heights, y, bottom }) {
  if (!heights) return bottom - y;
  return sum(rows.map((row, r) => 0.5 + Math.max(heights[r] ?? 0, ...row.filter(cell => cell.rowSpan === 1).map(cell => cellHeight(cell, widths)))));
}

/** 맑은 고딕은 줄이 높아 촘촘한 표가 길어집니다. 행이 원본보다 높아질 칸은 줄 간격을 줄입니다. */
function fitCells({ rows, widths, heights }) {
  rows.forEach((row, r) => row.forEach(cell => {
    for (const block of cell.blocks) if (block.rows) fitCells(block);
    const room = heights ? sum(heights.slice(r, r + cell.rowSpan)) - 0.5 : Infinity, height = cellHeight(cell, widths);
    if (height > room) for (const block of cell.blocks) if (block.lines) block.line = Math.max(0.8, room / height);
  }));
}

/** 원본의 줄 간격과 문단 사이를 옮깁니다. 넘칠 것 같으면 문단 사이부터 줄이고, 그래도 넘치면 줄 간격도 줄입니다. */
function setSpacing(blocks, top, room, contentW, ratio) {
  let last = top, text = 0, fixed = 0;
  for (const block of blocks) {
    if (block.lines) {
      // 한 줄짜리 문단은 원본에서 그 줄이 쓰던 자리보다 높아지지 않게 합니다.
      const free = (block.y + BELOW * block.size - last) / block.size;
      const pitch = Math.max(1.05, block.pitch ? Math.min(2.2, block.pitch / block.size) : Math.min(ratio, free));
      const line = pitch * block.size;
      block.line = pitch / LINE;
      block.before = Math.max(0, block.y - line + BELOW * block.size - last);
      last = block.bottom + BELOW * block.size;
      text += line * linesIn(block.text, block.size, contentW - Math.max(block.indent || 0, block.firstLine < 0 ? -block.firstLine : 0));
    } else {
      block.before = Math.max(0, block.y - last);
      last = block.bottom;
      if (block.rows) fitCells(block);
      fixed += block.rows ? tableHeight(block) : block.bottom - block.y;
    }
  }
  // 어림한 높이가 조금 틀려도 한 줄만 다음 쪽으로 넘어가는 일이 없도록 여유를 둡니다.
  const gaps = sum(blocks.map(block => block.before)), left = room * 0.965 - fixed;
  const scale = gaps ? Math.min(1, Math.max(0, (left - text) / gaps)) : 1, tight = text ? Math.min(1, Math.max(0.8, left / text)) : 1;
  for (const block of blocks) {
    block.before *= scale;
    if (block.line) block.line = Math.max(1.05 / LINE, block.line * tight);
  }
}

function pictureRun(D, { type, data, x0, x1, y, bottom }, { limit = Infinity, floating } = {}) {
  const k = Math.min(1, limit / (x1 - x0));
  return new D.ImageRun({ type, data, floating, transformation: { width: Math.max(1, Math.round((x1 - x0) * k * PX)), height: Math.max(1, Math.round((bottom - y) * k * PX)) } });
}
/** 원본과 같은 자리. 쪽 전체를 채운 그림은 글자 뒤에 깝니다. 한 줄이 그림 양쪽으로 갈라지지 않게 글은 넓은 쪽으로만 흐릅니다. */
const pinned = (D, { x0, y, whole }) => ({
  horizontalPosition: { relative: D.HorizontalPositionRelativeFrom.PAGE, offset: Math.round(x0 * EMU) },
  verticalPosition: { relative: D.VerticalPositionRelativeFrom.PAGE, offset: Math.round(y * EMU) },
  behindDocument: whole,
  wrap: { type: whole ? D.TextWrappingType.NONE : D.TextWrappingType.SQUARE, side: D.TextWrappingSide.LARGEST },
});
/** 그림이 놓인 칸. 표 안의 표까지 들어가 봅니다. */
function cellOf(blocks, pic) {
  const x = (pic.x0 + pic.x1) / 2, y = (pic.y + pic.bottom) / 2;
  const cell = blocks.filter(block => block.rows).flatMap(block => block.rows.flat()).find(cell => x > cell.x && x < cell.x1 && y > cell.y && y < cell.bottom);
  return cell && (cellOf(cell.blocks, pic) ?? cell);
}
/** 한글은 기호 하나를 그림으로 그리고 그 자리에 글자도 적습니다. 글자가 있으니 그림은 필요 없습니다. 더 큰 것은 도장일 수 있습니다. */
const isLetter = (blocks, pic) => blocks.some(block => block.rows ? block.rows.flat().some(cell => isLetter(cell.blocks, pic))
  : (block.lines ?? []).some(({ y, size, items }) => y > pic.y && y < pic.bottom && pic.bottom - pic.y < size * 1.5 && pic.x1 - pic.x0 < size * 1.3
    && items.some(item => Math.min(item.x1, pic.x1) - Math.max(item.x, pic.x0) > (pic.x1 - pic.x0) * 0.6)));
/** 글자 위주에서는 표의 한 줄을 탭으로 나눈 문단으로 적습니다. */
const flatten = blocks => blocks.flatMap(block => block.rows
  ? blockLines(plainBlocks([block])).map(text => ({ text, size: 0, align: 'left' })) : [block]);

function paragraph(D, p, { body, align = p.align, ...more }) {
  const size = Math.min(72, Math.max(6, Math.round((p.size || body) * 2) / 2));
  return new D.Paragraph({
    ...more,
    alignment: { center: D.AlignmentType.CENTER, right: D.AlignmentType.RIGHT }[align] ?? D.AlignmentType.LEFT,
    indent: p.indent || p.firstLine ? {
      left: twips(Math.max(p.indent, p.firstLine < 0 ? -p.firstLine : 0)),
      ...(p.firstLine > 0 ? { firstLine: twips(p.firstLine) } : p.firstLine < 0 ? { hanging: twips(-p.firstLine) } : {}),
    } : undefined,
    spacing: { before: twips(p.before || 0), after: 0, ...(p.line && { line: Math.round(240 * p.line), lineRule: D.LineRuleType.AUTO }) },
    run: { size: Math.round(size * 2) },      // 문단 끝 표시의 크기도 줄 높이에 들어갑니다.
    children: [textRun(D, p.text, { size: Math.round(size * 2), bold: p.bold || undefined })],
  });
}

/** 줄이 있는 표는 줄까지, 없는 표는 칸만 옮깁니다. `hidden`은 원본에 그어지지 않은 줄입니다. */
function table(D, { rows, widths, heights, ruled, hidden, x0 }, { body, left }) {
  const none = { style: D.BorderStyle.NONE, size: 0, color: 'auto' }, line = { ...none, style: D.BorderStyle.SINGLE, size: 4 };
  const bordersOf = ({ col, colSpan, rowSpan }, r) => {
    const [across, down] = hidden, side = isHidden => isHidden ? none : line;
    return { left: side(across[col]), right: side(across[col + colSpan]), top: side(down[r]), bottom: side(down[r + rowSpan]) };
  };
  // 여백이 모자라면 글이 시작하는 쪽부터 띄웁니다.
  const marginsOf = cell => {
    const both = insetsOf(cell, widths), first = twips(cell.align === 'center' ? both / 2 : Math.min(3, both)), other = twips(both) - first;
    return cell.align === 'right' ? { left: other, right: first } : { left: first, right: other };
  };
  return new D.Table({
    layout: D.TableLayoutType.FIXED,
    width: { size: twips(sum(widths)), type: D.WidthType.DXA },
    columnWidths: widths.map(twips),
    indent: { size: twips(Math.max(0, x0 - left)), type: D.WidthType.DXA },
    margins: { left: twips(3), right: twips(3) },
    borders: ruled ? undefined : { top: none, bottom: none, left: none, right: none, insideHorizontal: none, insideVertical: none },
    rows: rows.map((row, r) => new D.TableRow({
      height: heights && { value: twips(heights[r]), rule: D.HeightRule.ATLEAST },
      children: row.map(cell => new D.TableCell({
        columnSpan: cell.colSpan, rowSpan: cell.rowSpan,
        width: { size: twips(cellWidth(cell, widths)), type: D.WidthType.DXA },
        margins: marginsOf(cell),
        verticalAlign: cell.middle ? D.VerticalAlign.CENTER : undefined,
        borders: hidden ? bordersOf(cell, r) : undefined,
        children: wordBlocks(D, cell.blocks, { body, left: cell.x ?? 0, inCell: true, align: cell.align, indent: cell.indent }),
      })),
    })),
  });
}

/** 표끼리 붙으면 Word가 한 표로 잇습니다. 칸과 구역은 문단으로 끝나야 하므로 표 뒤에는 낮은 빈 줄을 둡니다. */
function wordBlocks(D, blocks, options) {
  const { body, left, right, align, inCell } = options;
  const small = (gap = 0, more = {}) => new D.Paragraph({ run: { size: 2 }, ...more, spacing: { before: twips(gap), after: 0, line: TW, lineRule: D.LineRuleType.EXACT } });
  const out = [];
  if (options.pins) out.push(small(0, { pageBreakBefore: options.pageBreakBefore, children: options.pins }));
  blocks.forEach((block, i) => {
    const pageBreakBefore = !out.length && options.pageBreakBefore;
    if (block.rows) {
      // 표에는 위쪽 간격이 없으므로 낮은 빈 줄이 대신합니다.
      if (pageBreakBefore || block.before > 1 || blocks[i - 1]?.rows) out.push(small(Math.max(0, (block.before || 0) - 1), { pageBreakBefore }));
      out.push(table(D, block, options));
    } else if (block.data) {
      const middle = Math.abs(block.x0 + block.x1 - left - right) < 24;
      out.push(new D.Paragraph({ pageBreakBefore, alignment: middle ? D.AlignmentType.CENTER : D.AlignmentType.LEFT, spacing: { before: twips(block.before || 0), after: 0 },
        indent: middle ? undefined : { left: twips(Math.max(0, block.x0 - left)) }, children: [pictureRun(D, block, { limit: options.contentW })] }));
    } else out.push(paragraph(D, options.indent > 2 ? { ...block, indent: options.indent } : block, { body, align, pageBreakBefore }));
  });
  if (blocks.at(-1)?.rows || inCell && !blocks.length) out.push(small());
  return out;
}

/** 크기가 같은 쪽끼리 이어 한 구역으로 묶습니다. 가로로 놓인 쪽은 제 구역을 갖습니다. */
function sectionsOf(pages) {
  const sections = [];
  const within = (low, value, high) => Math.min(high, Math.max(low, value));
  for (const page of pages) {
    const { width, height } = sections.at(-1) ?? {};
    if (Math.abs(width - page.width) < 2 && Math.abs(height - page.height) < 2) sections.at(-1).pages.push(page);
    else sections.push({ width: page.width, height: page.height, pages: [page] });
  }
  for (const section of sections) {
    const { width, height } = section, filled = section.pages.filter(p => p.blocks.length);
    const { left = 0, right = width } = filled[0] ?? {};
    // Word의 줄 간격이 더 넓어 넘칠 수 있으므로 아래 여백은 원본보다 조금 줄입니다.
    section.margin = {
      top: twips(within(28, Math.min(...filled.map(p => p.top)), 57)), bottom: twips(within(20, Math.min(...filled.map(p => p.height - p.bottom)) - 14, 57)),
      left: twips(within(36, left, 90)), right: twips(within(36, width - right, 90)),
    };
    section.contentW = width - (section.margin.left + section.margin.right) / TW;
    section.contentH = height - (section.margin.top + section.margin.bottom) / TW;
    section.kids = [];
  }
  return sections;
}

async function buildText(D, doc, idx, progress, rich, scans) {
  const { pages, body } = await readPdf(doc, idx, { progress: (f, m) => progress(f * 0.7, m), ...scans });
  // 글자만 옮길 때 쪽 번호만 있는 스캔은 옮길 것이 없는 쪽과 같습니다. 그림도 옮길 때는 그 쪽의 그림이 들어갑니다.
  if (rich ? !pages.some(p => p.blocks.length) : isUnread(pages)) throw noText(uiText('추출할 수 있는 글자가 없습니다. ‘모양 그대로’ 방식을 쓰거나, ‘글자 인식 (OCR)’ 도구를 먼저 써 주세요.'), pages.some(p => p.letters || p.scan));
  // 화면을 찍은 그림이나 흐린 팩스처럼 제대로 읽히지 않는 쪽은 틀린 글자 대신 그 모습을 넣습니다.
  const unsure = pages.filter(p => p.sure < 70);
  if (unsure.length < pages.length) for (const p of unsure) p.blocks = [];
  const pitches = pages.flatMap(p => p.blocks).filter(p => p.pitch).map(p => p.pitch / p.size).sort((a, b) => a - b);
  const ratio = Math.min(2, Math.max(1.2, pitches[pitches.length >> 1] ?? 1.45));
  const sections = sectionsOf(pages), missing = unread(pages), pictures = Object.values(missing).flat().length;
  let nPara = 0;
  for (const [i, pg] of pages.entries()) {
    const { margin, contentW, contentH, kids, pages: [first] } = sections.find(section => section.pages.includes(pg));
    const pageBreakBefore = pg !== first;
    if (!pg.blocks.length || pg.scan && !rich) {
      // 글자가 없는 쪽(스캔·그림)은 쪽 전체를 그림으로 넣습니다.
      progress(0.7 + 0.25 * i / pages.length, uiText`${pg.n}쪽은 그림으로 넣는 중`);
      const k = Math.min(contentW / pg.width, (contentH - 4) / pg.height);
      kids.push(new D.Paragraph({
        pageBreakBefore, alignment: D.AlignmentType.CENTER,
        children: [new D.ImageRun({ type: 'jpg', data: await pageJpeg(doc, pg.n, 150, pg.rotation), transformation: { width: pg.width * k * PX, height: pg.height * k * PX } })],
      }));
      continue;
    }
    if (!rich) {
      kids.push(...wordBlocks(D, flatten(pg.blocks), { body, left: pg.left, pageBreakBefore }));
      nPara += pg.blocks.length;
      continue;
    }
    // 글자를 읽은 스캔 쪽의 그림은 그 쪽 자체라서 다시 넣지 않습니다.
    const found = pg.scanned ? [] : (await pagePictures(doc, pg.n, pg.rotation, pg.letters)).filter(pic => pic.whole || !isLetter(pg.blocks, pic));
    const beside = pic => pg.blocks.some(block => block.x0 < pic.x1 && block.x1 > pic.x0 ? false : block.y > pic.y && (block.rows ? block.y : block.bottom) < pic.bottom);
    const loose = found.filter(pic => {
      const cell = !pic.whole && cellOf(pg.blocks, pic);
      if (cell) place(cell.blocks, [pic]);
      return !cell;
    });
    const pins = loose.filter(pic => pic.whole || beside(pic));
    const blocks = place([...pg.blocks], loose.filter(pic => !pins.includes(pic)));
    setSpacing(blocks, margin.top / TW, contentH, contentW, ratio);
    kids.push(...wordBlocks(D, blocks, { body, left: pg.left, right: pg.right, contentW, pageBreakBefore,
      pins: pins.length ? pins.map(pic => pictureRun(D, pic, { floating: pinned(D, pic) })) : null }));
    nPara += blocks.length;
    await tick();
  }
  const docx = new D.Document({
    styles: { default: { document: { run: { font: uiText('맑은 고딕'), size: Math.round(body * 2) } } } },
    sections: sections.map(({ width, height, margin, kids }) => ({ properties: { page: { size: pageSize(D, width, height), margin } }, children: kids })),
  });
  return { docx, missing, note: uiText`문단 ${nPara}개` + (pictures ? uiText` · 그림으로 넣은 쪽 ${pictures}개` : '') };
}

async function buildImage(D, doc, idx, dpi, progress) {
  const sections = [];
  for (let k = 0; k < idx.length; k++) {
    progress(k / idx.length * 0.95, uiText`${k + 1} / ${idx.length}쪽 그림으로 넣는 중`);
    const page = await doc.getPage(idx[k] + 1);
    const v = page.getViewport({ scale: 1 });
    // 그림이 다음 쪽으로 밀리지 않도록 쪽보다 아주 조금(2pt) 작게 넣습니다.
    const s = (v.height - 2) / v.height;
    sections.push({
      properties: { page: { size: pageSize(D, v.width, v.height), margin: { top: 0, right: 0, bottom: 0, left: 0, header: 0, footer: 0, gutter: 0 } } },
      children: [new D.Paragraph({
        alignment: D.AlignmentType.CENTER, spacing: { before: 0, after: 0 }, run: { size: 2 },
        children: [new D.ImageRun({ type: 'jpg', data: await pageJpeg(doc, idx[k] + 1, dpi), transformation: { width: v.width * s * PX, height: v.height * s * PX } })],
      })],
    });
    await tick();
  }
  return { docx: new D.Document({ sections }), note: uiText`${idx.length}쪽 · 그림` };
}

export default {
  action: uiText('Word로 바꾸기'),
  help: [
    uiText('PDF를 넣고 변환 방식을 고릅니다.'),
    uiText('내용을 고쳐 쓰려면 ‘글자·표·그림’, 모양을 그대로 두려면 ‘모양 그대로’를 고릅니다.'),
    uiText('미리 보기로 확인한 뒤 ‘Word로 바꾸기’를 누릅니다.'),
  ],
  multiple: true,
  options: [
    { id: 'mode', type: 'select', label: uiText('변환 방식'), default: 'rich', choices: [['rich', uiText('글자·표·그림 (고칠 수 있게)')], ['text', uiText('글자 위주 (고칠 수 있게)')], ['image', uiText('모양 그대로 (쪽을 그림으로)')]] },
    { type: 'note', label: uiText('표와 그림을 원래 자리에 둡니다. 선이 없는 표는 글자 사이 간격으로 찾습니다. 글꼴은 맑은 고딕으로 바뀝니다.'), showIf: o => o.mode === 'rich' },
    { id: 'dpi', type: 'seg', label: uiText('선명도'), default: 150, choices: [[150, uiText('보통')], [200, uiText('선명하게')]], showIf: o => o.mode === 'image' },
    { id: 'pages', type: 'pages', label: uiText('바꿀 쪽') },
    { type: 'note', label: uiText('글자 위주: 글자와 문단만 옮깁니다. 표·여러 단·그림 배치는 단순해지고 글꼴은 맑은 고딕으로 바뀝니다. 글자가 없는 쪽은 그림으로 들어갑니다.'), showIf: o => o.mode === 'text' },
    { type: 'note', label: uiText('모양 그대로: 원본과 똑같이 보이지만, 쪽 전체가 그림이라 Word에서 글자를 고칠 수 없습니다.'), showIf: o => o.mode === 'image' },
  ],
  async preview({ files, opts }) {
    const doc = await openDoc(files[0]);
    try {
      const first = exportPages(opts.pages, doc.numPages)[0];
      if (opts.mode === 'image') return await renderPage(doc, first + 1, { width: 900 });
      const { pages: [page], body } = await readPdf(doc, [first]), rich = opts.mode === 'rich';
      const pictures = rich && page.blocks.length ? (await pagePictures(doc, page.n, page.rotation)).filter(({ whole }) => !whole) : [];
      const show = (blocks, align) => blocks.slice(0, 80).map(p => p.data
        ? h('img', { alt: '', src: URL.createObjectURL(new Blob([p.data])), onload: event => URL.revokeObjectURL(event.target.src),
          style: { display: 'block', width: Math.round((p.x1 - p.x0) / page.width * 100) + '%' } }) : p.rows
        ? h('table', { class: 'cv-grid' }, p.rows.map(row => h('tr', null, row.map(cell => h('td', { colSpan: cell.colSpan, rowSpan: cell.rowSpan }, show(cell.blocks, cell.align))))))
        : h('p', {
          style: { fontSize: Math.min(26, Math.max(10, (p.size || body) * 1.15)) + 'px', fontWeight: p.bold ? '700' : '400', textAlign: align ?? p.align,
            paddingLeft: Math.round(p.indent || 0) + 'px', textIndent: Math.round(p.firstLine || 0) + 'px' },
        }, p.text.replace(/\t/g, '    ')));
      return h('div', { class: 'cv-docprev' },
        page.blocks.length ? show(rich ? place([...page.blocks], pictures) : flatten(page.blocks))
          : h('p', { class: 'muted' }, uiText`${first + 1}쪽에는 글자가 없어 쪽 전체가 그림으로 들어갑니다.`),
        page.scan && h('p', { class: 'muted' }, partHint));
    } finally { doc.destroy(); }
  },
  async run({ files, opts, progress, signal }) {
    if (files.length > 1) {
      const results = [];
      for (const [i,file] of files.entries())
        results.push(await this.run({files:[file],opts,signal,progress:f=>progress((i+(f||0))/files.length,file.name)}));
      return results;
    }
    const file = files[0];
    const doc = await openDoc(file);
    try {
      const idx = exportPages(opts.pages, doc.numPages);
      progress(null, uiText('Word 도구를 불러오는 중'));
      const D = await lib.docx();
      const { docx, note, missing } = opts.mode === 'image'
        ? await buildImage(D, doc, idx, opts.dpi, progress)
        : await buildText(D, doc, idx, progress, opts.mode === 'rich', { recognize: opts.recognize, file, signal });
      progress(0.97, uiText('Word 파일로 묶는 중'));
      return { name: baseName(file.name) + '.docx', blob: await D.Packer.toBlob(docx), note, ...missing };
    } finally { doc.destroy(); }
  },
};
