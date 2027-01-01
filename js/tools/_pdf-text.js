// Text of PDF pages in reading order, with their tables. TXT, Word and EPUB files share it, so a
// table that is right in one of them is right in all.
//
// A page is a list of blocks. A paragraph is { lines, text, size, align, … }. A table is
// { rows, widths, ruled }, where a row holds the cells that start in it:
// { col, colSpan, rowSpan, align, blocks }.
import { uiText } from '../lang.js';
import { tick } from '../core/files.js';
import { findSeparators, groupRows, isBold, joinItems, median, pageItems, sideOf, wordsOf } from './_cv-text.js';
import { hasModel } from './_ocr-languages.js';
import { fillIn, letterPictures, scanOf, textOn, withText } from './_pdf-pictures.js';
import { pageTables } from './_ruled-grid.js';

const CJK = '\\u3131-\\u318E\\uAC00-\\uD7A3\\u4E00-\\u9FFF';
const CJK_END = new RegExp(`[${CJK}]$`), CJK_START = new RegExp(`^[${CJK}]`);
const BULLET = /^(?:[•·∙ㆍ․‧◦○●◎◉❍□■▪▫▣❑❒◇◆◈❖▶▷►▸➢➤➔➜→⇒✓✔✗☐☑☒★☆※☞\-–—*]|[ㅇ△▲▽▼](?=\s)|\(?\d{1,2}[.)]|\(?[가-하][.)]|[①-⑳]|[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]+\.)\s?/;
// These never start a word, so a line that begins with one goes on with the word before it.
const TAIL = /^(?:(?:[습입합됩]?니)?다[.?!]|(?:을|를|은|는|의|에|로|와|에서|에게|으로|까지|부터|들[은을의이])(?=[\s,.)]))/;
const clean = s => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '');

const WIDE = 2.5;       // letters of white space between two cells. Three gaps of one letter say the same.
const near = (a, b) => Math.abs(a.y - b.y) <= Math.max(2, Math.min(a.size, b.size) * .45);
const overlap = (a, b) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);

function finish({ y, items, order }) {
  const last = items.at(-1), gaps = items.slice(1).map((item, i) => (item.x - items[i].x1) / Math.min(item.size, items[i].size));
  return {
    y, items, order, trail: last.trail,
    text: clean(joinItems(items, '\t')),
    x0: Math.min(...items.map(item => item.x)), x1: Math.max(...items.map(item => item.x1)),
    bold: items.reduce((sum, item) => sum + (item.bold ? item.str.length : -item.str.length), 0) > 0,
    // The longest piece decides, not a small mark in front of it.
    size: items.reduce((a, b) => b.str.length > a.str.length ? b : a).size,
    isRow: gaps.some(gap => gap > WIDE) || gaps.filter(gap => gap > 1).length > 2,
    // The columns of a spreadsheet can stand close together. It takes several such lines to tell.
    isTight: gaps.filter(gap => gap > .6).length > 1,
  };
}

/** Pieces at one height, in the order of the file. Sorting them would mix the columns of a page. */
function linesOf(items) {
  const lines = [];
  for (const [order, item] of items.entries()) {
    const line = lines.at(-1);
    if (line && !item.vertical && near(line, item) && item.x >= line.items.at(-1).x1 - item.size * .6) line.items.push(item);
    else lines.push({ y: item.y, size: item.size, order, items: [item] });
  }
  return fillCells(topDown(fillRows(joinTouching(lines.map(finish).filter(line => line.text)))));
}

/** If no two lines share a height, the page has one column. Some programs write the foot of it first. */
function topDown(lines) {
  const sorted = [...lines].sort((a, b) => a.y - b.y);
  const shared = sorted.some((line, i) => line.items[0].vertical || i && line.y - line.size * .6 < sorted[i - 1].y);
  return shared ? edgesInPlace(lines) : sorted;
}

/**
 * Hangul writes the head and the foot of a page before all else, and other programs write them last. The outermost
 * lines go to their end of the page if all that is written before them stands above all that follows. What stands
 * beside another text keeps its turn.
 */
