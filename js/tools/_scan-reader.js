import { lib } from '../core/libs.js';
import { modelChoices, languagesFor } from './_ocr-languages.js';
import { english, localize } from '../lang.js';
import { UserError } from '../core/files.js';
import { median, spanOf } from './_cv-text.js';

const widthOf = ({ x0, x1 }) => x1 - x0, heightOf = ({ y0, y1 }) => y1 - y0;
const sharedWidth = (a, b) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), sharedHeight = (a, b) => Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
/** Whether some boxes cover much of another one. */
const cover = (boxes, box) => boxes.reduce((sum, other) => sum + Math.max(0, sharedWidth(other, box)) * Math.max(0, sharedHeight(other, box)), 0) > widthOf(box) * heightOf(box) * .4;
const isText = ({ str }) => /[\p{L}\p{N}]/u.test(str);

/** The height of a line. A speck, or what is left of a table line, can stretch its box, but not its letters. */
function lineHeight(words, box) {
  const heights = words.map(({ bbox }) => heightOf(bbox)).sort((a, b) => a - b);
  const wide = words.reduce((sum, { bbox }) => sum + widthOf(bbox), 0) / words.reduce((sum, { text }) => sum + spanOf(text.trim()), 0);
  const height = heightOf(box);
  if (height > wide * 1.3) return Math.min(heights[heights.length - 1 >> 1], wide * 1.3);
  return height < wide * .5 ? wide * .8 : height;       // A dash is as wide as others, but flat.
}

/** The box around some others. */
const around = (boxes) => ({ x0: Math.min(...boxes.map(({ x0 }) => x0)), y0: Math.min(...boxes.map(({ y0 }) => y0)), x1: Math.max(...boxes.map(({ x1 }) => x1)), y1: Math.max(...boxes.map(({ y1 }) => y1)) });

/**
 * A row of a table can have one line in this cell and two in the next. The engine takes a word of those two for one of the
 * row. But most of its letters stand higher or lower, not like a comma or a small raised digit. → what stands on the line,
 * above it and below it. Without letters, like the dashes beside the number of a page, nobody knows where a line is.
 */
function partRows(pieces, { x0 = 0, x1 = 0, y0, y1 }, height) {
  const sideOf = (piece) => {
    const base = y0 + (y1 - y0) * (x1 > x0 ? ((piece.x0 + piece.x1) / 2 - x0) / (x1 - x0) : 0), at = (side) => median(piece.letters.map((box) => box[side]));
    const moved = [at('y0') - base + height, at('y1') - base];
    return Math.sign(Math.min(...moved.map(Math.abs)) > height * .4 && moved[0] * moved[1] > 0 ? moved[0] : 0);
  };
  const rows = [0, -1, 1].map((side) => pieces.filter((piece) => sideOf(piece) === side));
  return rows[0].some(isText) ? rows : [pieces];
}

