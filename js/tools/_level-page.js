// Cells can only be found between straight lines. In a photo, the lines of a table lean, they run together towards the far edge, and
// they bend where the paper does. This follows them, and takes the page again as if it lay flat under an even light.
import { newCanvas } from '../core/image.js';
import { gridRows, paperGrid } from './_ix-common.js';

const FINE = 2;       // Lines are looked for in a smaller picture, with so many pixels for a point.
const STEP = 6;       // pixels of it. A line is followed step by step.
const LONG = 20;      // steps, which are 60 points. A shorter line can be the stroke of a large letter.
const BESIDE = 4;     // pixels. So far from the middle of a line there is paper again.
const FAINT = 8;      // of 255. A line is darker than the paper by this much at least.
const BLOCK = 8;      // pixels. No letter is so large that it fills a block.
const NODE = 16;      // pixels between the places for which a bend is noted
const LIGHT = 215;    // of 255. Letters are hard to tell from darker paper.
const ASKEW = .03;    // A scanner seldom takes the paper in so far askew. That is a drop of 18 points across A4.

const mean = (list, valueOf) => list.reduce((sum, item) => sum + valueOf(item), 0) / list.length;

/** The gray of each pixel, 255 for white. */
function grayOf(canvas) {
  const { data } = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, canvas.width, canvas.height), gray = new Uint8ClampedArray(data.length / 4);
  for (let p = 0, i = 0; p < gray.length; p++, i += 4) gray[p] = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
  return gray;
}

/**
 * Thin dark lines that run roughly in one direction, however they lean → [{ at, slope, steps, places }] in pixels. Halfway
 * along the picture, a line is `at` so far beside its middle. `places` are where it was seen: [along, across].
 * `next` leads from a pixel to the one after it, and `side` to the one beside it.
 */
function followLines(gray, along, across, next, side) {
  const count = Math.floor(along / STEP), tone = new Float32Array(across), lightest = new Float32Array(across), lines = [];
  let open = [];
  for (let step = 0; step <= count; step++) {
    const seen = [], x = (step + .5) * STEP;
    if (step < count) {
      for (let p = 0; p < across; p++) {
        let sum = 0, most = 0;
        for (let n = 0, i = p * side + step * STEP * next; n < STEP; n += 2, i += 2 * next) {
          const two = gray[i] + gray[i + next];
          sum += two;
          if (two > most) most = two;
        }
        tone[p] = sum / STEP;
        lightest[p] = most / 2;
      }
      for (let p = BESIDE; p < across - BESIDE; p++) {
        const before = tone[p - 1], here = tone[p], after = tone[p + 1], beside = Math.min(tone[p - BESIDE], tone[p + BESIDE]), depth = beside - here;
        // There is paper between the strokes of a line of letters.
        if (depth >= FAINT && here <= before && here < after && lightest[p] < beside - depth * .4) seen.push({ at: p + (before - after) / 2 / (before - 2 * here + after), depth });
      }
    }
    // A line goes on where it points to, and about as dark as before.
    for (const { at, depth } of seen) {
      let best, least = Infinity;
      for (const line of open) if (line.step < step) {
        const off = Math.abs(line.at + line.slope * (step - line.step) - at);
        if (off < least && off < (line.places.length < 5 ? 2.2 : 1.5) && depth > line.depth * .35 && depth < line.depth * 3) [best, least] = [line, off];
      }
      if (!best) { open.push({ at, depth, step, slope: 0, first: step, places: [[x, at]] }); continue; }
      const [from, was] = best.places.at(-10) ?? best.places[0];
      best.places.push([x, at]);
      Object.assign(best, { at, step, depth: best.depth * .8 + depth * .2, slope: best.places.length < 4 ? 0 : (at - was) / (x - from) * STEP });
    }
    // Something can lie across it.
    const isOpen = (line) => step < count && step - line.step < 4;
    for (const { first, step: last, places } of open.filter((line) => !isOpen(line))) {
      const steps = last - first + 1;
      if (steps < 5 || places.length < steps * .8) continue;
      const middle = mean(places, ([x]) => x), at = mean(places, ([, y]) => y);
      const slope = mean(places, ([x, y]) => (x - middle) * (y - at)) / mean(places, ([x]) => (x - middle) ** 2);
      if (Math.sqrt(mean(places, ([x, y]) => (y - at - slope * (x - middle)) ** 2)) < 1 + steps / 50) lines.push({ at: at + slope * (along / 2 - middle) - across / 2, slope, steps, places });
    }
    open = open.filter(isOpen);
  }
  return lines;
}

