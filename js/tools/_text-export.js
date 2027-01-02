import { lib } from '../core/libs.js';
import { esc, frameHtml } from './_cv-print.js';

// Text and tables only. Treat document content as literal data even when opened in
// a Markdown reader that allows embedded HTML.
//
// A page is plain text, or a list of blocks from _hwp-text.js when it can hold tables.
const controls = /[\u0000-\u0008\u000b-\u000c\u000e-\u001f\ufffe\uffff]/g;
const clean = blocks => blocks.map(block => typeof block === 'string' ? block.replace(controls, '')
  : { ...block, rows:block.rows.map(row => row.map(cell => ({ ...cell, blocks:clean(cell.blocks) }))) });

/**
 * The cells of each row, and null for the columns that a merged cell covers. An uneven form has far more columns than
 * any of its rows shows. There the blanks would hide the text, so the cells of a row stand next to each other.
 */
function linesOf({ rows, widths }) {
  const grid = rows.map(() => new Array(widths.length).fill(null));
  rows.forEach((row, top) => row.forEach(cell => {
    for (const line of grid.slice(top, top + cell.rowSpan)) line.fill(cell, cell.col, cell.col + cell.colSpan);
  }));
  const seen = grid.map(line => line.filter((cell, col) => !cell || cell !== line[col - 1]));
  // A column in which no cell begins would be blank in every row.
  const columns = [...new Set(rows.flat().map(cell => cell.col))].sort((a, b) => a - b);
  const isForm = Math.max(...seen.map(line => line.length)) < columns.length * 2 / 3;
  return rows.map((row, i) => isForm ? seen[i].map(cell => row.includes(cell) ? cell : null)
    : columns.map(col => row.find(cell => cell.col === col) ?? null));
}

/**
 * Blocks as plain lines. The cells of a row are separated by tabs. Paragraphs in a cell go on
 * lines of their own, and the places that a merged cell covers are left empty.
 */
export function blockLines(blocks) {
  return blocks.flatMap(block => {
    if (typeof block === 'string') return [block];
    return linesOf(block).flatMap((line, i) => {
      const [first, ...others] = block.rows[i];
      if (first?.colSpan === block.widths.length && !others.length) return blockLines(first.blocks);
      const cells = line.map(cell => cell ? blockLines(cell.blocks) : []);
      const height = Math.max(...cells.map(lines => lines.length));
      return Array.from({ length:height }, (_, k) =>
        cells.map(lines => (lines[k] ?? '').replace(/\s+/g, ' ').trim()).join('\t').trimEnd()).filter(Boolean);
    });
  });
}

/** `inner` renders the blocks of a cell. */
export function tableHtml({ rows }, inner) {
  const span = (name, n) => n > 1 ? ` ${name}="${n}"` : '';
  return '<table>' + rows.map(row => '<tr>' + row.map(cell =>
    `<td${span('colspan', cell.colSpan)}${span('rowspan', cell.rowSpan)}>${inner(cell.blocks)}</td>`).join('') + '</tr>').join('') + '</table>';
}
export const tableCss = 'table{border-collapse:collapse;margin:.4em 0}' +
  'td{border:1px solid #999;padding:.3em .6em;vertical-align:top;word-break:keep-all;overflow-wrap:break-word}';

// White space is kept, so a line feed ends each paragraph.
const htmlOf = blocks => blocks.map((block, i) => typeof block !== 'string' ? tableHtml(block, htmlOf)
  : esc(block) + (i < blocks.length - 1 ? '\n' : '')).join('');

const literal = line => line.replace(/[!-/:-@[-^`{-~]/g, ch => '\\' + ch).replace(/_/g, '\\_');
// Markdown has no merged cells.
function markdownTable(table) {
  const lines = linesOf(table), width = Math.max(...lines.map(line => line.length));
  const text = cell => cell ? blockLines(cell.blocks).map(s => literal(s.replace(/\s+/g, ' ').trim())).filter(Boolean).join('<br>') : '';
  const rows = lines.map(line => '| ' + Array.from({ length:width }, (_, col) => text(line[col])).join(' | ') + ' |');
  rows.splice(1, 0, '|' + ' --- |'.repeat(width));
  return rows.join('\n');
}
function markdownOf(blocks) {
  const parts = [[]];
  (function add(list) {
    for (const block of list) {
      if (typeof block === 'string') parts.at(-1).push(literal(block));
      else {
        // A cell across the whole width with several lines is a frame around text, not a row.
        const { rows, widths } = block;
        const isFrame = row => row.length === 1 && row[0].colSpan === widths.length &&
          (widths.length === 1 || blockLines(row[0].blocks).filter(line => line.trim()).length > 1);
        let from = 0;
        const flush = to => { if (to > from) parts.push(markdownTable({ widths, rows:rows.slice(from, to) }), []); from = to + 1; };
        rows.forEach((row, i) => { if (isFrame(row)) { flush(i); add(row[0].blocks); } });
        flush(rows.length);
      }
    }
  })(blocks);
  return parts.map(part => typeof part === 'string' ? part : part.join('  \n'))
    .filter((part, i, all) => all.length === 1 || part.trim()).join('\n\n');
}

export async function exportText(base, pages, format) {
  const name = base + '.' + format;
  const content = pages.map(page => clean(typeof page === 'string' ? page.split('\n') : page));
  if (format === 'txt') return { name, text: content.map(page => blockLines(page).join('\n')).join('\n\n') + '\n' };
  if (format === 'html') {
    const body = content.map(page => '<section>' + htmlOf(page) + '</section>').join('\n');
    const css = 'body{max-width:47em;margin:3em auto;padding:0 1em;font:17px/1.75 system-ui}' +
      'section{white-space:pre-wrap;overflow-wrap:anywhere;overflow-x:auto}section+section{break-before:page;border-top:1px solid #ccc;margin-top:2em;padding-top:2em}' + tableCss;
    return { name, text: frameHtml({ title: base, css, body }) };
  }
  if (format === 'md') return { name, text: content.map(markdownOf).join('\n\n---\n\n') + '\n' };
  const D = await lib.docx();
  const wordOf = blocks => blocks.flatMap((block, i) => {
    if (typeof block === 'string') return [new D.Paragraph({ text: block })];
    const total = block.widths.reduce((sum, width) => sum + width, 0);
    const table = new D.Table({
      width: { size: 100, type: D.WidthType.PERCENTAGE },
      columnWidths: block.widths.map(width => Math.round(width / total * 9026)),
      rows: block.rows.map(row => new D.TableRow({ children: row.map(cell => new D.TableCell({
        columnSpan: cell.colSpan, rowSpan: cell.rowSpan, children: wordOf(cell.blocks),
      })) })),
    });
    // Word joins tables that touch, and needs a paragraph at the end of a cell.
    return typeof blocks[i + 1] === 'string' ? [table] : [table, new D.Paragraph({})];
  });
  const children = content.flatMap((page, i) => {
    if (!i) return wordOf(page);
    const [first, ...rest] = typeof page[0] === 'string' ? page : ['', ...page];
    return [new D.Paragraph({ text: first, pageBreakBefore: true }), ...wordOf(rest)];
  });
  const doc = new D.Document({ creator: 'Fileply', sections: [{ children }] });
  return { name, blob: await D.Packer.toBlob(doc) };
}