// The engine cuts a Hangul word into its letters. Its text shows which of them belong together. → lines of words
function piecesOf({ words = [], text = '', bbox, baseline }) {
  const pieces = [], sure = words.filter((word) => word.text?.trim() && word.bbox && word.confidence >= 25);
  const full = bbox && sure.length ? lineHeight(sure, bbox) : 0;
  // The engine is often right about a word that it is not sure of. Left out, nobody would notice that it is missing.
  const trust = sure.reduce((sum, { confidence }) => sum + confidence, 0) / sure.length > 50;
  const isWord = (str, box) => trust && /[\p{L}\p{N}]/u.test(str) && heightOf(box) > full * .5 && widthOf(box) > full * .1;
  let rest = text, apart = true;
  for (const { text: word, bbox: box, confidence } of words) {
    const str = word?.trim();
    if (!str || !box) continue;
    const at = rest.indexOf(str);
    if (at !== 0) apart = true;
    if (at >= 0) rest = rest.slice(at + str.length);
    if (confidence >= 25 || isWord(str, box)) {
      const last = pieces.at(-1);
      if (last && !apart) {
        last.confidence = (last.confidence * last.str.length + confidence * str.length) / (last.str.length + str.length);
        last.str += str;
        last.letters.push(...Array(str.length).fill(box));
        for (const side of ['x0', 'y0']) last[side] = Math.min(last[side], box[side]);
        for (const side of ['x1', 'y1']) last[side] = Math.max(last[side], box[side]);
      } else pieces.push({ str, ...box, confidence, letters: Array(str.length).fill(box) });
      apart = false;
    }
    if (/^\s/.test(rest)) apart = true;
  }
  // All words of a line stand on one baseline and are as large as the line.
  const [line, ...others] = baseline && full ? partRows(pieces, baseline, full) : [pieces];
  const rows = others.filter((row) => row.length).map((row) => {
    const box = around(row), height = Math.min(full, lineHeight(row.map((piece) => ({ text: piece.str, bbox: piece })), box));
    // Hangul reaches a little below its baseline.
    return { row, box, height, isApart: true, base: median(row.flatMap(({ letters }) => letters).map(({ y1 }) => y1)) - (row.some(({ str }) => /[\uAC00-\uD7A3]/.test(str)) ? height * .09 : 0) };
  });
  const base = baseline ? (baseline.y0 + baseline.y1) / 2 : bbox?.y1;
  return [{ row: line, box: rows.length ? around(line) : bbox, height: full, base }, ...rows].map(({ row, box, height, base, isApart = false }) => {
    // No letter is this narrow. It is a speck.
    const out = row.map((piece) => ({ ...piece, isApart, base: base ?? piece.y1, height: height || heightOf(piece), room: heightOf(box ?? piece) }))
      .filter((piece) => piece.str.length > 1 || widthOf(piece) > piece.height * .1);
    // Boxes can reach into each other, and words do not.
    out.slice(1).forEach((next, i) => { if (out[i].x0 < next.x0) out[i].x1 = Math.min(out[i].x1, next.x0); });
    return out;
  });
}

/**
 * The top of a large title can come a second time, as small letters. Where two lines overlap, the larger one counts, and a
 * sign is a part of the word there. If both are as large, the engine shared out the parts of the letters among them. So
 * mark what it read `twice`, because nothing there is sure.
 */
function dropTwice(lines) {
  const covers = (line, b) => (line[0]?.height > Math.min(b.height, b.room) * 1.2 || !isText(b)) && cover(line.filter(isText), b);
  const once = lines.map((line) => line.filter((piece) => !lines.some((other) => other !== line && covers(other, piece)))).filter((line) => line.length);
  return once.map((line) => line.map((piece) => ({ ...piece, twice: once.some((other) => other !== line && other.some((a) => cover([a], piece) || cover([piece], a))) })));
}

/**
 * Where the engine mixed up the lines of two cells, is not sure, or saw no line in the place of drawn `letters`
 * → [{ x0, y0, x1, y1, base, pieces }]. What it read there are the pieces. The page tells the baseline of its drawn letters.
 */