function edgesInPlace(lines) {
  let rest = lines;
  const [foot, head] = [1, -1].map(side => {
    const moved = [];
    for (let count = 1; count <= 3 && count < rest.length;) {
      const edge = new Set([...rest].sort((a, b) => side * (b.y - a.y)).slice(0, count)), at = rest.findIndex(line => edge.has(line));
      const before = rest.slice(0, at), after = rest.slice(at + count), passed = side > 0 ? after : before;
      if (passed.length && rest.slice(at, at + count).every(line => edge.has(line) &&
        passed.every(other => side * (line.y - other.y) > Math.max(line.size, other.size))) &&
        Math.max(...before.map(line => line.y)) < Math.min(...after.map(line => line.y))) {
        moved.push(...edge);
        rest = [...before, ...after];
        count = 1;
      } else count++;
    }
    return moved.sort((a, b) => near(a, b) ? a.order - b.order : a.y - b.y).map(line => ({ ...line, order: side * Infinity }));
  });
  return [...head, ...rest, ...foot];
}

/** The pieces of two lines at one height in one row, or null if one stands on another. */
function rowOf(a, b) {
  if (!near(a, b) || a.items[0].vertical || b.items[0].vertical) return null;
  const clash = (one, two) => overlap({ x0: one.x, x1: one.x1 }, { x0: two.x, x1: two.x1 }) >
    Math.min(Math.max(1, one.size * .3), (one.x1 - one.x) * .6, (two.x1 - two.x) * .6);
  // A bracket can stand in the space between two words of a piece.
  const split = (items, others) => items.flatMap(item => others.some(other => clash(item, other)) ? wordsOf(item) : [item]);
  const [one, two] = [split(a.items, b.items), split(b.items, a.items)];
  return one.some(item => two.some(other => clash(item, other))) ? null : [...one, ...two].sort((a, b) => a.x - b.x);
}

/**
 * Text in another font can come earlier or later than the rest of its line. When Windows prints to a PDF, the numbers of
 * a line come after its words, into the gaps between them. Columns do not reach into each other like that.
 */
function joinTouching(lines) {
  const out = [], isMark = line => !line.text.replace(BULLET, '');
  for (const line of lines) {
    const touches = other => {
      const reach = Math.max(2, line.size * (isMark(line) || isMark(other) ? 3 : .6));
      return other.items.some(item => Math.min(Math.abs(item.x - line.x1), Math.abs(line.x0 - item.x1)) <= reach);
    };
    let items = null;
    const at = out.findIndex(other => (overlap(other, line) > 0 || touches(other)) && (items = rowOf(other, line)));
    if (at < 0) out.push(line);
    else out[at] = finish({ ...out[at], items });
  }
  return out;
}

/**
 * A spreadsheet can write the cells of a column after all others. Put them back into their rows.
 * Lines side by side in a page with columns stay apart, because neither of them has cells.
 */
function fillRows(lines) {
  const home = new Map();
  const isColumn = (line, row) => lines.some(other => other !== row && other.isRow &&
    other.items.some(item => overlap({ x0: item.x, x1: item.x1 }, line) > Math.min(item.x1 - item.x, line.x1 - line.x0) / 2));
  for (let start = 0, end = 1; end <= lines.length; end++) {
    const next = lines[end], last = lines[end - 1];
    if (next && next.y > last.y && next.isRow === last.isRow) continue;
    const run = lines.slice(start, end);
    const rows = run.map(line => lines.slice(0, start).find(row => !home.has(row) && (row.isRow || line.isRow) && near(row, line) &&
      !row.items.some(item => overlap({ x0: item.x, x1: item.x1 }, line) > 0)));
    const most = rows.filter(Boolean).length >= Math.max(2, run.length * .6);
    run.forEach((line, i) => { if (rows[i] && (most || isColumn(line, rows[i]))) home.set(line, rows[i]); });
    start = end;
  }
  if (!home.size) return lines;
  const added = new Map();
  for (const [line, row] of home) added.set(row, [...(added.get(row) ?? row.items), ...line.items]);
  return lines.filter(line => !home.has(line)).map(line => added.has(line)
    ? finish({ ...line, items: added.get(line).sort((a, b) => a.x - b.x) }) : line);
}

