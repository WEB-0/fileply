import { isolate } from './_ppt-objects.js';
import { isBold, median, pageItems, widthIn, wordsOf } from './_cv-text.js';
import { letterPictures } from './_pdf-pictures.js';
import { renderPage } from '../core/pdf.js';

/** Text that is hidden, blended with what lies below it, or in a layer that can be switched off. */
export function hasUnsafeText({ fnArray, argsArray }, OPS) {
  const stack = [];
  let groups = 0,
    masked = false;
  return fnArray.some((op, i) => {
    const args = argsArray[i];
    if (op === OPS.beginGroup) groups++;
    else if (op === OPS.endGroup) groups--;
    else if (op === OPS.save) stack.push(masked);
    else if (op === OPS.restore) masked = stack.pop() ?? false;
    else if (op === OPS.setGState) for (const [key, value] of args[0]) if (key === 'SMask') masked = !!value;
    return (
      (op === OPS.showText && (groups > 0 || masked)) ||
      // Mode 2 also draws the outline of the letters. Hangul makes them bold that way.
      (op === OPS.setTextRenderingMode && args[0] !== 0 && args[0] !== 2) ||
      (op === OPS.beginMarkedContentProps && args?.[0] === 'OC')
    );
  });
}

// The fonts of a slide, and how far a line of each reaches above and below its baseline, as a share of its size.
const HANGUL = { face: 'Malgun Gothic', up: 1.088, down: 0.242 },
  LATIN = { face: 'Arial', up: 0.905, down: 0.212 };

/** How wide a text is in one of these fonts, as a share of its size. */
let pen;
function widthOnSlide(str, bold) {
  pen ??= document.createElement('canvas').getContext('2d');
  pen.font = (bold ? 'bold ' : '') + '100px Arial, Helvetica, sans-serif';
  return [...str].reduce((sum, c) => sum + (/[\u1100-\u11FF\u2190-\uFFEF]/.test(c) ? 0.92 : pen.measureText(c).width / 100), 0);
}

// Keep the entire page as an image when the canvas and text layer disagree. → { pictured } if some of its letters are
// pictures, because the other ones would cover them in another font. These are the words that are text.
// Suppression applies only to this private second render, never to other canvases.
export async function editableLayer(doc, n, original, box, objects = true) {
  if (original.width * original.height > 14000000) return null;
  const page = await doc.getPage(n);
  const { items, width, rotation } = await pageItems(page);
  if (
    (!items.length && !objects) ||
    items.length > 900 ||
    items.some((i) => i.unsupported || i.advance <= 0)
  )
    return null;
  if (items.length && (await letterPictures(doc, n, { items, rotation })).length) return { pictured: items.flatMap(wordsOf), rotation };
  const ops = await page.getOperatorList();
  if (hasUnsafeText(ops, window.pdfjsLib.OPS)) return null;

  const scale = original._pt.scale;
  const bg = await renderPage(doc, n, { scale, omitText: true });
  try {
    // Fields and boxes on top of the page keep what was typed into them.
    for (const { subtype, hidden, noView, rect } of await page.getAnnotations()) {
      if (hidden || noView || !['Widget', 'FreeText', 'Stamp'].includes(subtype)) continue;
      const [ax, ay, bx, by] = page.getViewport({ scale }).convertToViewportRectangle(rect).map(Math.round);
      const area = [Math.min(ax, bx), Math.min(ay, by), Math.abs(ax - bx), Math.abs(ay - by)];
      if (area[2] && area[3]) bg.getContext('2d').drawImage(original, ...area, ...area);
    }
    const inch = box.w / width,
      written = [],
      text = [];
    // Hangul and the digits beside it stand on one line, so they need one font.
    const { face, up, down } = items.some(({ str }) => /[가-힣]/.test(str)) ? HANGUL : LATIN;
    let budget = 24000000,
      drawn = 0;
    for (const item of items) {
      const { str, origin, angle, size, advance } = item;
      const cos = Math.cos(angle),
        sin = Math.sin(angle);
      const position = (u, v) => [origin[0] + u * cos - v * sin, origin[1] + u * sin + v * cos];
      const corners = [
        position(0, -size),
        position(advance, -size),
        position(0, size * 0.2),
        position(advance, size * 0.2),
      ];
      const xx = corners.map(([x]) => x * scale),
        yy = corners.map(([, y]) => y * scale);
      const left = Math.max(0, Math.floor(Math.min(...xx))),
        right = Math.min(bg.width, Math.ceil(Math.max(...xx)));
      const top = Math.max(0, Math.floor(Math.min(...yy))),
        bottom = Math.min(bg.height, Math.ceil(Math.max(...yy)));
      const w = right - left,
        h = bottom - top;
      if (w <= 0 || h <= 0 || (budget -= w * h) < 0) return null;
      // Letters across the edge of the page would reach out of the slide, and a sign without a code of its own means
      // nothing in another font. Both stay pictures.
      const room = size * scale * 0.25;
      if (
        Math.min(...xx, ...yy) < -room ||
        Math.max(...xx) > bg.width + room ||
        Math.max(...yy) > bg.height + room ||
        /[\uFFFD\uE000-\uF8FF]/.test(str)
      ) {
        bg.getContext('2d').drawImage(original, left, top, w, h, left, top, w, h);
        drawn += str.length;
        continue;
      }
      const pixels = (c) => c.getContext('2d').getImageData(left, top, w, h).data;
      const a = pixels(original),
        b = pixels(bg);
      let peak = 0,
        color,
        count = 0;
      for (let i = 0; i < a.length; i += 4) {
        const diff = Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
        if (diff > 30) count++;
        if (diff > peak) {
          peak = diff;
          color = Array.from(a.subarray(i, i + 3), (v) => v.toString(16).padStart(2, '0')).join('');
        }
      }
      // A letter that is drawn as a picture, such as a coloured check mark, stays in the background.
      if (!count) {
        drawn += str.length;
        continue;
      }
      // Hardly any trace of the letters: most of them are hidden. A full stop or a dot has no more to show.
      if (/[\p{L}\p{N}]/u.test(str) && count < advance * size * scale * scale * 0.014) return null;
      written.push(item);
      // PPT rotates about the shape centre, PDF about the first baseline point.
      const [cx, cy] = position(advance / 2, ((down - up) / 2) * size);
      const letters = [...str].length,
        high = (up + down) * size,
        bold = isBold(page, item);
      text.push([
        str,
        {
          x: box.x + (cx - advance / 2) * inch,
          y: box.y + (cy - high / 2) * inch,
          w: advance * inch,
          h: high * inch,
          rotate: ((angle * 180) / Math.PI + 360) % 360,
          fontSize: size * inch * 72,
          fontFace: face,
          bold,
          // The letters of another font are wider or narrower. Together they take the place that the text had.
          charSpacing: letters > 1 ? Math.max(-0.2 * size, (advance - widthOnSlide(str, bold) * size) / (letters - 1)) * inch * 72 : 0,
          color,
          margin: 0,
          wrap: false,
          valign: 'top',
          align: 'left',
          fit: 'shrink',
        },
      ]);
    }
    if (drawn > written.reduce((sum, { str }) => sum + str.length, 0) / 4) return null;
    const result = objects ? await isolate(page, ops, written, text, bg, box, inch) : { text };
    if (!text.length && !result.parts?.length) return null;
    return { ...result, data: bg.toDataURL('image/jpeg', 0.92) };
  } finally {
    bg.width = bg.height = 0;
  }
}

