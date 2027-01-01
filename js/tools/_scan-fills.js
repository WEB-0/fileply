// Cells and boxes of scanned pages that have a fill. The engine does not see the letters in them, so the fill gets as light as the paper.
export const THICK = 4;  // points. What is thicker is no line.
export const DARK = 505; // red, green and blue together. White is 765.
const STEP = 4;          // pixels. Light fills are found in blocks of so many across and down.
const PALE = .89;        // of the paper's light. What is lighter than that can stay. The gray of most table heads is darker.

export const toneOf = (color) => (color & 255) + (color >> 8 & 255) + (color >> 16 & 255);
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

/** The engine can miss letters on a dark fill. Make the fill white, and what is lighter or darker than it dark. */
function lighten(colors, width, { x0, y0, x1, y1, fill }) {
  const each = (off, change) => { for (let y = y0 + off; y < y1 - off; y++) for (let i = y * width + x0 + off; i < y * width + x1 - off; i++) change(toneOf(colors[i]) / 3, i); };
  // On a very dark fill, such as navy, the letters are light. What is darker are the lines between its cells. But strong red and
  // green count as very dark, too, and there, the letters can be black.
  let light = 0, deep = 0;
  each(5, (tone) => { if (tone > (fill + 255) / 2) light++; else if (tone < fill / 2) deep++; });
  const isBlank = fill < 90 && deep <= light;
  each(0, (tone, i) => {
    const value = Math.round(tone > fill ? (255 - tone) / (255 - fill) * 255 : isBlank ? 255 : tone / fill * 255);
    colors[i] = (255 << 24 | value << 16 | value << 8 | value) >>> 0;
  });
}

/**
 * How many pixels of each block are darker than the paper (`tinted`). Some are dark enough for letters (`ink`), and the others are
 * `light`, with `tones` as their sum. The engine looks at each color by itself, and what is dark in one of them is ink to it. So it
 * sees a yellow or orange cell as a black one. Gray cells are paper to it, but there, it errs more often. `strong` are the light pixels
 * that are not pale.
 */
function tintsOf(colors, width, height) {
  // The paper is not always white. This is its level in each color.
  const paper = [0, 8, 16].map((shift) => {
    const counts = new Uint32Array(256);
    for (let i = 0; i < colors.length; i += 7) counts[colors[i] >> shift & 255]++;
    let level = 255, rest = colors.length / 70;
    while (level && (rest -= counts[level]) > 0) level--;
    return level;
  });
  // The share of the paper's light in its darkest color.
  const shareOf = (color) => Math.min((color & 255) / paper[0], (color >> 8 & 255) / paper[1], (color >> 16 & 255) / paper[2]);
  const isTinted = (color) => shareOf(color) < .93, limit = (paper[0] + paper[1] + paper[2]) * .57;
  const cols = Math.ceil(width / STEP), rows = Math.ceil(height / STEP), size = cols * rows;
  const [tinted, ink, light, strong] = Array.from({ length: 4 }, () => new Uint8Array(size));
  const tones = new Uint16Array(size), darkest = new Uint16Array(size).fill(765);
  for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i++) if (isTinted(colors[i])) {
    const at = (y / STEP | 0) * cols + (x / STEP | 0), tone = toneOf(colors[i]);
    tinted[at]++;
    if (tone < darkest[at]) darkest[at] = tone;
    if (tone < limit) ink[at]++;
    else {
      light[at]++;
      tones[at] += tone;
      if (shareOf(colors[i]) < PALE) strong[at]++;
    }
  }
  return { paper, cols, rows, size, tinted, ink, light, strong, tones, darkest, isTinted };
}

/** The blocks in squares that are full of such pixels, with so many blocks a side → 1 for each */
function squaresOf(counts, { cols, rows, size }, side) {
  const full = new Uint8Array(size), found = new Uint8Array(size);
  for (let y = 1; y < rows; y++) for (let x = 1, at = y * cols + 1; x < cols; x++, at++) if (counts[at] > STEP * STEP * .9) {
    full[at] = Math.min(side, 1 + Math.min(full[at - 1], full[at - cols], full[at - cols - 1]));
    if (full[at] === side) for (let v = 0; v < side; v++) found.fill(1, at - v * cols - side + 1, at - v * cols + 1);
  }
  return found;
}

/**
 * Whether an area of blocks is a cell or a box with dark letters. Its edges run on across or down the page, and those of a drawing do
 * not. A photo has dark areas, which are thicker than letters. White letters are read by the engine itself. If they are as light as
 * the paper, the fill goes on beyond its edge around them, and nothing is darker there. If they are not, they still are lighter than it.
 * So is a thin white line between two cells, but it is long or goes from edge to edge.
 */