/**
 * A cell of two lines can stand half a line above and half a line below the rest of its row.
 * `own` keeps the lines as they were, in case that the row belongs to no table.
 */
function fillCells(lines) {
  const parts = new Map();
  for (const line of lines) {
    const row = !line.isRow && lines.find(row => row.isRow && Math.abs(row.y - line.y) < Math.min(row.size, line.size) &&
      row.items.every(item => overlap({ x0: item.x, x1: item.x1 }, line) <= 0) &&
      (line.x0 > row.x0 && line.x1 < row.x1 || line.x1 - line.x0 < line.size * 10 && -overlap(line, row) < line.size * 10));
    if (row) parts.set(row, [...(parts.get(row) ?? []), line]);
  }
  const moved = new Set([...parts.values()].flat());
  return lines.filter(line => !moved.has(line)).map(line => !parts.has(line) ? line
    : { ...finish({ ...line, items: [line, ...parts.get(line)].flatMap(({ items }) => items).sort((a, b) => a.x - b.x) }), y: line.y,
      own: lines.filter(other => other === line || parts.get(line).includes(other)) });
}

/** Cells of a table without lines. The white gaps that run through its rows are the borders. */
function openTable(rows) {
  const isTight = rows.filter(row => row.isRow).length < 2;
  if (rows.length < (isTight ? 5 : 2)) return null;
  const separators = findSeparators(rows, median(rows.flatMap(row => row.items.map(item => item.size))));
  // In running text, gaps line up by chance, and so do the marks of a list. But few lines have words on both sides of such a gap.
  const isFull = edge => rows.filter(row => row.x0 < edge && row.x1 > edge).length >= rows.length / 2;
  if (separators.filter(edge => !isTight || isFull(edge)).length < (isTight ? 2 : 1)) return null;
  const x0 = Math.min(...rows.map(row => row.x0)), x1 = Math.max(...rows.map(row => row.x1));
  const edges = [x0, ...separators, x1];
  const columnAt = x => separators.filter(edge => edge < x).length;
  const grid = rows.map(({ items, order }) => {
    const cells = [];
    for (const item of items) {
      const col = columnAt(item.x + .5), end = Math.max(col, columnAt(item.x1 - .5));
      const last = cells.at(-1);
      if (last && col < last.col + last.colSpan) {
        last.items.push(item);
        last.colSpan = Math.max(last.colSpan, end - last.col + 1);
      } else cells.push({ col, colSpan: end - col + 1, rowSpan: 1, items: [item] });
    }
    const row = [];
    let col = 0;
    for (const cell of cells) {
      while (col < cell.col) row.push({ col: col++, colSpan: 1, rowSpan: 1, flow: [] });
      row.push({ col, colSpan: cell.colSpan, rowSpan: 1, flow: groupRows(cell.items).map(line => finish({ ...line, order })) });
      col += cell.colSpan;
    }
    while (col <= separators.length) row.push({ col: col++, colSpan: 1, rowSpan: 1, flow: [] });
    return row;
  });
  const pitches = rows.slice(1).map((row, i) => row.y - rows[i].y);
  const table = { rows: grid, widths: edges.slice(1).map((edge, i) => edge - edges[i]), heights: [...pitches, median(pitches)], ruled: false,
    order: rows[0].order, x0, x1, y: rows[0].y - rows[0].size, bottom: rows.at(-1).y - rows[0].size + median(pitches) };
  fitColumns(table);
  return table;
}

/** Texts line up at the side to which their column is aligned. Its heading can stand elsewhere. */
function alignColumn(rows, col) {
  const cells = rows.flatMap(row => row.filter(cell => cell.col === col && cell.colSpan === 1 && cell.flow.length))
    .map(cell => ({ cell, x0: Math.min(...cell.flow.map(line => line.x0)), x1: Math.max(...cell.flow.map(line => line.x1)) }));
  if (!cells.length) return null;
  const all = sideOf(cells), [head, ...body] = cells, below = all || !body.length ? '' : sideOf(body), side = all || below || 'left';
  const left = Math.min(...cells.map(({ x0 }) => x0));
  for (const { cell, x0 } of cells) Object.assign(cell, { align: side, indent: side === 'left' ? x0 - left : 0 });
  return { side, x0: left, x1: Math.max(...cells.map(({ x1 }) => x1)), head: below && { ...head, middle: (body[0].x0 + body[0].x1) / 2 } };
}

