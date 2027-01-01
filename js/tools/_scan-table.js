// Letters and table lines of scanned pages.
import { renderPage } from '../core/pdf.js';
import { uiText } from '../lang.js';
import { readUpright } from './_upright.js';

const LONG = 60;       // points. A shorter line can be the stroke of a large letter.
const THICK = 4;       // points. What is thicker is no line.
const DARK = 505;      // red, green and blue together. White is 765.
const CLEAR = 60;      // A thin line below a gray heading is hardly darker than it, and a scan is not even.

const free = (canvas) => { canvas.width = canvas.height = 0; };
const toneOf = (color) => (color & 255) + (color >> 8 & 255) + (color >> 16 & 255);
const pixelsOf = (canvas) => canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);

/** The tone behind the letters of a box, or none if it is a picture. What a light line parts could also be a heavy letter. */
function fillOf(tone, width, { x0, y0, x1, y1, isParted }) {
  const counts = new Uint32Array(256);
  for (let y = y0; y < y1; y++) for (let i = y * width + x0; i < y * width + x1; i++) counts[tone[i] / 3 | 0]++;
  const most = counts.indexOf(Math.max(...counts)), near = counts.slice(Math.max(0, most - 12), most + 13);
  return near.reduce((sum, count) => sum + count, 0) > (x1 - x0) * (y1 - y0) * (isParted ? .8 : .45) ? most : null;
}

/**
 * What is dark over more than the thickness of a line: pictures, and the fill of a cell → { holds, fills }.
 * `holds` marks the pixels of all of them. `fills` are boxes of one tone from edge to edge but for letters.
 */
function darkAreas(tone, width, height, scale) {
  const side = Math.ceil((THICK + 1) * scale), stride = width + 1, holds = new Uint8Array(tone.length), boxes = [];
  // The pixels of a kind in any rectangle, from their number above and to the left of its corners.
  const counter = (test) => {
    const sums = new Uint32Array(stride * (height + 1));
    for (let y = 0; y < height; y++) for (let x = 0, row = 0; x < width; x++)
      sums[(y + 1) * stride + x + 1] = sums[y * stride + x + 1] + (row += test(x, y) ? 1 : 0);
    return (x0, y0, x1, y1) => sums[y1 * stride + x1] - sums[y0 * stride + x1] - sums[y1 * stride + x0] + sums[y0 * stride + x0];
  };
  const dark = counter((x, y) => tone[y * width + x] < DARK);
  const full = counter((x, y) => x + side <= width && y + side <= height && dark(x, y, x + side, y + side) > side * side * .92);
  if (!full(0, 0, width, height)) return { holds, fills: [], dark };
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++)
    if (full(Math.max(0, x - side + 1), Math.max(0, y - side + 1), x + 1, y + 1)) holds[y * width + x] = 1;

  const step = 4, cols = Math.ceil(width / step), rows = Math.ceil(height / step), areas = new Uint32Array(cols * rows);
  const isDark = (x, y) => x >= 0 && y >= 0 && x < cols && y < rows && holds[y * step * width + x * step];
  // A light line between two cells is thinner than a step.
  const isJoined = (x, y, dx, dy) => [1, 2, 3].every((k) => holds[(y * step + dy * k) * width + x * step + dx * k]);
  let id = 0;
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) if (isDark(x, y) && !areas[y * cols + x]) {
    const area = [[x, y]], beyond = [];
    let [x0, y0, x1, y1] = [x, y, x, y];
    areas[y * cols + x] = ++id;
    for (const [cx, cy] of area) {
      [x0, y0, x1, y1] = [Math.min(x0, cx), Math.min(y0, cy), Math.max(x1, cx), Math.max(y1, cy)];
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (isDark(cx + dx, cy + dy)) {
        const at = (cy + dy) * cols + cx + dx;
        if (!isJoined(cx, cy, dx, dy)) beyond.push(at);
        else if (!areas[at]) {
          areas[at] = id;
          area.push([cx + dx, cy + dy]);
        }
      }
    }
    const box = { x0: x0 * step, y0: y0 * step, x1: x1 * step + 1, y1: y1 * step + 1, isParted: beyond.some((at) => areas[at] !== id) };
    // Its edges can lie between two steps.
    while (box.x0 && holds[(box.y0 + box.y1 >> 1) * width + box.x0 - 1]) box.x0--;
    while (box.x1 < width && holds[(box.y0 + box.y1 >> 1) * width + box.x1]) box.x1++;
    while (box.y0 && holds[(box.y0 - 1) * width + (box.x0 + box.x1 >> 1)]) box.y0--;
    while (box.y1 < height && holds[box.y1 * width + (box.x0 + box.x1 >> 1)]) box.y1++;
    if (box.x1 - box.x0 > 20 * scale && box.y1 - box.y0 > 8 * scale) boxes.push(box);
  }
  // The inside of a large white letter is dark, too.
  const isIn = (a, b) => a !== b && a.x0 >= b.x0 && a.y0 >= b.y0 && a.x1 <= b.x1 && a.y1 <= b.y1;
  // A large bold letter, such as E, is open at one side at least. The very edge can be rough.
  const isClosed = ({ x0, y0, x1, y1 }) => [[x0 + 4, y0, x0 + 7, y1], [x1 - 7, y0, x1 - 4, y1], [x0, y0 + 4, x1, y0 + 7], [x0, y1 - 7, x1, y1 - 4]]
    .every(([a, b, c, d]) => dark(a, b, c, d) > (c - a) * (d - b) * .8);
  const fills = boxes.filter((box) => isClosed(box) && !boxes.some((other) => isIn(box, other)))
    .map((box) => ({ ...box, fill: fillOf(tone, width, box) })).filter(({ fill }) => fill != null && fill * 3 < DARK);
  return { holds, fills, dark };
}

