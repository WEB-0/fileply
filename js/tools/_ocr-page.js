// The text of a scanned or photographed page, for the tools that recognize it. Between the lines of a table, the engine sees no
// letters at all. So a page with a table is read without its lines, and cell by cell, as in the conversions of a scan. Every other
// page is read just as it is, but for the color of its boxes.
import { rotateCanvas } from '../core/image.js';
import { blocksOf, linesIn, plainBlocks } from './_pdf-text.js';
import { readFlat, withoutFills, withoutRules } from './_scan-table.js';
import { blockLines } from './_text-export.js';
import { readUpright } from './_upright.js';

const free = (canvas) => { canvas.width = canvas.height = 0; };

/**
 * Read a page that withoutRules gave cell by cell, which uses it up → { turn, blocks, place }. Turned clockwise by `turn` degrees, it
 * stands upright. The `blocks` are those of the flat page, in points, and `place` leads from there to the pixels of the canvas.
 * Both are turned.
 */
export async function readCells(flat, look, likely) {
  const { turn, items, rules, place } = await readFlat(flat, look, likely);
  return { turn, blocks: await blocksOf(items, rules), place };
}

/** The lines that the engine read on a page without a table. */
const linesOf = ({ lines }, scale) => (lines ?? []).map(({ bbox, words }) => {
  const height = (bbox.y1 - bbox.y0) / scale, y = bbox.y1 / scale - height * .2;      // about the baseline
  return { size: height * .82, words: (words ?? []).filter(({ text, confidence }) => text?.trim() && confidence >= 15).map(({ text, bbox: { x0, x1 } }) => ({ text: text.trim(), from: [x0 / scale, y], to: [x1 / scale, y] })) };
}).filter(({ words }) => words.length);

/**
 * Read a drawn page, which is used up by it. There are `scale` pixels for a point. `look` gives what the engine reads on a canvas, and
 * gets `true`, too, for anything but the whole page. `likely` is the turn of the page before.
 * → { text, turn, lines }. On the page turned by `turn`, in points from its top left, stand the `lines`:
 *   [{ size, words: [{ text, from, to, spaced }] }], with the two ends of the line below each word.
 */
export async function readPage(canvas, scale, look, likely) {
  const flat = withoutRules(canvas, scale);
  if (!flat) {
    const plain = withoutFills(canvas, scale);
    if (plain !== canvas) free(canvas);
    const { page, data, turn } = await readUpright(async (turn) => ({ page: turn ? rotateCanvas(plain, turn) : plain }), look, likely);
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