/** A border without a line can stand anywhere in its gap. Close to the text it keeps that text in its place. */
function fitColumns({ rows, widths, x0 }, isOpen = () => true) {
  const inner = widths.slice(1).map((_, i) => isOpen(i + 1));
  const columns = widths.map((_, col) => inner[col - 1] || inner[col] ? alignColumn(rows, col) : null);
  let border = x0;
  for (let col = 0; col < inner.length; col++) {
    border += widths[col];
    const [a, b] = [columns[col], columns[col + 1]];
    if (!inner[col] || !a || !b) continue;
    const move = a.side === 'right' && b.side !== 'left' ? Math.min(0, a.x1 + 3 - border)
      : b.side === 'left' && a.side !== 'right' ? Math.max(0, b.x0 - 3 - border) : 0;
    widths[col] += move;
    widths[col + 1] -= move;
    border += move;
  }
  // A heading that is aligned differently keeps its distance from the texts below it.
  columns.forEach((column, col) => {
    if (!column?.head) return;
    const { side, head } = column, { cell, x0, x1, middle } = head, room = widths[col] - 6, free = room - (x1 - x0);
    const start = side === 'left' ? x0 - column.x0 : side === 'right' ? room - (column.x1 - x0) : room / 2 - (middle - x0);
    cell.align = Math.abs(start - free / 2) < 3 ? 'center' : Math.abs(start - free) < 3 ? 'right' : 'left';
    cell.indent = cell.align === 'left' ? Math.max(0, Math.min(start, free - (x1 - x0) * .1)) : 0;
  });
}

/** Put rows that follow each other into a table. A single cell between two rows belongs to it. */
function openTables(lines) {
  const out = [];
  let rows = [], loose = [], pitch = 0;
  const close = () => {
    const table = openTable(rows);
    out.push(...(table ? [table] : rows.flatMap(row => row.own ?? row)), ...loose);
    rows = [];
    loose = [];
    pitch = 0;
  };
  for (const line of lines) {
    const last = loose.at(-1) ?? rows.at(-1), gap = last && line.y - last.y;
    if (last && !(gap > 0 && gap <= Math.max(line.size * 3, pitch * 1.6))) close();
    if (line.isRow || line.isTight) {
      if (rows.length) pitch = gap;
      rows.push(...loose, line);
      loose = [];
    } else if (rows.length && loose.length < 2) loose.push(line);
    else {
      close();
      out.push(line);
    }
  }
  close();
  return out;
}

/** A table or picture goes where it best divides the lines above from those below it. */
export function place(flow, tables) {
  for (const table of tables) {
    const side = flow.map(block => overlap(block, table) <= 0 ? 0 : (block.bottom ?? block.y) <= table.y + 2 ? 1 : block.y >= table.bottom - 2 ? -1 : 0);
    const written = table.order == null ? flow.length : flow.filter(block => block.order < table.order).length;
    let wrong = side.filter(value => value > 0).length, best = [Infinity], at = 0;
    for (; at <= flow.length; at++) {
      const candidate = [wrong, Math.abs(at - written), at];
      if (candidate[0] < best[0] || candidate[0] === best[0] && candidate[1] < best[1]) best = candidate;
      wrong -= side[at] ?? 0;
    }
    flow.splice(best[2], 0, table);
  }
  return flow;
}

/** Lines and tables of a page in reading order. A cell has no columns, so read it from top to bottom. */
function flowOf(items, tables, lines = linesOf(items)) {
  for (const table of tables) for (const cell of table.rows.flat()) if (!cell.flow)
    cell.flow = flowOf(cell.items, cell.tables, groupRows(cell.items).map((row, order) => finish({ ...row, order })).filter(line => line.text));
  return place(openTables(lines), tables);
}