function isBox(area, { cols, tones, light, strong, darkest }, isIn, isSolid, scale) {
  const sumOf = (list, among = area) => among.reduce((sum, at) => sum + list[at], 0), fill = sumOf(tones) / sumOf(light);
  const sides = [[1, cols], [-1, cols], [cols, 1], [-cols, 1]], isEdge = (at, off) => isIn[at] && !isIn[at + off];
  const isPale = (at) => isIn[at] && tones[at] > light[at] * fill * 1.1;
  const isLine = (at, off) => {
    let [from, to] = [at, at];
    while (isPale(from - off)) from -= off;
    while (isPale(to + off)) to += off;
    return (to - from) / off * STEP > 30 * scale || !isIn[from - off] && !isIn[to + off];
  };
  let edges = 0, straight = 0, white = 0;
  for (const at of area) {
    const open = sides.filter(([off]) => isEdge(at, off));
    if (!open.length && isPale(at) && !isLine(at, 1) && !isLine(at, cols)) white++;
    for (const [off, along] of open) {
      edges++;
      if (!isEdge(at + along, off)) continue;
      straight++;
      // Where the fill goes on at once, it is such a line, too. What goes on can also be a dark line, which is a block or two wide.
      if (!isEdge(at - along, off) || isIn[at + 2 * off] || isIn[at + 3 * off]) continue;
      const beyond = [2, 3, 4, 5, 6, 7, 8].flatMap((k) => [-along, 0, along].map((beside) => at + k * off + beside));
      if (sumOf(strong, beyond) > beyond.length * STEP * STEP / 2 && !beyond.some((at) => darkest[at] < fill * .85)) white++;
    }
  }
  return straight >= edges * .75 && sumOf(isSolid) <= area.length * .05 && white * STEP <= 4 * scale;
}

/** The blocks of all light fills, which can have any shape → 1 for each, or nothing if there are none */
function lightFills(tints, scale) {
  const { cols, size, tinted, ink, light, strong } = tints, sideOf = (points) => Math.ceil(points * scale / STEP);
  // Somewhere, a fill is free of letters. A letter in heavy type is not as large. From there, it goes on under the letters, also where
  // it is a little lighter.
  const isFree = squaresOf(light, tints, sideOf(8)), isIn = squaresOf(tinted, tints, sideOf(THICK + 1)), isSolid = squaresOf(ink, tints, sideOf(THICK + 1));
  const isSeen = new Uint8Array(size), isFill = new Uint8Array(size);
  let any = false;
  for (let from = 0; from < size; from++) if (isFree[from] && strong[from] > STEP * STEP / 2 && !isSeen[from]) {
    const area = [from];
    isSeen[from] = 1;
    for (const at of area) for (const beside of [at - 1, at + 1, at - cols, at + cols]) if (isIn[beside] && !isSeen[beside]) {
      isSeen[beside] = 1;
      area.push(beside);
    }
    if (!isBox(area, tints, isIn, isSolid, scale)) continue;
    any = true;
    for (const at of area) isFill[at] = 1;
  }
  return any ? isFill : null;
}

/**
 * Make light fills as light as the paper, and keep what is on them as dark as it was beside them → whether there are any. If they were
 * lighter, the engine would see less of what is on the paper.
 */
function bleach(colors, width, height, scale) {
  const tints = tintsOf(colors, width, height), { paper, cols, rows, light, tones, isTinted } = tints, isFill = lightFills(tints, scale);
  if (!isFill) return false;
  // The tone of a fill is that around each of its blocks. Its edge lies within the blocks beside them.
  const [tonesIn, lightIn] = [tones, light].map((list) => {
    const sums = new Float64Array((cols + 1) * (rows + 1));
    for (let y = 0; y < rows; y++) for (let x = 0, row = 0; x < cols; x++) {
      if (isFill[y * cols + x]) row += list[y * cols + x];
      sums[(y + 1) * (cols + 1) + x + 1] = sums[y * (cols + 1) + x + 1] + row;
    }
    return (x, y, off) => {
      const [x0, y0, x1, y1] = [Math.max(0, x - off), Math.max(0, y - off) * (cols + 1), Math.min(cols, x + off + 1), Math.min(rows, y + off + 1) * (cols + 1)];
      return sums[y1 + x1] - sums[y0 + x1] - sums[y1 + x0] + sums[y0 + x0];
    };
  });
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const off = isFill[y * cols + x] ? Math.ceil(5 * scale / STEP) : 1, count = lightIn(x, y, off), fill = tonesIn(x, y, off) / count;
    if (count) for (let v = y * STEP; v < Math.min(height, (y + 1) * STEP); v++) for (let i = v * width + x * STEP; i < v * width + Math.min(width, (x + 1) * STEP); i++) if (isTinted(colors[i])) {
      const share = Math.min(1, toneOf(colors[i]) / fill), [red, green, blue] = paper.map((level) => Math.round(share * level));
      colors[i] = (255 << 24 | blue << 16 | green << 8 | red) >>> 0;
    }
  }
  return true;
}

/** The pixels of a drawn page and its dark areas. There are `scale` pixels for a point. */
export function areasOf(page, scale) {
  const image = pixelsOf(page), colors = new Uint32Array(image.data.buffer), tone = new Uint16Array(colors.length);
  for (let i = 0; i < tone.length; i++) tone[i] = toneOf(colors[i]);
  return { image, colors, tone, ...darkAreas(tone, page.width, page.height, scale) };
}

/** Take all fills off such a page → whether there are any */
export function clearFills({ colors, fills }, width, height, scale) {
  for (const fill of fills) lighten(colors, width, fill);
  return bleach(colors, width, height, scale) || fills.length > 0;
}
