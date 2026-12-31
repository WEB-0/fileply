// Pictures of a PDF page, cut out of the drawn page. A picture taken from the file itself could
// show what was cropped or covered in the document.
import { canvasBlob, renderPage } from '../core/pdf.js';
import { median, spanOf, wordsOf } from './_cv-text.js';

const DPI = 200;

/** Where the page draws pictures, and whether its text is only there for searching. */
async function placesOf(page, rotation) {
  const { OPS: O, Util } = window.pdfjsLib;
  const { fnArray, argsArray } = await page.getOperatorList();
  const view = page.getViewport({ scale: 1, rotation }), stack = [], places = [];
  let matrix = view.transform, shown = 0, hidden = 0, mode = 0;
  for (const [i, op] of fnArray.entries()) {
    const args = argsArray[i];
    if (op === O.save || op === O.paintFormXObjectBegin) {
      stack.push(matrix);
      if (op === O.paintFormXObjectBegin && args[0]) matrix = Util.transform(matrix, args[0]);
    } else if (op === O.beginAnnotation) {
      stack.push(matrix);
      matrix = Util.transform(Util.transform(view.transform, args[2]), args[3]);
    } else if ([O.restore, O.paintFormXObjectEnd, O.endAnnotation].includes(op)) matrix = stack.pop() ?? matrix;
    else if (op === O.transform) matrix = Util.transform(matrix, args);
    else if (op === O.setTextRenderingMode) mode = args[0];
    else if (op === O.showText) mode === 3 ? hidden++ : shown++;
    else if ([O.paintImageXObject, O.paintInlineImageXObject, O.paintImageMaskXObject].includes(op)) {
      const corners = [[0, 0], [1, 0], [0, 1], [1, 1]].map(point => Util.applyTransform(point, matrix));
      const xs = corners.map(([x]) => x), ys = corners.map(([, y]) => y);
      places.push({ x0: Math.max(0, Math.min(...xs)), x1: Math.min(view.width, Math.max(...xs)),
        y: Math.max(0, Math.min(...ys)), bottom: Math.min(view.height, Math.max(...ys)) });
    }
  }
  return { places, searchOnly: hidden > shown, width: view.width, height: view.height };
}

const covers = (place, { x, x1, y }) => y > place.y && y < place.bottom && x1 > place.x0 && x < place.x1;
const shared = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0));
const isIn = (place, { x0, x1 }) => (x0 + x1) / 2 > place.x && (x0 + x1) / 2 < place.x1;

/** Where ink stands in a strip of the drawn page → [{ x0, x1 }]. A line that runs through all of it is not a letter. */
function inkOf(context, scale, { x0, x1, y, bottom }) {
  const left = Math.max(0, Math.floor(x0 * scale)), top = Math.max(0, Math.floor(y * scale));
  const width = Math.max(1, Math.ceil(x1 * scale) - left), height = Math.max(1, Math.ceil(bottom * scale) - top);
  const { data } = context.getImageData(left, top, width, height), light = [];
  for (let i = 0; i < data.length; i += 4) light.push(data[i] + data[i + 1] + data[i + 2]);
  const paper = median(light), inked = light.map(value => Math.abs(value - paper) > 200);
  const rows = Array.from({ length: height }, (_, row) => row).filter(row => {
    let count = 0;
    for (let col = 0; col < width; col++) if (inked[row * width + col]) count++;
    return count < width * .6;
  });
  const runs = [];
  for (let col = 0, last = -2; col < width; col++) {
    const count = rows.filter(row => inked[row * width + col]).length;
    if (!count || count > rows.length * .95) continue;
    const at = { x0: (left + col) / scale, x1: (left + col + 1) / scale };
    if (last === col - 1) runs.at(-1).x1 = at.x1;
    else runs.push(at);
    last = col;
  }
  return runs;
}

/**
 * Where some letters of a page are pictures, while the rest are text. Windows prints the letters of a font that it cannot
 * embed as one picture for each line. It reaches over the words between them, and shows nothing there. A few dots or
 * brackets are not worth it: → [] unless there are several letters in several lines. If a line has no other letters, its
 * picture could be anything, so it only counts where there are more letters in such pictures than in the text.
 */