/**
 * Dark runs across or down the page, without those in dark areas. A light line counts if the paper on
 * both sides is lighter, and in a dark area also if it is darker.
 */
function darkRuns(tone, width, height, scale, shortest, holds) {
  const thickest = THICK * scale, runs = [];
  for (const axis of [0, 1]) {
    const [across, along] = axis === 0 ? [width, height] : [height, width];
    const side = axis === 0 ? 1 : width, next = axis === 0 ? width : 1, off = 4 * side;
    const found = [];
    for (let p = 0; p < across; p++) {
      const inside = p >= 4 && p < across - 4;
      let start = -1;
      for (let k = 0, i = p * side; k <= along; k++, i += next) {
        const value = k < along ? tone[i] : 765;
        if (value < DARK && !holds[i] || inside && k < along && (value < 660 && tone[i - off] - value > CLEAR && tone[i + off] - value > CLEAR ||
          holds[i] && value - tone[i - off] > 90 && value - tone[i + off] > 90)) {
          if (start < 0) start = k;
        } else if (start >= 0) {
          if (k - start >= shortest) {
            const last = found.at(-1);
            if (last && last.end === p - 1 && Math.abs(last.min - start) < 4 && Math.abs(last.max - k) < 4) last.end = p;
            else found.push({ axis, first: p, end: p, min: start, max: k });
            if (found.length > 12000) return [];
          }
          start = -1;
        }
      }
    }
    runs.push(...found.filter((run) => run.end - run.first < thickest));
  }
  return runs;
}

/**
 * A page is seldom scanned quite straight, and its lines then come in steps. Find the turn at which
 * most of them fall onto one another → how far a line drops per pixel.
 */
function tiltOf(runs, width) {
  const score = (tilt) => {
    const lines = new Map();
    for (const { axis, first, end, min, max } of runs) {
      // A long run without a step speaks against a turn, which would spread it over several places.
      const steps = Math.ceil(Math.abs(tilt) * (max - min) / (end - first + 2)) || 1, length = (max - min) / steps;
      for (let i = 0; i < steps; i++) {
        const pos = (first + end) / 2 + (min + (i + .5) * length) * (axis === 0 ? tilt : -tilt), key = Math.round(pos) * 2 + axis;
        lines.set(key, (lines.get(key) ?? 0) + length);
      }
    }
    return { tilt, sum: [...lines.values()].reduce((sum, length) => sum + length ** 2, 0), longest: Math.max(...lines.values()) };
  };
  if (!runs.length) return 0;
  const straight = score(0);
  let best = straight;
  for (let step = 1; step <= 60; step++) for (const tilt of [step / 2000, -step / 2000]) {
    const found = score(tilt);
    if (found.sum > best.sum) best = found;
  }
  return best.sum > straight.sum * 1.2 && best.longest > width / 4 ? best.tilt : 0;
}

