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
  out.slice(1).forEach((next, i) => {
    const piece = out[i];
    // Boxes can reach into each other, and words do not. The gap decides only between a number and its unit.
    if (piece.x0 < next.x0) piece.x1 = Math.min(piece.x1, next.x0);
    piece.spaced = !(/\d$/.test(piece.str) && /^[\uAC00-\uD7A3]/.test(next.str));
  });
  return out;
}

/** The top of a large title can come a second time, as small letters. Where two lines overlap, the larger one counts. */
function dropTwice(lines) {
  const shared = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
  const covers = (line, b) => line[0]?.height > Math.min(b.height, b.room) * 1.2 && line.reduce((sum, a) => sum + shared(a, b), 0) > widthOf(b) * heightOf(b) * .4;
  return lines.map((line) => line.filter((piece) => !lines.some((other) => other !== line && covers(other, piece))));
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
