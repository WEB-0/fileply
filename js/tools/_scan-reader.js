import { lib } from '../core/libs.js';
import { modelChoices, languagesFor } from './_ocr-languages.js';
import { english, localize } from '../lang.js';
import { UserError } from '../core/files.js';

// The engine cuts a Hangul word into its letters. Its text shows which of them belong together.
function piecesOf({ words = [], text = '', bbox, baseline }) {
  const pieces = [];
  let rest = text, apart = true;
  for (const { text: word, bbox: box, confidence } of words) {
    const str = word?.trim();
    if (!str || !box) continue;
    const at = rest.indexOf(str);
    if (at !== 0) apart = true;
    if (at >= 0) rest = rest.slice(at + str.length);
    if (confidence >= 25) {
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
  for (const piece of pieces) Object.assign(piece, { base: base ?? piece.y1, height: bbox ? bbox.y1 - bbox.y0 : piece.y1 - piece.y0 });
  return pieces;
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
export function scanReader(language, progress, file) {
  const workers = [], idle = [];
  async function open() {
    progress(null, english ? localize('Preparing OCR language data…') : '글자 인식 자료를 준비하는 중…');
    const T = await lib.tesseract();
    const worker = await T.createWorker(languagesFor(language), 1, {});
    workers.push(worker);
    return worker;
  }
  return {
    pages: pagesRead(file, language),
    async read(canvas) {
      try {
        const worker = idle.pop() ?? await open();
        const { data } = await worker.recognize(
          canvas,
          {},
          { text: true, blocks: true, hocr: false, tsv: false },
        );
        idle.push(worker);
        return (data.lines || []).map(piecesOf).filter((line) => line.length);
      } catch (error) {
        if (error?.name === 'AbortError') throw error;
        throw new UserError(
          english
            ? localize('OCR failed. Check connectivity or turn off scan recognition.')
            : '글자 인식에 실패했어요. 인터넷 연결을 확인하거나 스캔 인식을 꺼 주세요.',
        );
      }
    },
    async close() {
      await Promise.all(workers.map((worker) => worker.terminate().catch(() => {})));
    },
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