/**
 * Lines that lie side by side meet far away, so their slopes change evenly across the picture → [slope in its middle, change], or
 * nothing if they have no direction in common, as in a drawing.
 */
function slopesOf(lines, half) {
  let fit = [0, 0], weights = lines.map(({ steps }) => steps ** 3);
  // So far its ends are from where they should be, in pixels.
  const offOf = (l) => Math.abs(l.slope - fit[0] - fit[1] * l.at / half) * l.steps * STEP / 2;
  for (let round = 0; round < 8; round++) {
    const all = weights.reduce((sum, weight) => sum + weight, 0), sum = (valueOf) => lines.reduce((total, line, i) => total + valueOf(line) * weights[i], 0) / all;
    const at = sum((l) => l.at / half), slope = sum((l) => l.slope);
    // If all lines lie close together, nobody can tell how the others would lean.
    const change = sum((l) => (l.at / half - at) * (l.slope - slope)) / (sum((l) => (l.at / half - at) ** 2) + .01);
    fit = [slope - change * at, change];
    // Some lines have nothing to do with the others, such as the edge of the desk.
    weights = lines.map((l) => l.steps ** 3 / (1 + (offOf(l) / 2) ** 2));
  }
  const agree = lines.filter((l) => offOf(l) < 6), length = (list) => list.reduce((sum, { steps }) => sum + steps, 0);
  return length(agree) > length(lines) * .7 ? fit : null;
}

/**
 * A table is often open at its sides, and then the ends of its rows tell how they lean → [{ at, slope, steps }] as followLines gives
 * lines, for the left and the right ends. `w` and `h` are the sides of the picture.
 */
function sidesOf(rows, w, h) {
  return [0, -1].flatMap((end) => {
    const ends = rows.map(({ places, steps }) => ({ x: places.at(end)[0], y: places.at(end)[1], steps })), all = ends.reduce((sum, { steps }) => sum + steps, 0);
    let best = { count: 0 };
    for (const a of ends) for (const b of ends) if (b.y - a.y > LONG * STEP) {
      const slope = (b.x - a.x) / (b.y - a.y), on = ends.filter(({ x, y }) => Math.abs(a.x + slope * (y - a.y) - x) < STEP), count = on.reduce((sum, { steps }) => sum + steps, 0);
      if (Math.abs(slope) < .5 && on.length > 2 && count > best.count) best = { count, on };
    }
    if (best.count < all / 2) return [];
    const { on } = best, x = mean(on, (place) => place.x), y = mean(on, (place) => place.y), slope = mean(on, (place) => (place.x - x) * (place.y - y)) / mean(on, (place) => (place.y - y) ** 2);
    const ys = on.map((place) => place.y);
    return [{ at: x + slope * (h / 2 - y) - w / 2, slope, steps: (Math.max(...ys) - Math.min(...ys)) / STEP }];
  });
}

/** What lies beside the paper → whether a place does. The paper is where the lines are, and at its edge the light drops at once. */
function besides(gray, w, h, places) {
  const cols = Math.ceil(w / BLOCK), light = new Uint8Array(cols * Math.ceil(h / BLOCK)), blockOf = (x, y) => (y / BLOCK | 0) * cols + (x / BLOCK | 0);
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) { const at = blockOf(x, y); if (gray[i] > light[at]) light[at] = gray[i]; }
  const around = (at) => [at % cols ? at - 1 : -1, (at + 1) % cols ? at + 1 : -1, at - cols, at + cols].filter((to) => to >= 0 && to < light.length);
  const grow = (from, seen, mayGo) => {
    const list = from.filter((at) => !seen[at] && (seen[at] = 1));
    for (const at of list) for (const to of around(at)) if (!seen[to] && mayGo(at, to)) { seen[to] = 1; list.push(to); }
    return list;
  };
  const paper = new Uint8Array(light.length), seen = new Uint8Array(light.length), beside = new Uint8Array(light.length);
  grow(places.map(([x, y]) => blockOf(x, y)), paper, (at, to) => light[to] > light[at] * .8);
  for (let at = 0; at < light.length; at++) if (!paper[at] && around(at).length < 4) {
    const area = grow([at], seen, (_, to) => !paper[to]), tone = area.map((to) => light[to]).sort((a, b) => a - b)[area.length >> 1];
    // A dark heading can reach the edge of the picture, too. But there are white letters in it.
    if (area.filter((to) => light[to] > tone * 1.5).length < area.length * .04) for (const to of area) for (const near of [to, ...around(to)]) beside[near] = 1;
  }
  return (x, y) => beside[blockOf(Math.min(w - 1, x), Math.min(h - 1, y))];
}