function straighten(canvas, tilt) {
  const { width, height } = canvas, copy = document.createElement('canvas'), ctx = copy.getContext('2d');
  copy.width = width;
  copy.height = height;
  copy._pt = canvas._pt;
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, width, height);
  ctx.rotate(-tilt);
  ctx.drawImage(canvas, 0, 0);
  ctx.resetTransform();
  return copy;
}

/** Put the pieces of each line together. They touch, and what they make up is no thicker than a line. */
function wholeLines(runs, thickest) {
  const lines = [];
  for (const { axis, first, end, min, max } of runs.sort((a, b) => a.min - b.min)) {
    const line = lines.find((other) => other.axis === axis && min - other.max <= 5 && first - other.end <= 2 && other.first - end <= 2);
    if (!line) lines.push({ axis, first, end, min, max });
    else Object.assign(line, { first: Math.min(line.first, first), end: Math.max(line.end, end), max: Math.max(line.max, max) });
  }
  return lines.filter(({ first, end, min, max }) => end - first < thickest + (max - min) / 100)
    .map((line) => ({ ...line, pos: (line.first + line.end) / 2 }));
}

/** Lines of a table or form. A short one has to reach from one of them to another. `edges` are such lines from the start. */
function rulesAmong(lines, long, edges) {
  const rules = [...edges, ...lines.filter(({ min, max }) => max - min >= long)];
  let rest = lines.filter((line) => !rules.includes(line));
  const ends = (line, at) => rules.some((other) => other.axis !== line.axis && Math.abs(other.pos - at) < 6 && other.min < line.pos + 6 && other.max > line.pos - 6);
  for (let found = [0]; found.length;) {
    found = rest.filter((line) => ends(line, line.min) && ends(line, line.max));
    rules.push(...found);
    rest = rest.filter((line) => !found.includes(line));
  }
  return rules;
}

/**
 * A dark fill hides the lines between its cells. Those that end at it go on through it, but not through letters.
 * A light line has dark cells at both sides. One would see it in the next cell, too.
 */
function throughFills(rules, fills, dark) {
  const isLight = ({ axis, first, end, min, max }) => first > 4 && [first - 4, end + 2]
    .every((p) => (axis === 0 ? dark(p, min, p + 3, max) : dark(min, p, max, p + 3)) > 1.5 * (max - min));
  for (const { x0, y0, x1, y1 } of fills) for (const axis of [0, 1]) {
    const [left, right, top, bottom] = axis === 0 ? [x0, x1, y0, y1] : [y0, y1, x0, x1];
    for (const line of rules.filter((line) => line.axis === axis && line.pos > left + 6 && line.pos < right - 6 && !isLight(line))) {
      const [a, b] = [Math.round(line.pos) - 2, Math.round(line.pos) + 3], room = 5 * (bottom - top);
      if ((axis === 0 ? dark(a, top, b, bottom) : dark(top, a, bottom, b)) < room * .95) continue;
      if (Math.abs(line.min - bottom) < 6) line.min = top;
      else if (Math.abs(line.max - top) < 6) line.max = bottom;
    }
  }
}

/** The engine can miss letters on a dark fill. Make the fill white, and what is lighter or darker than it dark. */
function lighten(colors, width, { x0, y0, x1, y1, fill }) {
  for (let y = y0; y < y1; y++) for (let i = y * width + x0; i < y * width + x1; i++) {
    const tone = toneOf(colors[i]) / 3;
    // Nobody can read what is darker than a very dark fill, such as the lines between its cells.
    const value = Math.round(tone > fill ? (255 - tone) / (255 - fill) * 255 : fill < 90 ? 255 : tone / fill * 255);
    colors[i] = (255 << 24 | value << 16 | value << 8 | value) >>> 0;
  }
}