/** The engine misreads some words. If the page holds one of them as text too, that is what stands there. */
function corrected({ str, x, x1 }, words) {
  if (words.some((word) => str.includes(word.str))) return str;
  const [whole] = words.filter((word) => Math.abs(word.x - x) + Math.abs(word.x1 - x1) < word.size * 0.6);
  if (whole) return whole.str;
  for (const { str: word } of words)
    for (let at = 0; at + word.length <= str.length; at++) {
      const wrong = [...str.slice(at, at + word.length)].filter((c, i) => c !== word[i]);
      // A digit beside a word is one of the letters that are pictures.
      if (wrong.length <= word.length / 2 && !wrong.some((c) => /\d/.test(c))) return str.slice(0, at) + word + str.slice(at + word.length);
    }
  return str;
}

/**
 * The engine draws its boxes too close or too wide. Fit one to the letters, until only paper lies around it.
 * → { area, paper, ink }, or null if a line or another word is too near, or if there is no writing on even paper.
 */
function clearBox(ctx, { x0, y0, x1, y1 }) {
  const w = x1 - x0,
    h = y1 - y0,
    room = Math.max(3, Math.round(h * 0.4)) + 2;
  const width = w + room * 2,
    height = h + room * 2;
  const { data } = ctx.getImageData(x0 - room, y0 - room, width, height);
  const at = (x, y) => data.subarray((y * width + x) * 4, (y * width + x) * 4 + 3);
  const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  // Its frame, one pixel away: left, top, right and bottom.
  const edge = [room - 2, room - 2, room + w + 1, room + h + 1];
  const side = (i, p) => (i % 2 ? range(edge[0], edge[2]).map((x) => at(x, p)) : range(edge[1], edge[3]).map((y) => at(p, y)));
  const frame = () => edge.flatMap((p, i) => side(i, p));
  const paperOf = (colors) => [0, 1, 2].map((i) => median(colors.map((color) => color[i])));
  let paper = paperOf(frame());
  // Paper is not quite even. Letters stand out from it.
  const far = (color) => Math.max(...paper.map((c, i) => Math.abs(color[i] - c))),
    isInk = (color) => far(color) > 45;
  for (const [i, step] of [1, 1, -1, -1].entries()) for (let k = i % 2 ? h : w; k > 2 && !side(i, edge[i] + step * 2).some(isInk); k--) edge[i] += step;
  for (;;) {
    if (edge[0] < 0 || edge[1] < 0 || edge[2] >= width || edge[3] >= height) return null;
    paper = paperOf(frame());
    const inked = edge.map((p, i) => side(i, p).map(isInk));
    if (inked.some((line) => line.every(Boolean))) return null;
    const cut = [0, 1, 2, 3].filter((i) => inked[i].includes(true));
    if (!cut.length) break;
    for (const i of cut) edge[i] += i < 2 ? -1 : 1;
  }
  // On a photo the patch of one colour would show.
  const around = frame();
  if (around.reduce((sum, color) => sum + far(color), 0) > around.length * 12) return null;
  const [left, top, right, bottom] = edge.map((p, i) => p + (i < 2 ? 1 : -1));
  const inside = range(top, bottom).flatMap((y) => range(left, right).map((x) => ({ color: at(x, y), far: far(at(x, y)) })));
  const ink = inside.reduce((a, b) => (b.far > a.far ? b : a)),
    share = inside.filter((pixel) => pixel.far > ink.far / 2).length / inside.length;
  if (ink.far < 90 || share < 0.025 || share > 0.72) return null;
  return {
    area: [x0 - room + left, y0 - room + top, right - left + 1, bottom - top + 1],
    paper: `rgb(${paper.map(Math.round)})`,
    ink: [...ink.color].map((c) => c.toString(16).padStart(2, '0')).join(''),
  };
}