function doubtsOf(lines, letters) {
  const out = [], all = lines.flat(), least = (a, b) => Math.min(heightOf(a), heightOf(b));
  const boxOf = ({ x0, x1, letters: boxes }) => ({ x0, x1, y0: median(boxes.map((box) => box.y0)), y1: median(boxes.map((box) => box.y1)) });
  const add = (box, pieces) => {
    let place = { ...box, pieces };
    for (let i = 0; i < out.length;) {
      const other = out[i], beside = sharedHeight(place, other) > least(place, other) * .5 && sharedWidth(place, other) > -least(place, other);
      if (!beside && !(sharedHeight(place, other) > 0 && sharedWidth(place, other) > Math.min(widthOf(place), widthOf(other)) * .5)) { i++; continue; }
      place = { ...around([place, other]), base: place.base === other.base ? place.base : undefined, pieces: [...new Set([...other.pieces, ...place.pieces])] };
      out.splice(i, 1);
      i = 0;
    }
    out.push(place);
  };
  for (const { ink, y, bottom } of letters) {
    const place = { y0: y, y1: bottom, base: bottom - (bottom - y) * .2 }, sharedWith = (piece) => sharedHeight(boxOf(piece), place), unread = [];
    // Some programs cut the pictures into strips, and one of them can hold only the lower ends of the letters.
    const isHere = (piece) => (bottom - y < piece.height * .6 ? sharedWith(piece) > 0 : piece.base - piece.height * .2 > y && piece.base - piece.height * .2 < bottom);
    const here = all.filter(isHere), others = all.filter((piece) => !isHere(piece) && sharedWith(piece) > least(boxOf(piece), place) * .5);
    for (const run of ink) {
      const middle = (run.x0 + run.x1) / 2, last = unread.at(-1);
      if (widthOf(run) < (bottom - y) * .12 || here.some(({ x0, x1, height }) => x0 - height * .2 < middle && middle < x1 + height * .2)) continue;
      // One letter alone tells the engine little.
      if (last && !here.some(({ x0, x1 }) => x1 > last.x1 && x0 < run.x0)) last.x1 = run.x1;
      else unread.push({ ...run });
    }
    // A word there can count for the line above or below.
    for (const run of unread) add({ ...place, ...run }, others.filter((piece) => sharedWidth(piece, run) > 0));
  }
  const known = new Set(out.flatMap(({ pieces }) => pieces));
  for (const piece of all) if (!known.has(piece)) {
    // A sign can be all that the engine saw of a word.
    const box = boxOf(piece), isUnsure = piece.confidence < 80 && (isText(piece) || widthOf(piece) > spanOf(piece.str) * piece.height * 1.5);
    if (piece.isApart || piece.twice || isUnsure || heightOf(box) > piece.height * 1.5) add(box, [piece]);
  }
  return out.filter((place) => heightOf(place) > 8 && widthOf(place) > heightOf(place) * .3);
}

/** Read places of a page again, each as a line of its own on a new sheet, where nothing is beside it → lines for each */
async function readAgain(canvas, places, zoom, look) {
  const room = 24, sheet = document.createElement('canvas'), context = sheet.getContext('2d');
  let next = room;
  const areas = places.map((place) => {
    const edge = Math.round(heightOf(place) * .12), from = { x: Math.floor(place.x0) - edge, y: Math.floor(place.y0) - edge };
    const area = { from, w: Math.ceil(widthOf(place)) + edge * 2, h: Math.ceil(heightOf(place)) + edge * 2, top: next };
    next += Math.ceil(area.h * zoom) + room * 2;
    return area;
  });
  // The canvas of a phone holds no more. What does not fit stays as it was read first.
  const width = Math.ceil(Math.max(...areas.map(({ w }) => w)) * zoom) + room * 4;
  Object.assign(sheet, { width, height: Math.min(next, 12000, Math.floor(16e6 / width)) });
  context.fillStyle = 'white';
  context.fillRect(0, 0, sheet.width, sheet.height);
  for (const { from, w, h, top } of areas) context.drawImage(canvas, from.x, from.y, w, h, room * 2, top, w * zoom, h * zoom);
  try {
    const read = await look(sheet);
    return areas.map(({ from, h, top }) => read.filter(([{ base }]) => base > top && base < top + h * zoom + room).map((line) => line.map((piece) => {
      const [atX, atY] = [(x) => (x - room * 2) / zoom + from.x, (y) => (y - top) / zoom + from.y];
      return { ...piece, x0: atX(piece.x0), x1: atX(piece.x1), y0: atY(piece.y0), y1: atY(piece.y1), base: atY(piece.base), height: piece.height / zoom, room: piece.room / zoom, isApart: false, again: true };
    })));
  } finally { sheet.width = sheet.height = 0; }
}

/**
 * What was read at the second look replaces the words that stood there, if the engine is surer of it. Parts of the words
 * beside them can be on the sheet, too. They do not count. `first` keeps how sure the engine was.
 */