/** Faint lines are not dark all along, but they are darker than the paper on the whole. Add those of `known`, in points. */
function withFaint(lines, known, tone, width, height, scale) {
  for (const { axis, ...line } of known) {
    const [side, next, across, along] = axis === 0 ? [1, width, width, height] : [width, 1, height, width], near = [], start = Math.max(0, Math.round((line.pos - 3) * scale));
    const min = Math.max(0, Math.round(line.min * scale)), max = Math.min(along, Math.round(line.max * scale));
    for (let p = start; p < Math.min(across, (line.pos + 3) * scale); p++) {
      let sum = 0;
      for (let k = min; k < max; k++) sum += tone[p * side + k * next];
      near.push(sum / (max - min));
    }
    const darkest = Math.min(...near), limit = (darkest + Math.max(...near)) / 2, at = near.indexOf(darkest);
    let [first, end] = [at, at];
    while (near[first - 1] < limit) first--;
    while (near[end + 1] < limit) end++;
    const found = { axis, first: start + first, end: start + end, min, max, pos: start + (first + end) / 2 };
    const same = lines.filter((other) => other.axis === axis && Math.abs(other.pos - found.pos) < 2 * scale && other.min < max && other.max > min);
    if (end - first > THICK * scale || same.some((other) => other.min < min + 4 * scale && other.max > max - 4 * scale)) continue;
    lines = [...lines.filter((other) => !same.includes(other)), { ...found, min: Math.min(min, ...same.map((other) => other.min)), max: Math.max(max, ...same.map((other) => other.max)) }];
  }
  return lines;
}

/**
 * Take the lines off a drawn page, because the engine reads them as letters, or sees no letters between them. The PDF stays as
 * it is. `scale` is the number of pixels for a point, and `known` are lines that were seen before, in points. `pick` chooses among
 * all the lines found. If it takes none, the page also stays as it is.
 */
export function takeRules(canvas, scale = canvas._pt.scale, pick = (lines) => lines, known = []) {
  const look = (page) => {
    const image = pixelsOf(page), colors = new Uint32Array(image.data.buffer), tone = new Uint16Array(colors.length);
    for (let i = 0; i < tone.length; i++) tone[i] = toneOf(colors[i]);
    return { image, colors, tone, ...darkAreas(tone, page.width, page.height, scale) };
  };
  const runsOf = ({ tone, holds }, page, shortest) => darkRuns(tone, page.width, page.height, scale, shortest * scale, holds);
  let page = canvas, seen = look(page);
  const tilt = tiltOf(runsOf(seen, page, 18), page.width);
  if (tilt) {
    page = straighten(canvas, tilt);
    seen = look(page);
  }
  const { width, height } = page, { image, colors, holds, fills, dark } = seen;
  const edges = fills.flatMap(({ x0, y0, x1, y1 }) => {
    for (let y = y0; y < y1; y++) holds.fill(1, y * width + x0, y * width + x1);
    // A line around the fill lies within its edge.
    return [[0, x0, y0, y1, 3], [0, x1, y0, y1, -3], [1, y0, x0, x1, 3], [1, y1, x0, x1, -3]]
      .map(([axis, pos, min, max, inner]) => ({ axis, pos, min, max, first: Math.min(pos - 1, pos + inner), end: Math.max(pos + 1, pos + inner) }));
  });
  const rules = rulesAmong(withFaint(wholeLines(runsOf(seen, page, 12), THICK * scale), known, seen.tone, width, height, scale), LONG * scale, edges);
  throughFills(rules, fills, dark);
  const all = rules.map(({ axis, pos, min, max }) => ({ axis, pos: pos / scale, min: min / scale, max: max / scale })), segments = pick(all);
  if (tilt) free(segments === all || segments.length ? canvas : page);
  if (segments !== all && !segments.length) return { page: canvas, tilt: 0, segments };
  for (const fill of fills) lighten(colors, width, fill);
  for (const { axis, first, end, min, max } of rules.filter((_, i) => segments.includes(all[i]))) {
    const [side, next, last, length] = axis === 0 ? [1, width, width - 1, height] : [width, 1, height - 1, width];
    const before = Math.max(0, first - 4) * side, after = Math.min(last, end + 4) * side;
    for (let k = Math.max(0, min - 2); k < Math.min(length, max + 2); k++) {
      // The paper beside the line goes on in its place.
      const [a, b] = [colors[before + k * next], colors[after + k * next]], color = toneOf(a) > toneOf(b) ? a : b;
      for (let p = Math.max(0, first - 2); p <= Math.min(last, end + 2); p++) colors[p * side + k * next] = color;
    }
  }
  page.getContext('2d').putImageData(image, 0, 0);
  return { page, tilt, segments };
}