/**
 * Text boxes for the words that scanTable read from the picture of a page. Signs, unsure words, and those on a photo or
 * another uneven background stay in it. `known` are the words that the page holds as text.
 */
export function scannedLayer(canvas, box, { items, tilt }, known = []) {
  const inch = box.w / canvas.width,
    { scale } = canvas._pt;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const text = [],
    masks = [];
  let remaining = 10000000;
  for (const item of items) {
    // The page was set straight before it was read. And a box can reach into the line above or below it.
    const [dx, dy] = [-tilt * item.y, tilt * (item.x + item.x1) * 0.5];
    const [x0, y0, x1, y1] = [item.x + dx, Math.max(item.top, item.y - item.size * 1.05) + dy, item.x1 + dx, Math.min(item.bottom, item.y + item.size * 0.35) + dy].map((value) => Math.round(value * scale));
    const beside = known.filter((word) => Math.abs(word.y - item.y) < word.size / 2 && Math.min(word.x1, item.x1) - Math.max(word.x, item.x) > (word.x1 - word.x) / 2);
    const str = corrected(item, beside),
      isKnown = beside.some((word) => str.includes(word.str) && word.str.length >= str.length / 2);
    const w = x1 - x0,
      h = y1 - y0;
    if (
      !(item.confidence >= 75 || isKnown) ||
      !/[\p{L}\p{N}]/u.test(str) ||
      h < 6 ||
      w < 3 ||
      x0 < 2 ||
      y0 < 2 ||
      x1 + 2 > canvas.width ||
      y1 + 2 > canvas.height ||
      text.length >= 850
    )
      continue;
    remaining -= (w + 4) * (h + 4);
    if (remaining < 0) break;
    const clear = clearBox(ctx, { x0, y0, x1, y1 });
    if (!clear) continue;
    masks.push(clear);
    // All words of a line are as large as the line, unless their letters would not fit into the place.
    const isHangul = /[가-힣]/.test(str),
      line = item.size * scale,
      wide = clear.area[2] - 2;
    const size = Math.min(line * (isHangul ? 1.06 : 1.21), str.length > 1 ? (wide + line * 0.1) / widthIn(str, 1) : Infinity);
    text.push([
      str,
      {
        x: box.x + (clear.area[0] + 1) * inch,
        y: box.y + (isHangul ? (item.y + dy) * scale - line * 1.17 : y0 - size * 0.17) * inch,
        w: wide * inch,
        h: size * 1.4 * inch,
        fontSize: 72 * size * inch,
        fontFace: isHangul ? 'Malgun Gothic' : 'Arial',
        color: clear.ink,
        align: 'left',
        margin: 0,
        wrap: false,
        fit: 'shrink',
        valign: 'top',
      },
    ]);
  }
  if (!text.length) return null;
  for (const { area, paper } of masks) {
    ctx.fillStyle = paper;
    ctx.fillRect(...area);
  }
  return { text, data: canvas.toDataURL('image/jpeg', 0.93), recognized: true };
}
