// Exact places of the characters in a PDF.js text run.
// A run only comes with one total width. Splitting it by estimated letter
// widths leaves the first or last digits outside a box, so follow the text
// operators of the page and read where each glyph is painted.

const same = [1, 0, 0, 1, 0, 0];

/**
 * Every painted glyph in page space, in painting order.
 * → [{ text, pen, from, to, scan }]  from–to is the advance on the baseline and
 * pen is where the text layer starts a run that begins with this glyph. scan
 * marks invisible text, which an OCR lays over the picture of a page.
 * lib = window.pdfjsLib
 * Form fields and text boxes follow the page content and are not part of it. With
 * notes, a Map, their glyphs are put there by the id of each.
 */
export async function paintedGlyphs(page, { OPS, Util }, notes) {
  const { fnArray, argsArray } = await page.getOperatorList();
  const fontOf = (fn, args) => fn === OPS.setFont ? args
    : fn === OPS.setGState ? args[0].find(([key]) => key === 'Font')?.[1] : null;
  const names = new Set();
  fnArray.forEach((fn, i) => { const font = fontOf(fn, argsArray[i]); if (font) names.add(font[0]); });
  // Fonts arrive on their own and may still be loading at this point.
  const fonts = new Map(await Promise.all(Array.from(names, async name =>
    [name, await new Promise(done => page.commonObjs.get(name, done))])));

  const ofPage = [], stack = [], initial = { page: same, text: same, x: 0, y: 0, lineX: 0, lineY: 0, lag: 0,
    font: {}, size: 0, scale: 1, chars: 0, words: 0, leading: 0, rise: 0, scan: false };
  let glyphs = ofPage, s = { ...initial };
  const save = () => { stack.push(s); s = { ...s }; };
  const move = (x, y) => { s.x = s.lineX += x; s.y = s.lineY += y; s.lag = 0; };
  const start = matrix => { s.text = matrix; s.lineX = s.lineY = 0; move(0, 0); };

  function show(list) {
    const { font, size, scale } = s, em = size * (font.fontMatrix?.[0] || 0.001);
    const matrix = Util.transform(s.page, s.text);
    const at = (x, y) => Util.applyTransform([x, y], matrix);
    let last = null;
    for (const g of list) {
      if (typeof g === 'number') {
        if (font.vertical) s.y -= g * size / 1000;
        else s.x -= g * size / 1000 * scale;
        continue;
      }
      // step: how far the painter moves. layer: how far the text layer moves,
      // which treats spaces, marks and vertical fonts in its own way.
      const [, space, mark, format] = /^(\s)|(\p{Mn})|(\p{Cf})$/u.exec(g.unicode) || [];
      const gap = s.chars + (g.isSpace ? s.words : 0), spread = s.chars + (space ? s.words : 0);
      const wide = g.width * em * scale;
      let left = s.x, y = s.y + s.rise, right = left + wide, step, layer;
      const pen = font.vertical ? at(s.x, y + s.lag) : at(s.x + s.lag, y);
      if (font.vertical) {
        // Cover the full column. Narrow glyphs are not always centered in it.
        const [down, , top] = g.vmetric || font.defaultVMetrics || [-1000, 0, 880];
        left -= 500 * em * scale;
        right = left + 1000 * em * scale;
        y -= top * em;
        step = down * em + gap;
        layer = (mark ? 0 : (g.vmetric ? down : -g.width) * em) - spread;
        s.y += step;
      } else {
        step = wide + gap * scale;
        layer = (mark ? 0 : wide) + spread * scale;
        s.x += step;
      }
      s.lag += (format ? 0 : layer) - step;
      if (format) continue;
      // Some OCR layers stretch a word together with the space that follows it.
      if (space) { if (s.scan && last) last.to = at(right, y); }
      else glyphs.push(last = { text: g.unicode, pen, from: at(left, y), to: at(right, y), scan: s.scan });
    }
  }

  for (let i = 0; i < fnArray.length; i++) {
    const fn = fnArray[i], args = argsArray[i], font = fontOf(fn, args);
    if (fn === OPS.beginAnnotation) {
      if (!notes) break;
      const [id, , transform, matrix] = args;
      stack.length = 0;
      s = { ...initial, page: Util.transform(transform, matrix) };
      notes.set(id, glyphs = []);
    } else if (font) { s.font = fonts.get(font[0]) || {}; s.size = font[1]; }
    else if (fn === OPS.showText) show(args[0]);
    else if (fn === OPS.save || fn === OPS.beginGroup) save();
    else if (fn === OPS.restore || fn === OPS.endGroup || fn === OPS.paintFormXObjectEnd) s = stack.pop() || s;
    else if (fn === OPS.transform) s.page = Util.transform(s.page, args);
    else if (fn === OPS.paintFormXObjectBegin) { save(); if (args[0]) s.page = Util.transform(s.page, args[0]); }
    else if (fn === OPS.beginText) start(same);
    else if (fn === OPS.setTextMatrix) start(args);
    else if (fn === OPS.moveText) move(args[0], args[1]);
    else if (fn === OPS.setLeadingMoveText) { s.leading = args[1]; move(args[0], args[1]); }
    else if (fn === OPS.setLeading) s.leading = -args[0];
    else if (fn === OPS.nextLine) move(0, s.leading);
    else if (fn === OPS.setCharSpacing) s.chars = args[0];
    else if (fn === OPS.setWordSpacing) s.words = args[0];
    else if (fn === OPS.setHScale) s.scale = args[0] / 100;
    else if (fn === OPS.setTextRise) s.rise = args[0];
    else if (fn === OPS.setTextRenderingMode) s.scan = args[0] === 3;
  }
  return ofPage;
}