/** Words that were read on a page, in points. If its lines were taken off, what is left of one looks like these signs. */
export const itemsOf = (lines, scale, isBare) => lines.flat().filter(({ str }) => !isBare || !/^[_|ㅣ]+$/.test(str)).map((w) => ({
  str: w.str,
  spaced: w.spaced,
  x: w.x0 / scale,
  x1: w.x1 / scale,
  y: w.base / scale,
  size: w.height / scale,
  top: w.y0 / scale,
  bottom: w.y1 / scale,
  confidence: w.confidence,
  first: w.first,
  twice: w.twice,
}));

/**
 * Read one page → { items, segments, tilt, turn, rotation, width, height } in points. If it has a `tilt`, the places are those
 * on the page that was set straight, turned around its top left. A page that was scanned on its side or upside down is read
 * with a `turn` clockwise. All places are those on the turned page, which pdf.js draws with that `rotation`. A page with
 * `letters` holds text, too: only some of its letters are pictures. They have to be sharp to be read, and lie on their side
 * with the text, whose `rotation` sets them upright.
 */
export async function scanTable(doc, { n, letters, rotation }, reader, detect) {
  const key = [n, detect, letters ? rotation : 'scan'].join();
  if (!reader.pages.has(key)) {
    const { rotate } = await doc.getPage(n), rotationOf = (turn) => (letters ? rotation : (rotate + turn) % 360);
    const draw = async (turn) => {
      const canvas = await renderPage(doc, n, { ...(letters ? { dpi: 300, maxPixels: 9500000 } : { dpi: 200, maxPixels: 6500000 }), rotation: rotationOf(turn) });
      return detect ? takeRules(canvas) : { page: canvas, segments: [], tilt: 0 };
    };
    const { page, segments, tilt, turn = 0, data } = await (letters ? draw(0) : readUpright(draw, reader.look, reader.turn)), { scale, width, height } = page._pt;
    if (!letters) reader.turn = turn;
    try {
      const drawn = letters?.map(({ y, bottom, ink }) => ({ y: y * scale, bottom: bottom * scale, ink: ink.map(({ x0, x1 }) => ({ x0: x0 * scale, x1: x1 * scale })) }));
      reader.pages.set(key, { segments, items: itemsOf(await reader.read(page, drawn, data), scale, detect), tilt, turn, rotation: rotationOf(turn), width, height });
    } finally { free(page); }
  }
  return reader.pages.get(key);
}

/**
 * Read the pages of an export that need it → Map of page number → { items, segments }.
 * Two at a time on a computer that has the room for it.
 */
export async function scanTables(doc, scans, reader, detect, progress) {
  const pages = [...new Map(scans.map((page) => [page.n, page])).values()];
  const compact = matchMedia('(max-width: 800px), (pointer: coarse)').matches || navigator.deviceMemory <= 4;
  const pair = !compact && pages.length >= 3 && navigator.hardwareConcurrency >= 4;
  const found = new Map();
  let next = 0, failure;
  const work = async () => {
    try {
      while (!failure && next < pages.length) {
        progress(found.size / pages.length, uiText`${found.size + 1} / ${pages.length}쪽 글자 읽는 중`);
        const page = pages[next++];
        found.set(page.n, await scanTable(doc, page, reader, detect));
      }
    } catch (error) { failure ??= error; }
  };
  // Pages already begun have to end before the engine is closed.
  await Promise.all(pair ? [work(), work()] : [work()]);
  if (failure) throw failure;
  return found;
}