/**
 * How far lines bend from straight. `paths` are their places, [[along, across], …], and the answer is a list for each of `cols`
 * places along them, with the bend at each of `rows` places across. Between two lines, the paper bends a little like both.
 */
function bendsOf(paths, cols, rows) {
  const knots = paths.map((path) => {
    const at = mean(path, ([, y]) => y), sums = new Float32Array(cols), counts = new Float32Array(cols);
    for (const [x, y] of path) for (let col = Math.max(0, Math.ceil(x - 1.5)); col < Math.min(cols, x + 1.5); col++) { sums[col] += y - at; counts[col]++; }
    return { at, bends: sums.map((sum, col) => counts[col] ? sum / counts[col] : NaN) };
  }).sort((a, b) => a.at - b.at);
  const bends = Array.from({ length: cols }, (_, col) => {
    const near = knots.filter((knot) => !Number.isNaN(knot.bends[col]));
    return near.length ? Float32Array.from({ length: rows }, (_, row) => {
      const i = near.findIndex((knot) => knot.at > row);
      if (i <= 0) return near.at(i).bends[col];
      const [a, b] = [near[i - 1], near[i]], part = (row - a.at) / (b.at - a.at);
      return a.bends[col] * (1 - part) + b.bends[col] * part;
    }) : null;
  });
  // Nobody can see it beyond the ends of the lines.
  const first = bends.findIndex(Boolean), last = bends.map(Boolean).lastIndexOf(true);
  return bends.map((_, col) => {
    let at = Math.max(first, Math.min(last, col));
    while (!bends[at]) at--;
    return bends[at];
  });
}

/**
 * How the lines of a page lean. Seen from the middle, and with the longer side going from -1 to 1, a place (u, v) of the flat page
 * comes from ((u + c v) / z, (a u + v) / z) of the picture, with z = 1 - b u - d v. This leads the other way → [u, v, 1 / z].
 */
const flatOf = ([a, b, c, d]) => (x, y) => {
  const u = (x - c * y) / (1 - a * c), v = (y - a * x) / (1 - a * c), near = 1 + b * u + d * v;
  return [u / near, v / near, near];
};

/** What is between the values of a grid, [[…], …]. */
function between(grid, x, y) {
  const i = Math.max(0, Math.min(grid.length - 2, x | 0)), j = Math.max(0, Math.min(grid[0].length - 2, y | 0)), [f, g] = [x - i, y - j];
  return (grid[i][j] * (1 - g) + grid[i][j + 1] * g) * (1 - f) + (grid[i + 1][j] * (1 - g) + grid[i + 1][j + 1] * g) * f;
}

/**
 * The gray of a canvas under an even light. A shadow would be as dark as the letters elsewhere. `paper` is the light on its small
 * picture, which is `k` times as large, and `isBeside` tells what lies beside the paper there. There is nothing to read.
 * Dark fills stay dark, because the paper is nowhere much darker than `usual`.
 */
function evenGray(canvas, paper, k, usual, isBeside) {
  const { width, height } = canvas, gray = grayOf(canvas), light = new Float32Array(width), lightAt = gridRows({ ...paper, cell: paper.cell / k }, width);
  for (let y = 0, i = 0; y < height; y++) {
    lightAt(y, light);
    for (let x = 0; x < width; x++, i++) gray[i] = isBeside(x * k, y * k) ? 255 : gray[i] * 250 / Math.max(usual * .6, light[x]);
  }
  return gray;
}

/**
 * Follow the lines of the tables on a page → { page, scale, lines, back, there }, or null if it has none. `scale` is the number of
 * pixels for a point, also of the new `page`. This is the canvas itself if there is no shadow on it and its lines are straight, also
 * if all of them lie a little askew. In a scan (`isScan`), a dark place is a filled cell, and not a shadow.
 * `lines` are those that were seen, if they are long or reach from one of these to another: [{ axis, ends }] with the places of both
 * ends, in points. `back(x, y)` leads from a place on the new page to the one on the old, in points, and `there(x, y)` the other way.
 */