// The glyph behind each character of str when it is painted from glyph k on.
function follow(str, glyphs, k) {
  const cells = [];
  while (cells.length < str.length) {
    if (/\s/.test(str[cells.length])) { cells.push(null); continue; }
    const g = glyphs[k++];
    // The text layer spells out ligatures and some compatibility characters.
    const text = g && [g.text, g.text.normalize('NFKC')].find(v => v && str.startsWith(v, cells.length));
    if (!text) return null;
    for (let i = 0; i < text.length; i++) cells.push(g);
  }
  return cells;
}

/**
 * Corners around characters first–last of a text run, in page space, with a
 * small margin. When the glyphs of the run cannot be told for certain, the
 * corners cover the whole run instead of a guess.
 */
export function runCorners(run, first, last, glyphs, vertical = false) {
  const [a, b, c, d, x, y] = run.transform;
  const len = Math.hypot(a, b) || 1, tall = Math.hypot(c, d) || 1;
  const size = (vertical ? run.width : run.height) || len;
  const flip = a * d < b * c ? -1 : 1;
  const along = [a / len, b / len], across = [-b / len * flip, a / len * flip], up = [c / tall, d / tall];

  let left = Infinity, right = -Infinity, low = Infinity, high = -Infinity;
  // Accumulate bounds without spreading an entire OCR word into one call.
  function include([px, py]) {
    const dx = px - x, dy = py - y;
    const p = dx * along[0] + dy * along[1], q = dx * across[0] + dy * across[1];
    left = Math.min(left, p); right = Math.max(right, p);
    low = Math.min(low, q); high = Math.max(high, q);
  }

  let near = Infinity;
  for (let k = 0; k < glyphs.length; k++) {
    const far = Math.hypot(glyphs[k].pen[0] - x, glyphs[k].pen[1] - y);
    if (!(far < size / 4) || far > near) continue;
    const cells = follow(run.str, glyphs, k);
    if (!cells) continue;
    // The same text can be painted over an OCR layer with a different width
    // or spacing. Cover every equally close match regardless of paint order.
    if (far < near) {
      near = far;
      left = low = Infinity; right = high = -Infinity;
    }
    let start = first, end = last;
    // An OCR layer fits whole words to the picture. Letters inside are only near.
    if (cells.slice(start, end + 1).some(g => g?.scan)) {
      while (cells[start - 1]) start--;
      while (cells[end + 1]) end++;
    }
    for (let i = start; i <= end; i++) {
      const g = cells[i];
      if (g) { include(g.from); include(g.to); }
    }
  }
  if (left === Infinity) {
    [left, right] = vertical ? [-size / 2, size / 2] : [0, run.width || size * run.str.length];
    // Baselines of a vertical run start 0.88 em below its origin.
    [low, high] = vertical ? [size * 0.12 - run.height, size * -0.88] : [0, 0];
  }
  const pad = size * 0.12;
  return [[left - pad, low, -0.28], [right + pad, low, -0.28], [left - pad, high, 0.98], [right + pad, high, 0.98]]
    .map(([p, q, e]) => [0, 1].map(i => run.transform[4 + i] + along[i] * p + across[i] * q + up[i] * e * size));
}