/** Whether the line `b` goes on with the paragraph `p`. `width` is the room in a cell. */
function continues(p, b, width) {
  const a = p.lines.at(-1);
  if (Math.abs(a.size - b.size) > .6) return false;
  if (a.text.includes('\t') || b.text.includes('\t')) return false;       // looks like a row of a table
  const gap = b.y - a.y;
  if (gap < a.size * .6) return false;                                    // up again, in the next column
  if (gap > (p.pitch ? p.pitch * 1.25 + 1 : a.size * 2.3)) return false;  // space between paragraphs
  if (b.x0 > a.x1 || b.x1 < a.x0) return false;
  if (!width && Math.max(p.maxX1, b.x1) - Math.min(a.x0, b.x0) < a.size * 8) return false;  // a list of short words
  // “다.” starts a line as the end of a sentence far more often than as a number of a list.
  if (BULLET.test(b.text) && (!/^다\./.test(b.text) || /[.?!:;)\]]$/.test(a.text))) return false;
  // If the next word had fitted into this line, the paragraph ended here.
  const first = b.text.split(/\s/)[0];
  const letter = (b.x1 - b.x0) / Math.max(1, b.text.length);
  const room = width ? width - (a.x1 - a.x0) : Math.max(p.maxX1, b.x1) - a.x1;
  return room <= first.length * letter + a.size * .5;
}

/** Join the lines of each paragraph. `width` is the room inside a cell. In a list, every line stands for itself. */
function paragraphs(flow, width, isList) {
  const blocks = [];
  for (const block of flow) {
    const last = blocks.at(-1);
    if (block.rows) blocks.push(block);
    else if (!isList && last?.lines && continues(last, block, width)) {
      last.lines.push(block);
      last.maxX1 = Math.max(last.maxX1, block.x1);
      if (last.lines.length === 2) last.pitch = block.y - last.lines[0].y;
    } else blocks.push({ lines: [block], size: block.size, maxX1: block.x1, pitch: 0, width });
  }
  for (const p of blocks) if (p.lines) Object.assign(p, {
    x0: Math.min(...p.lines.map(line => line.x0)), x1: Math.max(...p.lines.map(line => line.x1)),
    y: p.lines[0].y, bottom: p.lines.at(-1).y,
  });
  return blocks;
}

/** The lines of a paragraph as one text. `width` is the room on its page, for one that is not in a cell. */
function textOf(p, trust, width) {
  const starts = p.lines.map(line => line.x0), middles = p.lines.map(line => (line.x0 + line.x1) / 2);
  const spread = list => Math.max(...list) - Math.min(...list), isCentred = spread(starts) > p.size * .8 && spread(middles) < p.size * .5;
  return p.lines.slice(1).reduce((text, line, i) => {
    // A line that broke inside a word is full and goes on without a space. So does one word in a narrow cell.
    const last = p.lines[i], sides = [CJK_END.test(text), CJK_START.test(line.text)], length = last.x1 - last.x0;
    // The longest line of a title in the middle of a page is not full yet.
    const rest = isCentred ? (p.width || width) - length : p.maxX1 - last.x1;
    const glue = trust && last.trail != null ? !last.trail && sides.includes(true) && rest < last.size * 1.2
      : !sides.includes(false) && (TAIL.test(line.text) || p.width && p.width - length < last.size && !/\s/.test(last.text));
    return text + (glue ? '' : ' ') + line.text;
  }, p.lines[0].text);
}

/** Where a paragraph stands between the edges of its page or cell. */
function setPlace(p, left, right) {
  const span = Math.max(1, right - left), [first, ...rest] = p.lines;
  const x0 = rest.length ? Math.min(...rest.map(line => line.x0)) : first.x0;
  p.align = 'left';
  if (!rest.length && !first.text.includes('\t')) {
    if (Math.abs(first.x0 + first.x1 - left - right) < first.size * 3 && first.x0 - left > first.size * 3) p.align = 'center';
    else if (right - first.x1 < first.size && first.x0 - left > span * .5) p.align = 'right';
  }
  const off = x0 - left, start = first.x0 - x0;
  // Far to the right is another column, not an indent.
  p.indent = p.align === 'left' && off > p.size * .8 && off < span * .4 ? off : 0;
  p.firstLine = p.align === 'left' && rest.length && Math.abs(start) > p.size * .5 && Math.abs(start) < span * .3 ? start : 0;
}