export async function letterPictures(doc, n, { items, rotation }) {
  const { places } = await placesOf(await doc.getPage(n), rotation), least = 2, heightOf = ({ y, bottom }) => bottom - y;
  const sum = (list, valueOf) => list.reduce((total, value) => total + valueOf(value), 0), widthOf = ({ x0, x1 }) => x1 - x0;
  const over = place => items.filter(({ angled, size, x, x1, y }) => !angled && covers(place, { x, x1, y }) && shared(place, { x0: x, x1 }) > size / 2 &&
    heightOf(place) > size * .8 && heightOf(place) < size * 2.5);
  const lines = places.map(place => ({ place, words: over(place).flatMap(wordsOf) })).filter(({ words }) => words.length);
  const alone = joined(places).filter(place => heightOf(place) > 5 && heightOf(place) < 40 && widthOf(place) > heightOf(place) * 1.2 && !items.some(item => covers(place, item)));
  if (lines.length < least && alone.length < 5) return [];
  const drawn = await renderPage(doc, n, { dpi: 150, rotation, omitText: true });
  try {
    const { scale } = drawn._pt, context = drawn.getContext('2d', { willReadFrequently: true });
    // The end of a coloured label is wider than a letter, and the line of a table is thinner.
    const inkIn = (place, size) => inkOf(context, scale, place).filter(run => widthOf(run) > size * .12 && widthOf(run) < size * 1.2);
    const found = lines.map(({ place, words }) => {
      const { size } = words[0], covered = words.map(({ x, x1 }) => ({ x0: x + size * .2, x1: x1 - size * .2 })).filter(({ x0, x1 }) => x1 > x0);
      const ink = inkIn(place, size), under = sum(ink, run => sum(covered, word => shared(run, word)));
      return { place, count: ink.length, wide: (sum(ink, widthOf) - under) / size, isClear: under < sum(covered, widthOf) * .1 };
    }).filter(({ wide, isClear }) => isClear && wide > .25);
    const isFilled = found.length >= least && sum(found, ({ count }) => count) >= 8 && sum(found, ({ wide }) => wide) >= found.length / 2;
    const whole = alone.map(place => ({ place, count: inkIn(place, heightOf(place) * .7).length })).filter(({ count }) => count >= 3);
    const isMost = whole.length >= 5 && sum(whole, ({ count }) => count) > sum(items, ({ str }) => str.replace(/\s/g, '').length);
    if (!isFilled && !isMost) return [];
    const highest = Math.max(...(isFilled ? found : whole).map(({ place }) => heightOf(place))) * 1.1;
    return places.filter(place => heightOf(place) < highest).map(place => ({ ...place, ink: inkOf(context, scale, place) }));
  } finally { drawn.width = drawn.height = 0; }
}

/**
 * Put letters that were read from pictures between those of the text. A word that is text is right as it is, so only
 * what stands beside it is taken over.
 */
export function fillIn(items, read, letters) {
  const out = items.flatMap(item => item.angled ? [item] : wordsOf(item)), words = out.filter(item => !item.angled);
  // The text tells the size of the running text exactly, unless it is only a title above letters that are all pictures.
  const usual = median(read.flatMap(({ size, str }) => Array(str.length).fill(size))), off = ({ size }) => Math.abs(size - usual);
  const [near] = [...words].sort((a, b) => off(a) - off(b)), body = near && off(near) < usual * .3 ? near.size : usual;
  const rowAt = (y, size) => {
    const row = words.filter(word => Math.abs(word.y - y) < Math.min(word.size, size) * .5).sort((a, b) => a.x - b.x);
    // The lines of the next cell can stand between those of this one.
    const least = Math.min(...row.map(word => Math.abs(word.y - y)));
    return row.filter(word => Math.abs(word.y - y) < least + size * .2);
  };
  const inkOver = ({ x, x1, y, size }) => letters.filter(place => covers(place, { x, x1, y: y - size * .2 })).flatMap(place => place.ink);
  for (const { str, x, x1, y, size, spaced } of read) {
    if (!letters.some(place => covers(place, { x, x1, y: y - size * .2 }))) continue;
    const row = rowAt(y, size), parts = [], misread = [];
    let rest = str, from = x;
    for (const word of row) if (!word.read && word.x1 > x && word.x < x1) {
      const at = rest.indexOf(word.str);
      if (at < 0) { misread.push(word); continue; }
      parts.push({ str: rest.slice(0, at), x: from, x1: word.x });
      rest = rest.slice(at + word.str.length);
      from = word.x1;
    }
    parts.push({ str: rest, x: from, x1, spaced });
    const drawn = inkOver({ x, x1, y, size });
    for (const part of parts) {
      const unit = Math.max(0, part.x1 - part.x) / Math.max(1, spanOf(part.str)), others = misread.filter(word => word.x1 > part.x && word.x < part.x1);
      let next = part.x;
      const placed = [...part.str].map(c => ({ c, x0: next, x1: next += spanOf(c) * unit }));
      // Letters that stand where the text has another word were read wrong. Those on both sides of it are right.
      const wrong = others.map(word => placed.filter(letter => isIn(word, letter)));
      for (let i = 0; i <= others.length; i++) {
        const room = { x: others[i - 1]?.x1 ?? -Infinity, x1: others[i]?.x ?? Infinity }, kept = placed.filter(letter => isIn(room, letter));
        // The places of the letters are not exact. What is drawn in a room without one is the letter beside it, if that fits.
        const beside = wrong[i - 1]?.at(-1) ?? wrong[i]?.[0], ink = drawn.filter(run => isIn(room, run) && isIn(part, run)).reduce((sum, run) => sum + run.x1 - run.x0, 0);
        if (!kept.length && beside && ink > (spanOf(beside.c) < .5 ? 0 : size * .2)) kept.push(beside);
        if (!kept.length) continue;
        const start = kept[0].x0, before = row.filter(word => word.x <= start).at(-1), host = before ?? row[0];
        const added = { ...host, str: kept.map(({ c }) => c).join(''), x: start, x1: Math.max(kept.at(-1).x1, start + 1), read: true, spaced: i < others.length ? undefined : part.spaced,
          trail: undefined, joined: undefined, y: host?.y ?? y, size: host?.size ?? (Math.abs(size - body) < body * .3 ? body : size) };
        const above = host ?? words.filter(word => word.y < y).sort((a, b) => b.y - a.y || b.x - a.x)[0];
        out.splice(out.indexOf(above) + (before || !host ? 1 : 0), 0, added);
        words.push(added);
        row.push(added);
        row.sort((a, b) => a.x - b.x);
      }
    }
  }
  // The engine is not exact about where a letter stands, and only the width of a gap tells whether a space belongs there.
  for (const first of words) if (first.read) {
    const row = rowAt(first.y, first.size), at = row.indexOf(first), before = row[at - 1];
    if (before?.read) continue;
    let end = at;
    while (row[end + 1]?.read) end++;
    const last = row[end], after = row[end + 1], ink = inkOver({ ...first, x1: last.x1 })
      .filter(run => run.x0 > (before?.x1 ?? first.x - first.size) - first.size * .1 && run.x1 < (after?.x ?? last.x1 + last.size) + last.size * .1);
    if (!ink.length) continue;
    first.x = Math.min(first.x1 - 1, ...ink.map(({ x0 }) => x0));
    last.x1 = Math.max(last.x + 1, ...ink.map(({ x1 }) => x1));
    last.spaced = undefined;
  }
  return out;
}

