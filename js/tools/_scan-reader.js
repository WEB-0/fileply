import { lib } from '../core/libs.js';
import { modelChoices, languagesFor } from './_ocr-languages.js';
import { english, localize } from '../lang.js';
import { UserError } from '../core/files.js';
import { spanOf } from './_cv-text.js';

const widthOf = ({ x0, x1 }) => x1 - x0, heightOf = ({ y0, y1 }) => y1 - y0;

/** The height of a line. A speck, or what is left of a table line, can stretch its box, but not its letters. */
function lineHeight(words, box) {
  const heights = words.map(({ bbox }) => heightOf(bbox)).sort((a, b) => a - b);
  const wide = words.reduce((sum, { bbox }) => sum + widthOf(bbox), 0) / words.reduce((sum, { text }) => sum + spanOf(text.trim()), 0);
  const height = heightOf(box);
  if (height > wide * 1.3) return Math.min(heights[heights.length - 1 >> 1], wide * 1.3);
  return height < wide * .5 ? wide * .8 : height;       // A dash is as wide as others, but flat.
}

// The engine cuts a Hangul word into its letters. Its text shows which of them belong together.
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
        for (const side of ['x0', 'y0']) last[side] = Math.min(last[side], box[side]);
        for (const side of ['x1', 'y1']) last[side] = Math.max(last[side], box[side]);
      } else pieces.push({ str, ...box, confidence });
      apart = false;
    }
    if (/^\s/.test(rest)) apart = true;
  }
  // All words of a line stand on one baseline and are as large as the line.
  const base = baseline ? (baseline.y0 + baseline.y1) / 2 : bbox?.y1;
  // No letter is this narrow. It is a speck.
  const out = pieces.map((piece) => ({ ...piece, base: base ?? piece.y1, height: full || heightOf(piece), room: heightOf(bbox ?? piece) }))
    .filter((piece) => piece.str.length > 1 || widthOf(piece) > piece.height * .1);
  // Boxes can reach into each other, and words do not.
  out.slice(1).forEach((next, i) => { if (out[i].x0 < next.x0) out[i].x1 = Math.min(out[i].x1, next.x0); });
  return out;
}

/** The top of a large title can come a second time, as small letters. Where two lines overlap, the larger one counts. */
function dropTwice(lines) {
  const shared = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
  const covers = (line, b) => line[0]?.height > Math.min(b.height, b.room) * 1.2 && line.reduce((sum, a) => sum + shared(a, b), 0) > widthOf(b) * heightOf(b) * .4;
  return lines.map((line) => line.filter((piece) => !lines.some((other) => other !== line && covers(other, piece))));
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
  return {
    pages: pagesRead(file, language),
    async read(canvas) {
      try {
        const data = await Promise.race([recognize(canvas), stopped]);
        return readMarks(canvas, dropTwice((data.lines || []).map(piecesOf)).filter((line) => line.length));
      } catch (error) {
        if (error?.name === 'AbortError') throw error;
        throw new UserError(
          english
            ? localize('OCR failed. Check connectivity or turn off scan recognition.')
            : '글자 인식에 실패했어요. 인터넷 연결을 확인하거나 스캔 인식을 꺼 주세요.',
        );
      }
    },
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
