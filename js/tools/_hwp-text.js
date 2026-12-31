// Text of a Hangul page in reading order. getPageText() in rhwp 0.9.1 leaves out tables,
// text boxes, notes and list numbers, so read what is laid out on the page.
//
// A page is a list of blocks. A string is one paragraph. A table is { rows, widths }, where a
// row holds the cells that start in it: { col, colSpan, rowSpan, blocks }.
import { uiText } from '../lang.js';
import { tick, UserError } from '../core/files.js';
import { blockLines } from './_text-export.js';

// Repeated on every page, so not part of the text.
const outside = new Set(['PageBg', 'MasterPage', 'Header', 'Footer']);

/** Distinct positions in order. Rounding moves an edge by less than a pixel. */
const edges = values => values.sort((a, b) => a - b).filter((v, i, all) => !i || v - all[i - 1] > 1);
const indexAt = (list, value) => list.filter(v => v <= value + 1).length - 1;

// Text beside an inline table comes without a line around it, and the lines of a caption
// follow their table or picture loosely. Group both.
function childrenOf(node) {
  const out = [];
  for (const child of node.children ?? []) {
    const last = out.at(-1);
    if (['TextRun', 'FnMarker', 'Form'].includes(child.type)) {
      if (last?.loose && Math.abs(last.bbox.y - child.bbox.y) < child.bbox.h / 2) last.children.push(child);
      else out.push({ type:'TextLine', loose:true, bbox:child.bbox, children:[child] });
    } else if (child.captionOwner) {
      const { paraIdx, controlIdx, controlKind } = child.captionOwner;
      const owner = [paraIdx, controlIdx, controlKind].join();
      const line = { ...child, captionOwner:null };
      if (last?.owner === owner) last.children.push(line);
      else out.push({ type:'Caption', owner, ofTable:controlKind === 'table', bbox:child.bbox, children:[line] });
    } else out.push(child);
  }
  return out;
}