function settle(lines, places, again) {
  const textOf = (pieces) => pieces.map(({ str }) => str).join(' ').replace(/(?<=\p{L}) (?=\p{L})/gu, ''), lettersOf = (pieces) => textOf(pieces).replace(/[^\p{L}\p{N}]/gu, '');
  const mean = (pieces, valueOf) => pieces.reduce((sum, piece) => sum + valueOf(piece) * piece.str.length, 0) / pieces.reduce((sum, { str }) => sum + str.length, 0);
  const sureOf = (pieces) => (pieces.length ? mean(pieces, ({ confidence, twice, isApart }) => confidence * (twice ? .5 : isApart ? .9 : 1)) : 0);
  const meet = (a, b) => cover([a], b) || cover([b], a), known = lines.flat().filter(isText);
  const gone = new Set(), found = places.flatMap(({ pieces, base }, i) => {
    const others = known.filter((piece) => !pieces.includes(piece)), isNew = (word) => (isText(word) || !pieces.length || pieces.some((piece) => meet(piece, word))) && !others.some((other) => meet(other, word));
    const better = again[i].map((line) => line.filter(isNew)).filter((line) => line.some(isText) && sureOf(line) > 60), now = better.flat();
    // What is left of mixed up letters goes with them. But a word can be sure even if another one reaches over it.
    const before = pieces.filter((piece) => now.some((word) => meet(word, piece)) || piece.twice && piece.confidence < 70);
    if (!better.length || sureOf(now) < sureOf(before)) {
      if (base === undefined || !pieces.length) return [];
      pieces.forEach((piece) => gone.add(piece));
      return [pieces.map((piece) => ({ ...piece, base }))];
    }
    // The same letters without a sign or a space between numbers are not better, but they are sure now.
    if (lettersOf(now) === lettersOf(before) && textOf(now).length < textOf(before).length) {
      for (const piece of before) piece.twice = false;
      return [];
    }
    before.forEach((piece) => gone.add(piece));
    // One line stays where it was. On the sheet, a quotation mark at its start can lift it.
    const [{ height, room } = {}] = before, line = base ?? (before.some((piece) => piece.isApart || piece.base !== before[0].base) ? undefined : before[0]?.base);
    const settled = better.length === 1 && line !== undefined && { base: line, ...height && base === undefined && { height, room } };
    const first = before.length ? mean(before, ({ confidence }) => confidence) : undefined;
    return better.map((words) => words.map((word) => ({ ...word, first, ...settled })));
  });
  // Two places can reach over the same word, and what was a sign is a part of one now.
  const all = found.flat(), isSpare = (piece) => all.some((other) => other !== piece && (!piece.again || other.str.length > piece.str.length) && cover([other], piece));
  const out = lines.map((line) => line.filter((piece) => !gone.has(piece) && !isSpare(piece)));
  for (const line of found) {
    const words = line.filter((piece) => !isSpare(piece)), [{ base, height }] = line, off = ([word]) => Math.abs(word.base - base);
    // What belongs to a line that was there is as large as that one, and stands on its baseline.
    const [home] = out.filter((other) => other.length && off(other) < height * .25 && Math.abs(other[0].height / height - 1) < .35).sort((a, b) => off(a) - off(b));
    if (home) home.push(...words.map((word) => ({ ...word, base: home[0].base, height: home[0].height, room: home[0].room })));
    else out.push(words);
  }
  return out.filter((line) => line.length).map((line) => line.sort((a, b) => a.x0 - b.x0));
}

/** Where a strip of the page has ink, column by column or row by row → [[from, to]]. Paper has one colour, whichever it is. A letter has two. */
function runsOf({ data, width, height }, byRow = false) {
  const [count, across, step, next] = byRow ? [height, width, width, 1] : [width, height, 1, width];
  const contrast = Array.from({ length: count }, (_, i) => {
    const light = Array.from({ length: across }, (_, j) => {
      const at = (i * step + j * next) * 4;
      return data[at] * .3 + data[at + 1] * .59 + data[at + 2] * .11;
    }).sort((a, b) => a - b);
    // One dark or bright point is a speck.
    return (light.at(-2) ?? 0) - (light[1] ?? 0);
  });
  const least = Math.max(35, contrast.reduce((a, b) => Math.max(a, b), 0) * .35), runs = [];
  contrast.forEach((value, i) => {
    if (value <= least) return;
    if (i && contrast[i - 1] > least) runs.at(-1)[1]++;
    else runs.push([i, i + 1]);
  });
  return runs;
}

/**
 * The engine knows better what the words are than where they are: the “4” of “14 days” can count for the word after it. So
 * share out the ink of the line among its words. Each one stays near to its box, and becomes as wide as its letters ask
 * for, and little ink is left over. But a word that is wide enough takes no letter that nobody read.
 */