function setCellPlace(cell) {
  const lines = cell.blocks.flatMap(block => block.lines ?? []);
  if (!lines.length) return;
  const starts = lines.map(line => line.x0), ends = lines.map(line => line.x1), size = lines[0].size;
  const spread = list => Math.max(...list) - Math.min(...list), left = Math.min(...starts) - cell.x, right = cell.x1 - Math.max(...ends);
  // The longest line can fill the cell. So see where the others stand below it.
  const isCentred = spread(lines.map(line => line.x0 + line.x1)) < size * 1.2 && (spread(starts) > size * .5 || spread(ends) < size);
  cell.align = Math.abs(left - right) < 4 && left > 4 && isCentred ? 'center'
    : right < 8 && left > right * 2 + 4 && left + right > size && (lines.length < 2 || spread(ends) < spread(starts)) ? 'right' : 'left';
  const above = Math.min(...lines.map(line => line.y - line.size)) - cell.y, below = cell.bottom - Math.max(...lines.map(line => line.y));
  cell.middle = Math.abs(above - below) < 6;
}

/**
 * The words of a scan come in many sizes. Find those that the document has, and give each line the nearest one. Only the
 * letters of Hangul are all of one height. Those of other languages just tell the size of the running text.
 */
function evenSizes(pages) {
  const items = pages.flatMap(page => page.items), sizes = [];
  if (!items.length) return;
  const isNear = (a, b, share) => Math.abs(a / b - 1) < share, lettersOf = list => list.reduce((sum, item) => sum + item.str.length, 0);
  const hangul = items.filter(item => /[\uAC00-\uD7A3]/.test(item.str)), isKorean = lettersOf(hangul) > lettersOf(items) * .3;
  let rest = isKorean ? hangul : items;
  const few = lettersOf(rest) * .03, most = isKorean ? .25 : .3;
  while (rest.length && (isKorean || !sizes.length)) {
    const [{ size, letters }] = [...new Set(rest.map(item => item.size))]
      .map(size => ({ size, letters: lettersOf(rest.filter(item => isNear(item.size, size, .05))) })).sort((a, b) => b.letters - a.letters);
    // A few letters that nearly have a size of the document were measured wrong.
    if (letters > few || !sizes.some(other => isNear(size, other, most))) sizes.push(size);
    rest = rest.filter(item => !isNear(item.size, size, .1));
  }
  const cheaper = (a, b) => b.cost < a.cost ? b : a;
  for (const page of pages) {
    // The words of a line were measured together.
    const lines = page.items.reduce((out, item) => {
      if (out.at(-1)?.[0].size === item.size) out.at(-1).push(item);
      else out.push([item]);
      return out;
    }, []).filter(([item]) => sizes.some(size => isNear(item.size, size, most)));
    // A line between two sizes has that of its neighbours, so another size has a price of its own.
    let ways = sizes.map(() => ({ cost: 0, path: [] }));
    for (const [item] of lines) {
      const { cost, path } = ways.reduce(cheaper);
      ways = sizes.map((size, i) => cheaper({ cost: cost + .04, path }, ways[i])).map((way, i) =>
        ({ cost: way.cost + (isNear(item.size, sizes[i], most) ? Math.abs(item.size / sizes[i] - 1) : 1), path: [...way.path, sizes[i]] }));
    }
    const { path } = ways.reduce(cheaper);
    lines.forEach((line, i) => line.forEach(item => { item.size = path[i]; }));
    // Letters are a little lower than the size of their font.
    for (const item of page.items) item.size = Math.round(item.size * 1.07);
  }
}

const inCells = (blocks, visit) => blocks.forEach(block => {
  if (!block.rows) visit(block);
  else for (const cell of block.rows.flat()) inCells(cell.blocks, visit);
});

/**
 * A cell can hold one thing in every line, such as the telephone numbers of several offices. Then what stands beside
 * them in the other cells of the row is no running text, either.
 */
function findLists(row) {
  const lists = row.filter(({ flow, room }) => flow.length > 2 && flow.filter(line => !line.rows && !/\s/.test(line.text)
    && room - (line.x1 - line.x0) > line.size * 2).length >= flow.length * .8);
  for (const cell of row) cell.isList = lists.some(({ flow }) => flow === cell.flow
    || flow.length === cell.flow.length && flow.every((line, i) => Math.abs(line.y - cell.flow[i].y) < line.size * .35));
}