export function pageBlocks(doc, page) {
  const tree = JSON.parse(doc.getPageRenderTree(page));
  // The layout lists the same runs in the same order, each with its place in the paragraph.
  const { runs } = JSON.parse(doc.getPageTextLayout(page));
  const nodes = [];
  (function collect(node) {
    if (node.type === 'TextRun') nodes.push(node);
    node.children?.forEach(collect);
  })(tree);
  const places = nodes.length === runs.length && new Map(nodes.map((node, i) => [node, runs[i]]));

  function formText({ bbox:{ x, y, w, h } }) {
    const form = JSON.parse(doc.getFormObjectAt(page, x + w / 2, y + h / 2));
    const mark = { CheckBox:'☐☑', RadioButton:'○●' }[form.formType]?.[form.value ? 1 : 0];
    // A caption writes & as && because a single one marks a shortcut key.
    return [mark, (form.caption || form.text)?.replaceAll('&&', '&')].filter(Boolean).join(' ');
  }

  // An empty input field shows its hint in red italics. Hangul does not print it.
  const isHint = run => run && run.charStart == null && run.italic && run.textColor === '#ff0000';

  function readLine(node) {
    const line = { text:'', raw:'', pi:node.pi };
    let lead = 0, edge = 0;
    for (const item of node.children ?? []) {
      const { x, w, h } = item.bbox;
      let text = '';
      if (item.type === 'TextRun') {
        const run = places && places.get(item);
        if (isHint(run)) continue;
        text = item.displayText ?? item.text;
        line.pi = item.pi;
        // List numbers have no place of their own.
        if (run?.charStart != null) {
          line.run = run;
          line.raw += item.text;
          line.from ??= run.charStart - lead;
          line.to = run.charStart + [...item.text].length;
        }
      } else {
        // A note mark, picture, equation or form field takes one place in the paragraph.
        if (line.from == null) lead++; else line.to++;
        if (item.type === 'Form') text = formText(item);
      }
      // List numbers and form fields stand apart without a space character.
      if (text && line.text && x - edge > h / 4 && !/\s$/.test(line.text) && !/^\s/.test(text)) line.text += ' ';
      line.text += text;
      edge = item.type === 'Form' ? 0 : x + w;
    }
    line.text = line.text.replace(/\n+$/, '');
    return line;
  }

  /** Whether a printed line goes on in the next one. If not, a line break or the paragraph ends it. */
  function wraps(line, next, adjacent) {
    if (line.pi !== next.pi || line.raw.endsWith('\n')) return false;
    if (!places || line.to === next.from) return true;
    // Places shift after a note or an inline object. The stored paragraph has a line feed at each break.
    const { run } = line;
    if (!adjacent || !run) return false;
    try {
      const stored = run.cellPath
        ? doc.getTextInCellByPath(run.secIdx, run.parentParaIdx, JSON.stringify(run.cellPath), 0, 1e6)
        : doc.getTextRange(run.secIdx, run.paraIdx, 0, 1e6);
      return stored.includes(line.raw.slice(-20) + next.raw.slice(0, 20));
    } catch { return false; }
  }

  function readTable(node) {
    const cells = (node.children ?? []).filter(child => child.type === 'Cell');
    if (!cells.length) return null;
    const tops = edges(cells.map(cell => cell.bbox.y)), lefts = edges(cells.map(cell => cell.bbox.x));
    const rows = tops.map(() => []);
    for (const cell of cells) {
      const { x, y, w, h } = cell.bbox;
      const row = indexAt(tops, y), col = indexAt(lefts, x);
      rows[row].push({
        col,
        colSpan:Math.max(1, indexAt(lefts, x + w - 2) - col + 1),
        rowSpan:Math.max(1, indexAt(tops, y + h - 2) - row + 1),
        blocks:finish(read(cell)),
      });
    }
    for (const row of rows) row.sort((a, b) => a.col - b.col);
    const end = Math.max(...cells.map(cell => cell.bbox.x + cell.bbox.w));
    return { rows, widths:lefts.map((left, i) => (lefts[i + 1] ?? end) - left) };
  }

  /** `open` is the paragraph being read. It can continue in the next column. */
  function read(node, open = {}) {
    const flow = [], drawn = [];
    let table;
    for (const child of childrenOf(node)) {
      const { x, y } = child.bbox;
      if (outside.has(child.type)) continue;
      if (child.type === 'TextLine') {
        const line = readLine(child);
        const adjacent = !flow.length || flow.at(-1) === open.block;
        if (open.block && wraps(open.line, line, adjacent)) open.block.text += line.text;
        else flow.push(open.block = { y, text:line.text });
        open.line = line;
      } else if (child.type === 'Table') {
        const content = readTable(child);
        if (content) flow.push(table = { y, table:content });
      } else if (child.type === 'Body' || child.type === 'Column') {
        flow.push(...read(child, open));
      } else {
        const blocks = read(child);
        if (child.ofTable && table) flow.splice(flow.indexOf(table) + (y > table.y ? 1 : 0), 0, ...blocks);
        else if (blocks.length) drawn.push({ x, y, blocks });
      }
    }
    // Drawing objects and notes are listed after the text. Put each where it starts on the page.
    const band = item => Math.round(item.y / 6);
    drawn.sort((a, b) => band(a) - band(b) || a.x - b.x);
    const out = [];
    for (const block of flow) {
      while (drawn[0]?.y <= block.y + 1) out.push(...drawn.shift().blocks);
      out.push(block);
    }
    return out.concat(...drawn.map(item => item.blocks));
  }

  const finish = blocks => blocks.map(block => block.table ?? block.text);
  const blocks = finish(read(tree));
  while (blocks.at(-1) === '') blocks.pop();
  return blocks;
}

/** Blocks of the chosen pages of an open file. */
export async function readPages(hw, idx, progress = () => {}) {
  const pages = [];
  for (const [k, i] of idx.entries()) {
    if (k % 10 === 0) {
      progress(k / idx.length, uiText`${k + 1} / ${idx.length}쪽 읽는 중`);
      await tick();
    }
    pages.push(pageBlocks(hw.doc, i));
  }
  if (!pages.some(page => blockLines(page).some(line => line.trim())))
    throw new UserError(uiText('선택한 쪽에서 글자를 찾지 못했습니다. 그림 문서는 PDF로 저장한 뒤 OCR을 이용하세요.'));
  return pages;
}