function placeWords(context, line) {
  const { height } = line[0], far = height * 3;
  const from = Math.max(0, Math.floor(line[0].x0 - height)), to = Math.min(context.canvas.width, Math.ceil(line.at(-1).x1 + height));
  if (to <= from) return;
  // Words without a gap between them can still be parted where the engine did it.
  const cuts = line.slice(1).map((next, i) => Math.round((line[i].x1 + next.x0) / 2));
  const strip = context.getImageData(from, Math.max(0, Math.round(line[0].base - height * .95)), to - from, Math.max(1, Math.round(height * 1.1)));
  const runs = runsOf(strip).map((run) => run.map((x) => from + x)).flatMap(([x0, x1]) => {
    const at = [...new Set([x0, ...cuts.filter((cut) => x0 < cut && cut < x1), x1])].sort((a, b) => a - b);
    return at.slice(1).map((end, i) => ({ x0: at[i], x1: end, isCut: i > 0 }));
  });
  const letters = line.flatMap((word) => Array([...word.str].length).fill(widthOf(word) / spanOf(word.str))).sort((a, b) => a - b), unit = letters[letters.length >> 1];
  const unread = runs.reduce((sums, run) => [...sums, sums.at(-1) + widthOf(run) * 2.3], [0]);
  // The least cost with the words so far on the first runs, for each number of runs.
  let costs = [0, ...runs.map(() => Infinity)];
  const steps = line.map(({ str, x0, x1 }) => {
    const wide = spanOf(str) * unit - height * .08, ends = [], next = costs.map((cost) => cost + height * 1.5);
    runs.forEach((first, k) => {
      if (Math.abs(first.x0 - x0) > far) return;
      let start = Infinity, before;
      for (let q = 0; q <= k; q++) {
        const cost = costs[q] + unread[k] - unread[q];
        if (cost < start) [start, before] = [cost, q];
      }
      if (first.isCut) start += height / 2;
      for (let j = k; j < runs.length && runs[j].x1 - x1 <= far; j++) {
        const cut = runs[j + 1]?.isCut ? height / 2 : 0;
        const cost = start + cut + Math.abs(first.x0 - x0) + Math.abs(runs[j].x1 - x1) + Math.abs(runs[j].x1 - first.x0 - wide) * 1.3;
        if (cost < next[j + 1]) {
          next[j + 1] = cost;
          ends[j + 1] = { x0: first.x0, before };
        }
      }
    });
    costs = next;
    return ends;
  });
  let used = costs.reduce((best, cost, i) => (cost - unread[i] < costs[best] - unread[best] ? i : best), 0);
  for (let i = line.length - 1; i >= 0; i--) {
    const step = steps[i][used];
    if (!step) continue;      // What has no ink of its own stays where the engine saw it.
    line[i].x0 = step.x0;
    line[i].x1 = runs[used - 1].x1;
    used = step.before;
  }
}

/** The height of the Hangul letters in a line. Brackets, commas and what is left of a table line reach further than they do. */
function letterHeight(context, line) {
  const { base, height } = line[0], top = Math.max(0, Math.round(base - height * 1.3)), middle = base - height * .4 - top;
  const heights = line.flatMap(({ str, x0, x1 }) => {
    if (!/^[\uAC00-\uD7A3]{2,}$/.test(str)) return [];
    const left = Math.max(0, Math.round(x0)), rows = runsOf(context.getImageData(left, top, Math.max(1, Math.round(x1) - left), Math.max(1, Math.round(height * 1.8))), true);
    // The parts of a letter can stand apart, but not as far as the next line.
    const parts = rows.reduce((out, [from, to]) => {
      if (out.length && from - out.at(-1)[1] < height * .1) out.at(-1)[1] = to;
      else out.push([from, to]);
      return out;
    }, []);
    const letters = parts.find(([from, to]) => from - height * .25 < middle && middle < to + height * .25);
    return letters ? Array(str.length).fill(letters[1] - letters[0]) : [];
  }).sort((a, b) => a - b);
  return heights[heights.length >> 1] ?? Infinity;
}