function finishCells(blocks) {
  for (const table of blocks) if (table.rows) {
    const { hidden } = table, cells = table.rows.flat();
    // Without a line, half of the gap beside a column counts as its width. Its longest line shows how much text fits.
    const reach = table.widths.map((_, col) => {
      if (!hidden?.[0].slice(1, -1).some((isOpen, i) => isOpen && (i === col || i === col - 1))) return Infinity;
      const lines = cells.filter(cell => cell.col === col && cell.colSpan === 1).flatMap(cell => cell.flow);
      const width = Math.max(...lines.map(line => line.x1)) - Math.min(...lines.map(line => line.x0));
      return width > lines[0]?.size * 8 ? width : Infinity;
    });
    for (const cell of cells) {
      const inset = Math.min(...cell.flow.map(block => block.x0)) - cell.x;
      cell.room = cell.x == null || !cell.flow.length ? 0
        : Math.min(cell.colSpan === 1 ? reach[cell.col] : Infinity, cell.x1 - cell.x - 2 * Math.max(2, inset));
    }
    table.rows.forEach(findLists);
    for (const cell of cells) {
      cell.blocks = finishCells(paragraphs(cell.flow, cell.room, cell.isList));
      if (cell.x != null) setCellPlace(cell);
    }
    if (hidden) fitColumns(table, i => hidden[0][i]);
  }
  return blocks;
}

/** Lines and tables in the order in which one reads them. */
function flowIn({ items, tables }) {
  const taken = new Set(tables.flatMap(table => table.members));
  return flowOf(items.filter(item => !taken.has(item)), tables.filter(table => !table.inner));
}

/** The blocks of one page that was read from a picture. `rules` are the lines of its tables. */
export async function blocksOf(items, rules) {
  evenSizes([{ items }]);
  const blocks = finishCells(paragraphs(flowIn({ items, tables: await pageTables(null, items, rules, 0).catch(() => []) })));
  inCells(blocks, p => { p.text = textOf(p); });
  return blocks;
}

/** The lines of some blocks in the order in which one reads them, a table cell by cell. */
export const linesIn = blocks => blocks.flatMap(block => block.rows ? block.rows.flat().flatMap(cell => linesIn(cell.blocks)) : block.lines);

/** How sure the engine is at the first look about the letters of a page, up to 100. Below 70, half of them are wrong. */
function sureOf(items) {
  const sum = valueOf => items.reduce((total, item) => total + valueOf(item) * item.str.length, 0);
  return sum(item => item.first ?? item.confidence) / Math.max(1, sum(() => 1));
}

/**
 * Read pages → { pages: [{ n, width, height, blocks, left, right, top, bottom, scanned, sure, letters }], body }.
 * `body` is the size of the running text. `recognize` is the language of scanned pages, if they
 * are to be read as well, and `signal` stops the reading of one. `letters` are the places of those that are pictures.
 * Without them the text would lack its numbers, so such a page waits to be read like a scan. `scan` is the little text of a
 * scan, which the page keeps, until somebody reads the rest.
 */
