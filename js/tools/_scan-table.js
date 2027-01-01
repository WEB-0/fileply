// Letters and table lines of scanned pages.
import { cloneCanvas, rotateCanvas } from '../core/image.js';
import { renderPage } from '../core/pdf.js';
import { uiText } from '../lang.js';
import { levelPage } from './_level-page.js';
import { tableLines } from './_ruled-grid.js';
import { areasOf, clearFills, DARK, THICK, toneOf } from './_scan-fills.js';
import { readWords } from './_scan-reader.js';
import { readUpright } from './_upright.js';

const LONG = 60;       // points. A shorter line can be the stroke of a large letter.
const CLEAR = 60;      // A thin line below a gray heading is hardly darker than it, and a scan is not even.
const SHEET = 595;     // points. The width of A4.
const LARGE = 1200;    // points. No sheet of paper with letters on it is wider. A3 has 842.
const ROOM = 36;       // points. So much is free beside a table in a Word file.

const free = (canvas) => { canvas.width = canvas.height = 0; };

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

/**
 * Lines of a table or form. A short one has to reach from one of them to another. In heavy type, strokes of letters side by side look
 * like one line, and so do small letters in a photo. This is not many times as long as it is thick, and it ends just anywhere.
 * `edges` are lines of a table from the start.
 */