/** “□” or “○”, if a hollow shape as wide as high stands alone in the strip. → { mark, x0, x1, next } in columns of it */
function shapeIn({ data, width, height }, size) {
  const dark = (x, y) => { const i = (y * width + x) * 4; return data[i] + data[i + 1] + data[i + 2] < 420; };
  const within = (x0, x1, y0, y1) => {
    let count = 0;
    for (let y = Math.round(y0); y < y1; y++) for (let x = Math.round(x0); x < x1; x++) if (dark(x, y)) count++;
    return count;
  };
  const inked = Array.from({ length: width }, (_, x) => within(x, x + 1, 0, height) > 0);
  for (let x0 = 0, x1; x0 < width; x0 = x1 + 1) {
    x1 = x0;
    while (inked[x1]) x1++;
    const w = x1 - x0;
    if (!x0 || x1 >= width || w < size * .3 || w > size * 1.4) continue;
    let y0 = 0, y1 = height;
    while (!within(x0, x1, y0, y0 + 1)) y0++;
    while (!within(x0, x1, y1 - 1, y1)) y1--;
    const h = y1 - y0, edge = Math.max(2, w * .2);
    if (!y0 || y1 >= height || Math.abs(w - h) > w * .15) continue;
    // There is a word space on both sides. “○○초등학교” is a name.
    const gap = Math.round(size * .35);
    if (x1 + gap > width || inked.slice(Math.max(0, x0 - gap), x0).some(Boolean) || inked.slice(x1, x1 + gap).some(Boolean)) continue;
    if (within(x0 + w * .3, x1 - w * .3, y0 + h * .3, y1 - h * .3)) continue;
    const middle = [[x0 + w * .4, x1 - w * .4, y0, y0 + edge], [x0 + w * .4, x1 - w * .4, y1 - edge, y1], [x0, x0 + edge, y0 + h * .4, y1 - h * .4], [x1 - edge, x1, y0 + h * .4, y1 - h * .4]];
    if (!middle.every((area) => within(...area))) continue;
    const corner = Math.max(1, w * .1), corners = [[x0, y0], [x1 - corner, y0], [x0, y1 - corner], [x1 - corner, y1 - corner]].filter(([x, y]) => within(x, x + corner, y, y + corner)).length;
    if (corners === 4 || corners === 0) return { mark: corners ? '□' : '○', x0, x1, next: inked.indexOf(true, x1) < 0 ? width : inked.indexOf(true, x1) };
  }
  return null;
}

/**
 * The boxes and circles that begin the lines of a Korean document are no letters to the engine, which reads “[0” or “[J”.
 * So look at what is drawn there. And the dashes beside the number of a page are no equals signs.
 */
function readMarks(canvas, lines) {
  const context = canvas.getContext('2d', { willReadFrequently: true });
  for (const line of lines) {
    placeWords(context, line);
    const size = Math.min(line[0].height, letterHeight(context, line) * 1.02);
    for (const piece of line) piece.height = size;
    // The engine tells where a word ends. But Word leaves some room between a number and its unit, too. A space is wider.
    line.slice(1).forEach((next, i) => {
      const isUnit = /\d$/.test(line[i].str) && /^[\uAC00-\uD7A3]/.test(next.str);
      line[i].spaced = !isUnit || next.x0 - line[i].x1 > line[i].height * .45;
    });
    const [{ x0, base, height }] = line, left = Math.max(0, Math.round(x0 - height * 2.5)), top = Math.max(0, Math.round(base - height * 1.25));
    const strip = context.getImageData(left, top, Math.max(1, Math.round(x0 + height * 1.8) - left), Math.max(1, Math.round(height * 1.7)));
    const found = shapeIn(strip, height);
    if (found) {
      const box = { x0: left + found.x0, x1: left + found.x1 }, past = box.x1 + height * .1, next = left + found.next;
      const rest = line.flatMap((piece) => {
        if (piece.x0 >= past) return [piece];
        // The engine can take the shape and the word after it for one word.
        const unit = widthOf(piece) / spanOf(piece.str);
        let at = piece.x0;
        const kept = [...piece.str].filter((c) => (at += spanOf(c) * unit) - spanOf(c) * unit / 2 > past).join('');
        return kept ? [{ ...piece, str: kept, x0: Math.max(piece.x0, Math.min(next, piece.x1 - 1)) }] : [];
      });
      line.splice(0, line.length, { ...line[0], ...box, str: found.mark, confidence: 90, spaced: true }, ...rest);
    }
    if (/^=\s*\d+\s*=$/.test(line.map(({ str }) => str).join(' '))) for (const piece of line) piece.str = piece.str.replace(/=/g, '-');
  }
  return lines;
}