export function levelPage(canvas, scale, isScan = false) {
  const { width, height } = canvas, k = Math.min(1, FINE / scale), small = newCanvas(Math.round(width * k), Math.round(height * k)), w = small.width, h = small.height;
  const ctx = small.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(canvas, 0, 0, w, h);
  const gray = grayOf(small), half = Math.max(w, h) / 2, whole = Math.max(width, height) / 2, isLong = ({ steps }) => steps >= LONG;
  small.width = small.height = 0;
  const found = [followLines(gray, h, w, w, 1), followLines(gray, w, h, 1, w)], [columns, rows] = found.map((lines) => lines.filter(isLong));
  if (rows.length < 2 || rows.length + columns.length < 3) return null;

  const spots = [columns, rows].flatMap((lines, axis) => lines.flatMap(({ places }) => places.map(([along, beside]) => (axis ? [along, beside] : [beside, along]))));
  const paper = paperGrid((p) => gray[p], w, h, 32, .96), lit = spots.map(([x, y]) => paper.g[(y / paper.cell | 0) * paper.gw + (x / paper.cell | 0)]).sort((a, b) => a - b);
  const offOf = (path) => { const at = mean(path, ([, y]) => y); return Math.max(...path.map(([, y]) => Math.abs(y - at))); };
  const sides = columns.length > 1 ? [] : sidesOf(rows, w, h), slopes = [rows, [...columns, ...sides]].map((lines) => (lines.length > 1 ? slopesOf(lines, half) : [0, 0]));
  // If there are too few columns to tell how they lean, the page is only turned.
  const leaning = slopes.every(Boolean) ? [...slopes[0], ...(columns.length + sides.length > 1 ? slopes[1] : [-slopes[0][0], 0])] : [0, 0, 0, 0];
  // Paper on a scanner can lie askew, but it is not bent. So all lines drop alike, by `tilt` for each pixel. Later, it is set straight.
  // Where a line meets another one, it can seem to go astray for a few steps.
  const mostlyOff = (places, tilt) => { const at = mean(places, ([x, y]) => y - tilt * x); return places.map(([x, y]) => Math.abs(y - tilt * x - at)).sort((a, b) => a - b)[places.length * .95 | 0]; };
  const isTilted = (tilt) => Math.abs(tilt) < ASKEW && [columns, rows].every((lines, axis) => lines.every(({ places }) => mostlyOff(places, axis ? tilt : -tilt) < 2))
    && sides.every(({ slope, steps }) => Math.abs(slope + tilt) * steps * STEP < 8);
  const tilt = !slopes.every(Boolean) ? 0 : isScan || lit[lit.length * .05 | 0] > LIGHT ? [0, (leaning[0] - leaning[2]) / 2].find(isTilted) : undefined, isLevel = tilt !== undefined;
  const lean = isLevel ? [tilt, 0, -tilt, 0] : leaning, [a, b, c, d] = lean, flat = flatOf(lean);
  const [X, Y] = [w / 2 / half, h / 2 / half], corners = [[-X, -Y], [X, -Y], [X, Y], [-X, Y]].map(([x, y]) => flat(x, y));
  // From very far aside, nobody can read it.
  if (corners.some(([, , near]) => near < .5)) return null;
  const edge = (pick, axis, most) => Math.max(-1.4 * most, Math.min(1.4 * most, pick(...corners.map((corner) => corner[axis]))));
  const [u0, u1, v0, v1] = [edge(Math.min, 0, X), edge(Math.max, 0, X), edge(Math.min, 1, Y), edge(Math.max, 1, Y)];

  // From here on, places are counted in nodes from the top left corner of the new page.
  const node = NODE / half, across = Math.ceil((u1 - u0) / node) + 2, down = Math.ceil((v1 - v0) / node) + 2, points = node * whole / scale;
  const paths = found.map((lines, axis) => lines.map(({ places }) => places.map(([along, beside]) => {
    const [x, y] = axis ? [along, beside] : [beside, along], [u, v] = flat((x - w / 2) / half, (y - h / 2) / half), col = (u - u0) / node, row = (v - v0) / node;
    return axis ? [col, row] : [row, col];
  })));
  const lines = paths.flatMap((list, axis) => list.map((path, i) => ({
    axis,
    isLong: isLong(found[axis][i]),
    isWhole: path.length === found[axis][i].steps,
    isStraight: offOf(path) < (isLevel ? 2 / NODE : 1),
    pos: mean(path, ([, y]) => y) * points,
    min: (path[0][0] - STEP / 2 / NODE) * points,
    max: (path.at(-1)[0] + STEP / 2 / NODE) * points,
  })));
  // Two lines meet where they were not followed quite to the end. A short one without that, or with a gap, is a stroke of letters.
  const meets = (line, at) => lines.find((other) => other.isLong && other.axis !== line.axis && Math.abs(other.pos - at) < (line.isLong ? 4 : 2) && other.min < line.pos + 4 && other.max > line.pos - 4)?.pos;
  const seen = lines.filter(({ isStraight }) => isStraight).map((line) => [line, meets(line, line.min), meets(line, line.max)]).filter(([line, min, max]) => line.isLong || line.isWhole && min != null && max != null)
    .map(([{ axis, pos, ...line }, min = line.min, max = line.max]) => ({ axis, ends: [min, max].map((at) => (axis ? [at, pos] : [pos, at])) }));

  const [bendX, bendY] = paths.map((list, axis) => {
    const long = isLevel ? [] : list.filter((path, i) => isLong(found[axis][i]) && offOf(path) < 1), size = axis ? [across, down] : [down, across];
    return long.length ? bendsOf(long, ...size) : [new Float32Array(size[1]), new Float32Array(size[1])];
  });
  const back = (...point) => {
    const [x, y] = point.map((at) => at / points), u = u0 + (x + between(bendX, y, x)) * node, v = v0 + (y + between(bendY, x, y)) * node, z = 1 - b * u - d * v;
    return [((u + c * v) / z * whole + width / 2) / scale, ((a * u + v) / z * whole + height / 2) / scale];
  };
  if (isLevel) return { page: canvas, scale, lines: seen.map(({ axis, ends }) => ({ axis, ends: ends.map((end) => back(...end)) })), back: (x, y) => [x, y], there: (x, y) => [x, y] };
  const there = (x, y) => {
    const [u, v] = flat((x * scale - width / 2) / whole, (y * scale - height / 2) / whole), col = (u - u0) / node, row = (v - v0) / node;
    return [(col - between(bendX, row, col)) * points, (row - between(bendY, col, row)) * points];
  };

  // Some browsers cannot draw more pixels than the photo has.
  const size = whole * Math.min(1, Math.sqrt(4 * X * Y / (u1 - u0) / (v1 - v0))), page = newCanvas(Math.round((u1 - u0) * size), Math.round((v1 - v0) * size));
  const even = evenGray(canvas, paper, k, lit[lit.length >> 1], besides(gray, w, h, spots));
  const image = page.getContext('2d').createImageData(page.width, page.height), pixels = new Uint32Array(image.data.buffer).fill(0xffffffff), offX = new Float32Array(across), offY = new Float32Array(across);
  for (let py = 0, i = 0; py < page.height; py++) {
    const y = (py + .5) / (node * size);
    for (let col = 0; col < across; col++) [offX[col], offY[col]] = [between(bendX, y, col), between(bendY, col, y)];
    for (let px = 0; px < page.width; px++, i++) {
      const x = (px + .5) / (node * size), col = x | 0, f = x - col;
      const u = u0 + (x + offX[col] * (1 - f) + offX[col + 1] * f) * node, v = v0 + (y + offY[col] * (1 - f) + offY[col + 1] * f) * node, z = 1 - b * u - d * v;
      const sx = (u + c * v) / z * whole + width / 2 - .5, sy = (a * u + v) / z * whole + height / 2 - .5;
      if (!(sx >= 0 && sy >= 0 && sx < width - 1 && sy < height - 1)) continue;
      const at = (sy | 0) * width + (sx | 0), fx = sx % 1, fy = sy % 1;
      const value = Math.round((even[at] * (1 - fx) + even[at + 1] * fx) * (1 - fy) + (even[at + width] * (1 - fx) + even[at + width + 1] * fx) * fy);
      pixels[i] = 0xff000000 | value << 16 | value << 8 | value;
    }
  }
  page.getContext('2d').putImageData(image, 0, 0);
  return { page, scale: size / whole * scale, lines: seen, back, there };
}
