// The text of a scanned or photographed page, for the tools that recognize it. Between the lines of a table, the engine sees no
// letters at all. So a page with a table is read without its lines, and cell by cell, as in the conversions of a scan. Every other
// page is read just as it is.
import { cloneCanvas, rotateCanvas } from '../core/image.js';
import { levelPage } from './_level-page.js';
import { blocksOf, linesIn, plainBlocks } from './_pdf-text.js';
import { tableLines } from './_ruled-grid.js';
import { readWords } from './_scan-reader.js';
import { itemsOf, takeRules } from './_scan-table.js';
import { blockLines } from './_text-export.js';
import { readUpright } from './_upright.js';

const SHEET = 595;     // points. The width of A4.

const free = (canvas) => { canvas.width = canvas.height = 0; };

/** Where a place is after its page was turned clockwise. `width` and `height` are those of the page before. */
const turned = ([x, y], turn, width, height) => (turn === 90 ? [height - y, x] : turn === 180 ? [width - x, height - y] : turn === 270 ? [y, width - x] : [x, y]);

/** The same for a line of a table. */
function turnedRule({ axis, pos, min, max }, turn, width, height) {
  const [a, b] = [min, max].map((end) => turned(axis ? [end, pos] : [pos, end], turn, width, height)), to = turn % 180 ? 1 - axis : axis;
  return { axis: to, pos: a[to], min: Math.min(a[1 - to], b[1 - to]), max: Math.max(a[1 - to], b[1 - to]) };
}

/** Whether the cells of tables are wider than high. */
function isWide(rules) {
  const [width, height] = [0, 1].map((axis) => {
    const at = rules.filter((rule) => rule.axis === axis).map(({ pos }) => pos).sort((a, b) => a - b), gaps = at.slice(1).map((pos, i) => pos - at[i]).filter((gap) => gap > 4).sort((a, b) => a - b);
    return gaps[gaps.length >> 1] ?? Infinity;
  });
  return width > height * 1.5;
}

/**
 * A drawn page laid flat and without the lines of its tables → { page, scale, rules, back, size, dense }, or null if it has no table.
 * On the `canvas`, which stays as it is, there are `scale` pixels for a point. On the new page, there can be others. The `rules` are
 * those lines, in points. `back` leads from a place there, in points, to the one on the canvas, in pixels. There, `dense` pixels are
 * as long as a point of the page.
 */
export function withoutRules(canvas, scale) {
  // A photo is often kept as a page of a few feet. Nobody prints letters on that, so it shows a sheet of paper.
  const size = [canvas.width, canvas.height], dense = Math.max(scale, Math.min(...size) / SHEET), level = levelPage(canvas, dense);
  if (!level) return null;
  const { page, segments: rules, tilt } = takeRules(level.page === canvas ? cloneCanvas(canvas) : level.page, level.scale, tableLines, level.lines);
  const cos = Math.cos(tilt), sin = Math.sin(tilt);
  if (rules.length) return { page, scale: level.scale, rules, back: (x, y) => level.back(x * cos - y * sin, x * sin + y * cos).map((at) => at * dense), size, dense };
  free(page);
  return null;
}

/**
 * Read such a page cell by cell, which uses it up. `look` gives what the engine reads on a canvas. For anything but the whole page,
 * it gets `true`, too. `likely` is the turn of the page before.
 * → { turn, blocks, place }. Turned clockwise by `turn` degrees, the page stands upright. The `blocks` are those of the flat page, in
 *   points, and `place` leads from there to the pixels of the canvas. Both are turned.
 */
export async function readCells({ page: lying, scale, rules, back, size }, look, likely) {
  const { page, data, turn } = await readUpright(async (turn) => ({ page: turn ? rotateCanvas(lying, turn) : lying }), look, likely, isWide(rules));
  try {
    const now = [page.width / scale, page.height / scale], before = turn % 180 ? [now[1], now[0]] : now;
    const words = await readWords(page, data, (sheet) => look(sheet, true));
    const blocks = await blocksOf(itemsOf(words, scale, true), rules.map((rule) => turnedRule(rule, turn, ...before)));
    return { turn, blocks, place: (x, y) => turned(back(...turned([x, y], (360 - turn) % 360, ...now)), turn, ...size) };
  } finally { free(page); }
}

/** The lines that the engine read on a page without a table. */
const linesOf = ({ lines }, scale) => (lines ?? []).map(({ bbox, words }) => {
  const height = (bbox.y1 - bbox.y0) / scale, y = bbox.y1 / scale - height * .2;      // about the baseline
  return { size: height * .82, words: (words ?? []).filter(({ text, confidence }) => text?.trim() && confidence >= 15).map(({ text, bbox: { x0, x1 } }) => ({ text: text.trim(), from: [x0 / scale, y], to: [x1 / scale, y] })) };
}).filter(({ words }) => words.length);

/**
 * Read a drawn page, which is used up by it. `scale`, `look` and `likely` are those from above.
 * → { text, turn, lines }. On the page turned by `turn`, in points from its top left, stand the `lines`:
 *   [{ size, words: [{ text, from, to, spaced }] }], with the two ends of the line below each word.
 */
export async function readPage(canvas, scale, look, likely) {
  const flat = withoutRules(canvas, scale);
  if (!flat) {
    const { page, data, turn } = await readUpright(async (turn) => ({ page: turn ? rotateCanvas(canvas, turn) : canvas }), look, likely);
    free(page);
    return { text: (data.text ?? '').trim(), turn, lines: linesOf(data, scale) };
  }
  free(canvas);
  const { turn, blocks, place } = await readCells(flat, look, likely), placeOf = (x, y) => place(x, y).map((at) => at / scale);
  // A table can begin with an empty cell, and so with a tab.
  const text = blockLines(plainBlocks(blocks, true).map((block) => (block.rows ? block : block.replace(/\s+/g, ' ').trim()))).join('\n').replace(/^\n+|\s+$/g, '');
  return { text, turn, lines: linesIn(blocks).map(({ items }) => ({
    size: items[0].size * flat.dense / scale,
    words: items.map(({ str, x, x1, y, spaced }) => ({ text: str, from: placeOf(x, y), to: placeOf(x1, y), spaced })),
  })) };
}