const wordsIn = ({ lines = [] }) => lines.flatMap(piecesOf).filter((line) => line.length);

/**
 * The words of a page, line by line. `data` is what the engine read there, and `look` gives what it reads at a second look.
 * `letters` are the places of the letters, if only some of them are pictures.
 */
export async function readWords(canvas, data, look, letters) {
  const lines = dropTwice(wordsIn(data)), places = doubtsOf(lines, letters ?? []);
  // Small letters of a scan are easier to read if they are larger. A page with drawn letters comes sharp enough.
  const again = places.length ? await readAgain(canvas, places, letters ? 1 : 1.5, async (sheet) => wordsIn(await look(sheet))) : [];
  return readMarks(canvas, settle(lines, places, again));
}

// Reading a page takes seconds. Keep it while its file is open, for the other formats.
const files = new WeakMap();
function pagesRead(file, language) {
  if (!file) return new Map();
  if (!files.has(file)) files.set(file, new Map());
  const languages = files.get(file);
  if (!languages.has(language)) languages.set(language, new Map());
  return languages.get(language);
}

// Lazy workers for one export. Run only on rendered pages needing recognition.
export function scanReader(language, progress, file, signal) {
  const workers = [], idle = [];
  // End the thread itself. The engine's own `terminate` fails while a page is still on its way there.
  const close = async () => { for (const engine of workers) (engine.worker ?? engine).terminate(); };
  // A page takes seconds, and an engine that was ended never answers. Stopping ends both at once.
  const stopped = new Promise((_, reject) => signal?.addEventListener('abort', () => {
    reject(signal.reason);
    close();
  }, { once: true }));
  stopped.catch(() => {});
  async function open() {
    progress(null, english ? localize('Preparing OCR language data…') : '글자 인식 자료를 준비하는 중…');
    const T = await lib.tesseract();
    const worker = await T.createWorker(languagesFor(language), 1, {});
    workers.push(worker);
    return worker;
  }
  async function recognize(canvas) {
    const worker = idle.pop() ?? await open();
    // The data of the engine may arrive only after the stop.
    if (signal?.aborted) return close();
    const { data } = await worker.recognize(
      canvas,
      {},
      { text: true, blocks: true, hocr: false, tsv: false },
    );
    idle.push(worker);
    return data;
  }
  const look = async (canvas) => (await Promise.race([recognize(canvas), stopped])) ?? {};
  const explained = (work) => async (...given) => {
    try {
      return await work(...given);
    } catch (error) {
      if (error?.name === 'AbortError') throw error;
      throw new UserError(
        english
          ? localize('OCR failed. Check connectivity or turn off scan recognition.')
          : '글자 인식에 실패했어요. 인터넷 연결을 확인하거나 스캔 인식을 꺼 주세요.',
      );
    }
  };
  return {
    pages: pagesRead(file, language),
    /** What the engine reads on a canvas, as it gives it. */
    look: explained(look),
    /** The words of a page, line by line. `data` is what the engine read there, if that is known. */
    read: explained(async (canvas, letters, data) => readWords(canvas, data ?? await look(canvas), look, letters)),
    close,
  };
}
export const recognitionField = {
  type: 'select',
  id: 'recognize',
  default: 'off',
  label: english ? localize('Scan recognition') : '스캔 글자 인식',
  choices: [
    ['off', english ? localize('Off') : '사용 안 함'],
    ...modelChoices,
  ],
  hint: english
    ? localize('Downloads OCR data on first use. Check recognized text and numbers.')
    : '처음 사용할 때 인식 자료를 받아요. 글자와 숫자는 결과를 대조해 주세요.',
};