function rulesAmong(lines, long, edges) {
  const ends = (line, at, others) => others.some((other) => other.axis !== line.axis && Math.abs(other.pos - at) < 6 && other.min < line.pos + 6 && other.max > line.pos - 6);
  const reaches = (line, others) => ends(line, line.min, others) && ends(line, line.max, others);
  const rules = [...edges, ...lines.filter((line) => line.max - line.min >= long && (line.max - line.min > 50 * (line.end - line.first + 1) || reaches(line, lines)))];
  let rest = lines.filter((line) => !rules.includes(line));
  for (let found = [0]; found.length;) {
    found = rest.filter((line) => reaches(line, rules));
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

/**
 * A drawn page for the engine without the fills of boxes, so that it sees the letters in them. The canvas stays as it is. It is given
 * back if it has no such box. There are `scale` pixels for a point.
 */
export function withoutFills(canvas, scale) {
  const areas = areasOf(canvas, densityOf(canvas, scale));
  if (!clearFills(areas, canvas.width, canvas.height, densityOf(canvas, scale))) return canvas;
  const page = cloneCanvas(canvas);
  page.getContext('2d').putImageData(areas.image, 0, 0);
  return page;
}

/**
 * Faint lines are not dark all along, but they are darker than the paper on the whole. Add those of `known`, in points, each where it
 * stands out most. Close to another line, one may seem to reach it. If there is paper between them, it ends before that. One may also
 * seem to go on into a letter beside the table, or into the next box. But if its dark part ends at a line that crosses it, this is the
 * end.
 */
function withFaint(lines, known, tone, width, height, scale) {
  const beside = Math.round(2 * scale), gap = Math.round(scale);
  for (const { axis, ...line } of known) {
    const [side, next, across, along] = axis === 0 ? [1, width, width, height] : [width, 1, height, width];
    const toneIn = (from, to, min, max) => {
      let sum = 0;
      for (let p = from; p < to; p++) for (let k = min; k < max; k++) sum += tone[p * side + k * next];
      return sum / (to - from) / (max - min);
    };
    let min = Math.max(0, Math.round(line.min * scale)), max = Math.min(along, Math.round(line.max * scale));
    const start = Math.max(0, Math.round((line.pos - 3) * scale) - beside), near = [];
    for (let p = start; p < Math.min(across, (line.pos + 3) * scale + beside); p++) near.push(toneIn(p, p + 1, min, max));
    // The letters in a filled box can be darker than its edge, but they are not as thin.
    const depths = near.map((here, i) => Math.min(near[i - beside], near[i + beside]) - here || 0), depth = Math.max(...depths), at = depths.indexOf(depth), limit = near[at] + depth / 2;
    let [first, end] = [at, at];
    while (near[first - 1] < limit) first--;
    while (near[end + 1] < limit) end++;
    if (!depth || end - first > THICK * scale) continue;
    const pos = start + (first + end) / 2, isPaper = (from, to = from + gap) => depth > CLEAR && toneIn(start + first, start + end + 1, from, to) > near[at] + depth * .75;
    const ends = Array.from({ length: Math.min(max - min - gap, Math.round(5 * scale)) }, (_, i) => i);
    min += Math.max(0, ...ends.filter((i) => isPaper(min + i)).map((i) => i + gap));
    max -= Math.max(0, ...ends.filter((i) => isPaper(max - gap - i)).map((i) => i + gap));
    const same = lines.filter((other) => other.axis === axis && Math.abs(other.pos - pos) < 2 * scale && other.min < max && other.max > min).sort((a, b) => a.min - b.min);
    const isCrossed = (at) => lines.some((other) => other.axis !== axis && Math.abs(other.pos - at) < 3 * scale && other.min < pos + 3 * scale && other.max > pos - 3 * scale);
    for (const other of same) {
      if (other.min < min + 20 * scale && isCrossed(other.min)) min = Math.max(min, other.min);
      if (other.max > max - 20 * scale && isCrossed(other.max)) max = Math.min(max, other.max);
    }
    // Two boxes side by side can have one line in common, as it seems.
    const parts = [{ min, max, same: [] }];
    for (const other of same) {
      const part = parts.at(-1), before = part.same.at(-1);
      if (before && other.min - before.max > 3 * gap && isCrossed(before.max) && isCrossed(other.min) && isPaper(before.max + gap, other.min - gap)) {
        part.max = before.max;
        parts.push({ min: other.min, max, same: [other] });
      } else part.same.push(other);
    }
    for (const { min, max, same } of parts) if (!same.some((other) => other.min < min + 4 * scale && other.max > max - 4 * scale)) {
      lines = [...lines.filter((other) => !same.includes(other)), { axis, first: start + first, end: start + end, pos, min: Math.min(min, ...same.map((other) => other.min)), max: Math.max(max, ...same.map((other) => other.max)) }];
    }
  }
  return lines;
}

/** How far lines drop per pixel, if all of them lie askew. They are known by their ends. */
function leanOf(known) {
  let drop = 0, length = 0;
  for (const { axis, ends: [a, b] } of known) {
    const along = b[1 - axis] - a[1 - axis];
    drop += (b[axis] - a[axis]) * Math.sign(along) * (axis ? 1 : -1);
    length += Math.abs(along);
  }
  return length ? Math.round(drop / length * 2000) / 2000 : 0;
}

/**
 * Take the lines off a drawn page, because the engine reads them as letters, or sees no letters between them. The PDF stays as
 * it is. `scale` is the number of pixels for a point, and `known` are lines that were seen before: [{ axis, ends }] with the places
 * of both ends, in points. `pick` chooses among all the lines found. If it takes none, the page also stays as it is.
 */
export function takeRules(canvas, scale = canvas._pt.scale, pick = (lines) => lines, known = []) {
  const look = (page) => areasOf(page, scale);
  const runsOf = ({ tone, holds }, page, shortest) => darkRuns(tone, page.width, page.height, scale, shortest * scale, holds);
  let page = canvas, seen = look(page);
  const tilt = tiltOf(runsOf(seen, page, 18), page.width) || leanOf(known) || 0, cos = Math.cos(tilt), sin = Math.sin(tilt);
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
  const faint = known.map(({ axis, ends }) => {
    const [a, b] = ends.map(([x, y]) => [x * cos + y * sin, y * cos - x * sin]), along = [a, b].map((end) => end[1 - axis]);
    return { axis, pos: (a[axis] + b[axis]) / 2, min: Math.min(...along), max: Math.max(...along) };
  });
  const rules = rulesAmong(withFaint(wholeLines(runsOf(seen, page, 12), THICK * scale), faint, seen.tone, width, height, scale), LONG * scale, edges);
  throughFills(rules, fills, dark);
  const all = rules.map(({ axis, pos, min, max }) => ({ axis, pos: pos / scale, min: min / scale, max: max / scale })), segments = pick(all);
  if (tilt) free(segments === all || segments.length ? canvas : page);
  if (segments !== all && !segments.length) return { page: canvas, tilt: 0, segments };
  clearFills(seen, width, height, scale);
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

/** Pixels for a point. A photo is often kept as a page of a few feet. Nobody prints letters on that, so it shows a sheet of paper. */
const densityOf = ({ width, height }, scale) => Math.max(scale, Math.min(width, height) / SHEET);

/**
 * A drawn page laid flat and without the lines of its tables → { page, scale, rules, back, there, size, dense }, or null if it has no
 * table. On the `canvas`, which stays as it is, there are `scale` pixels for a point. On the new page, there can be others. The `rules`
 * are those lines, in points. `back` leads from a place there, in points, to the one on the canvas, in pixels, and `there` the other
 * way. On the canvas, `dense` pixels are as long as a point of the page. Its `size` is in pixels, too. `level` is what levelPage gives
 * for it, if that is known.
 */
export function withoutRules(canvas, scale, level = levelPage(canvas, densityOf(canvas, scale))) {
  if (!level) return null;
  const size = [canvas.width, canvas.height], dense = densityOf(canvas, scale);
  const { page, segments: rules, tilt } = takeRules(level.page === canvas ? cloneCanvas(canvas) : level.page, level.scale, tableLines, level.lines);
  const cos = Math.cos(tilt), sin = Math.sin(tilt);
  const back = (x, y) => level.back(x * cos - y * sin, x * sin + y * cos).map((at) => at * dense);
  const there = (...place) => { const [x, y] = level.there(...place.map((at) => at / dense)); return [x * cos + y * sin, y * cos - x * sin]; };
  if (rules.length) return { page, scale: level.scale, rules, back, there, size, dense };
  free(page);
  return null;
}

/**
 * Read such a page between its lines, which uses it up. `look` gives what the engine reads on a canvas. For anything but the whole
 * page, it gets `true`, too. `likely` is the turn of the page before.
 * → { turn, items, rules, place, there, size }. Turned clockwise by `turn` degrees, the page stands upright. The `items` and `rules` are
 *   those of the flat page, in points. `place` leads from there to the pixels of the canvas, whose `size` this is, and `there` the other
 *   way. All of them are turned.
 */
export async function readFlat({ page: lying, scale, rules, back, there, size }, look, likely) {
  const { page, data, turn } = await readUpright(async (turn) => ({ page: turn ? rotateCanvas(lying, turn) : lying }), look, likely, isWide(rules));
  try {
    const swap = (sides) => (turn % 180 ? [sides[1], sides[0]] : sides), flat = [page.width / scale, page.height / scale], upright = (360 - turn) % 360;
    const words = await readWords(page, data, (sheet) => look(sheet, true));
    return { turn, items: itemsOf(words, scale, true), rules: rules.map((rule) => turnedRule(rule, turn, ...swap(flat))), size: swap(size),
      place: (x, y) => turned(back(...turned([x, y], upright, ...flat)), turn, ...size),
      there: (x, y) => turned(there(...turned([x, y], upright, ...swap(size))), turn, ...swap(flat)) };
  } finally { free(page); }
}

/**
 * Read a page with a table that leans, as in a photo. This uses up the `canvas` → what scanTable gives, or null if it has no table, and
 * then the canvas stays as it is. `level` is what levelPage gives for it. The places are those on the page laid flat, which is put into
 * the page as it was drawn, middle on middle. What was taken from close up gets smaller there and moves away from the edge, because a
 * table has to fit into a page of Word. A photo that is kept as a page of a few feet becomes a sheet of paper.
 */
async function readLeaning(canvas, level, reader) {
  const { scale } = canvas._pt, flat = withoutRules(canvas, scale, level);
  if (!flat) return null;
  free(canvas);
  const { turn, items, rules, place, there, size } = await readFlat(flat, reader.look, reader.turn);
  const unit = Math.min(...size) > LARGE * scale ? flat.dense : scale, sides = size.map((side) => side / unit), middle = there(...size.map((side) => side / 2));
  const [across, down] = [0, 1].map((axis) => rules.flatMap((rule) => (rule.axis === axis ? [rule.pos] : [rule.min, rule.max])));
  const k = Math.min(flat.dense / unit, (sides[0] - 2 * ROOM) / (Math.max(...across) - Math.min(...across)));
  const move = [across, down].map((ends, axis) => {
    const at = sides[axis] / 2 - middle[axis] * k;
    return Math.max(ROOM - Math.min(...ends) * k, Math.min(sides[axis] - ROOM - Math.max(...ends) * k, at));
  });
  const on = (at, axis) => at * k + move[axis];
  return {
    turn, tilt: 0, width: sides[0], height: sides[1],
    items: items.map((item) => ({ ...item, x: on(item.x, 0), x1: on(item.x1, 0), y: on(item.y, 1), top: on(item.top, 1), bottom: on(item.bottom, 1), size: item.size * k })),
    segments: rules.map(({ axis, pos, min, max }) => ({ axis, pos: on(pos, axis), min: on(min, 1 - axis), max: on(max, 1 - axis) })),
    back: (x, y) => place((x - move[0]) / k, (y - move[1]) / k).map((at) => at / scale),
    there: (x, y) => there(x * scale, y * scale).map(on),
  };
}

/**
 * Read one page → { items, segments, tilt, turn, rotation, width, height } in points. If it has a `tilt`, the places are those
 * on the page that was set straight, turned around its top left. A page that was scanned on its side or upside down is read
 * with a `turn` clockwise. All places are those on the turned page, which pdf.js draws with that `rotation`. If a table on it leans,
 * they are those on the page laid flat. Then `back(x, y)` leads to the place on the page that pdf.js draws, and `there(x, y)` from it.
 * A page with `letters` holds text, too: only some of its letters are pictures. They have to be sharp to be read, and lie on their side
 * with the text, whose `rotation` sets them upright.
 */
export async function scanTable(doc, { n, letters, rotation }, reader, detect) {
  const key = [n, detect, letters ? rotation : 'scan'].join();
  if (!reader.pages.has(key)) {
    const { rotate } = await doc.getPage(n), rotationOf = (turn) => (letters ? rotation : (rotate + turn) % 360);
    const drawnAt = (turn) => renderPage(doc, n, { ...(letters ? { dpi: 300, maxPixels: 9500000 } : { dpi: 200, maxPixels: 6500000 }), rotation: rotationOf(turn) });
    const canvas = await drawnAt(0), level = detect && !letters ? levelPage(canvas, densityOf(canvas, canvas._pt.scale), true) : null;
    const leaning = level && level.page !== canvas ? await readLeaning(canvas, level, reader) : null;
    if (leaning) {
      reader.turn = leaning.turn;
      reader.pages.set(key, { ...leaning, rotation: rotationOf(leaning.turn) });
      return reader.pages.get(key);
    }
    // The lines of an old scan are faint. But the engine gets to see them, and then it misses what is between them.
    const size = [canvas.width, canvas.height].map((side) => side / canvas._pt.scale), unit = densityOf(canvas, canvas._pt.scale) / canvas._pt.scale;
    const known = (turn) => (level?.lines ?? []).map(({ axis, ends }) => ({ axis: turn % 180 ? 1 - axis : axis, ends: ends.map((end) => turned(end.map((at) => at * unit), turn, ...size)) }));
    const draw = async (turn) => {
      const page = turn ? await drawnAt(turn) : canvas;
      return detect ? takeRules(page, undefined, undefined, level?.page === canvas ? known(turn) : []) : { page, segments: [], tilt: 0 };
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