/** Pictures that touch belong together, like the strips into which some programs cut one. */
function joined(places) {
  const out = [];
  for (let place of places) {
    for (let i = 0; i < out.length;) {
      const other = out[i];
      if (other.x0 > place.x1 + 1 || other.x1 < place.x0 - 1 || other.y > place.bottom + 1 || other.bottom < place.y - 1) { i++; continue; }
      place = { x0: Math.min(place.x0, other.x0), x1: Math.max(place.x1, other.x1), y: Math.min(place.y, other.y), bottom: Math.max(place.bottom, other.bottom) };
      out.splice(i, 1);
      i = 0;
    }
    out.push(place);
  }
  return out;
}

/** One colour, or a shade without a shape in it, is an ornament. So is a bar with a shadow around it. */
function isPlain(canvas, whole) {
  const inset = whole ? 0 : .15, x = Math.floor(canvas.width * inset), y = Math.floor(canvas.height * inset);
  const width = canvas.width - 2 * x, height = canvas.height - 2 * y, { data } = canvas.getContext('2d').getImageData(x, y, width, height);
  const low = [255, 255, 255], high = [0, 0, 0];
  const step = Math.max(1, Math.floor(width * height / 20000)) * 4;
  for (let i = 0; i < data.length; i += step) for (let c = 0; c < 3; c++) {
    low[c] = Math.min(low[c], data[i + c]);
    high[c] = Math.max(high[c], data[i + c]);
  }
  return high.every((value, c) => value - low[c] < 24);
}

/**
 * → [{ x0, x1, y, bottom, whole, type, data }] in points of the upright page. `whole` fills the page.
 * A scan with a layer of text for searching is that text already, so it brings no picture. `letters` were read.
 */
export async function pagePictures(doc, n, rotation, letters = []) {
  const page = await doc.getPage(n);
  const { places, searchOnly, width, height } = await placesOf(page, rotation);
  const wanted = joined(places.filter(place => !letters.some(({ x0, y }) => x0 === place.x0 && y === place.y)))
    .map(place => ({ ...place, whole: (place.x1 - place.x0) * (place.bottom - place.y) > width * height * .8 }))
    .filter(place => place.x1 - place.x0 >= 12 && place.bottom - place.y >= 12 && !(place.whole && searchOnly));
  if (!wanted.length) return [];
  const drawn = await renderPage(doc, n, { dpi: DPI, rotation, omitText: true });
  const cut = document.createElement('canvas'), scale = drawn._pt.scale, out = [];
  try {
    for (const place of wanted) {
      const x = Math.floor(place.x0 * scale), y = Math.floor(place.y * scale);
      cut.width = Math.max(1, Math.min(drawn.width, Math.ceil(place.x1 * scale)) - x);
      cut.height = Math.max(1, Math.min(drawn.height, Math.ceil(place.bottom * scale)) - y);
      cut.getContext('2d').drawImage(drawn, -x, -y);
      if (isPlain(cut, place.whole)) continue;
      const [png, jpg] = await Promise.all([canvasBlob(cut, 'image/png'), canvasBlob(cut, 'image/jpeg', .9)]);
      // Drawings stay sharp as PNG. For a photo that would be several times as large.
      const isDrawing = png.size < jpg.size * 1.5;
      out.push({ ...place, type: isDrawing ? 'png' : 'jpg', data: await (isDrawing ? png : jpg).arrayBuffer() });
    }
  } finally { drawn.width = drawn.height = cut.width = cut.height = 0; }
  return out;
}