export async function readPdf(doc, idx, { progress = () => {}, recognize, file, signal } = {}) {
  const pages = [];
  const detect = async (page, { items, rules, rotation }) => pageTables(page, items, rules, rotation).catch(() => []);
  for (const [k, index] of idx.entries()) {
    if (k % 4 === 0) { progress(k / idx.length * (recognize ? .1 : 1), uiText`${k + 1} / ${idx.length}쪽 읽는 중`); await tick(); }
    const page = await doc.getPage(index + 1);
    const read = { n: index + 1, ...await pageItems(page, { upright: true, typed: true, ends: true }) };
    read.tables = await detect(page, read);
    const bold = new Map();
    for (const item of read.items) {
      if (!bold.has(item.font)) bold.set(item.font, isBold(page, item));
      item.bold = bold.get(item.font);
    }
    const letters = read.items.length ? await letterPictures(doc, read.n, read).catch(() => []) : [];
    if (letters.length) Object.assign(read, { letters, known: read.items, items: [], tables: [] });
    else if (read.items.length) read.scan = await scanOf(doc, read.n).catch(() => null);
    page.cleanup();
    pages.push(read);
  }
  const scans = hasModel(recognize) ? pages.filter(page => page.scan || !page.items.length) : [];
  if (scans.length) {
    const [{ scanReader }, { scanTables }] = await Promise.all([import('./_scan-reader.js'), import('./_scan-table.js')]);
    const reader = scanReader(recognize, progress, file, signal);
    try {
      const found = await scanTables(doc, scans, reader, true, (done, message) => progress(.1 + done * .9, message));
      for (const page of scans) {
        const read = found.get(page.n), { items, segments, rotation, width, height } = read;
        if (page.letters) page.items = fillIn(page.known, items, page.letters);
        else if (items.length || !page.scan) Object.assign(page, { items: withText(items, await textOn(doc, page, read)), rules: segments, rotation, width, height, scanned: true, sure: sureOf(items), scan: null });
      }
    } finally { await reader.close(); }
    evenSizes(scans.filter(page => page.scanned));
    for (const page of scans) if (!page.scan) page.tables = await detect(await doc.getPage(page.n), page);
  }

  const sizes = new Map(), wrapped = [];
  for (const page of pages) {
    const { width, height } = page, flow = flowIn(page);
    const edge = (pick, at, other) => flow.length ? pick(...flow.map(at)) : other;
    page.left = edge(Math.min, block => block.x0, 0);
    page.right = edge(Math.max, block => block.x1, width);
    page.top = edge(Math.min, block => block.rows ? block.y : block.y - block.size, 0);
    page.bottom = edge(Math.max, block => block.bottom ?? block.y, height);
    page.blocks = finishCells(paragraphs(flow));
    inCells(page.blocks, p => {
      for (const line of p.lines) {
        const size = Math.round(line.size * 2) / 2;
        sizes.set(size, (sizes.get(size) || 0) + line.text.length);
      }
      wrapped.push(...p.lines.slice(0, -1));
    });
  }
  // A page with little text does not show how wide its text can be. Take that from another page.
  const isWide = page => page.right - page.left > page.width * .6;
  for (const page of pages) if (!isWide(page)) {
    const like = pages.find(other => isWide(other) && Math.abs(other.width - page.width) < 2) ?? { left: page.width * .12, right: page.width * .88 };
    page.left = Math.min(page.left, like.left);
    page.right = Math.max(page.right, like.right);
  }
  // Hangul documents keep the space at the end of a line. If they do, a line without one broke inside a word.
  const known = wrapped.filter(line => line.trail != null);
  const trust = known.length >= 3 && known.filter(line => line.trail).length >= known.length * .2;
  for (const page of pages) {
    inCells(page.blocks, p => {
      p.text = textOf(p, trust, page.right - page.left);
      p.bold = p.lines.filter(line => line.bold).length > p.lines.length / 2;
    });
    for (const p of page.blocks) if (!p.rows) setPlace(p, page.left, page.right);
  }
  return { pages, body: [...sizes].sort((a, b) => b[1] - a[1])[0]?.[0] || 11 };
}

/** Pages without text, and pages of which some letters are pictures that nobody has read. */
export function unread(pages) {
  const numbers = list => list.map(page => page.n - 1);
  return { textless: numbers(pages.filter(page => !page.blocks.length && !page.letters)),
    pictured: numbers(pages.filter(page => page.scan || page.letters && !page.blocks.length)) };
}

/** Whether a file made from the text alone would hold no more than the page numbers of a scan. */
export const isUnread = pages => pages.every(page => page.scan || !page.blocks.length);

/** The blocks of a page for _text-export.js. `lines` keeps the lines of the page as they are. */
export function plainBlocks(blocks, lines = false) {
  return blocks.flatMap(block => {
    if (block.rows) return [{ widths: block.widths, rows: block.rows.map(row => row.map(({ col, colSpan, rowSpan, blocks: inside }) =>
      ({ col, colSpan, rowSpan, blocks: plainBlocks(inside) }))) }];
    return lines ? block.lines.map(line => line.text) : [block.text];
  });
}
