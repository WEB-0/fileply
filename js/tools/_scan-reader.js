import { lib } from '../core/libs.js';
import { modelChoices, languagesFor } from './_ocr-languages.js';
import { english, localize } from '../lang.js';
import { UserError } from '../core/files.js';

// One lazy worker per export. Run only on rendered pages needing recognition.
export function scanReader(language, progress) {
  let worker;
  return {
    async read(canvas) {
      try {
        if (!worker) {
          progress(null, english ? localize('Preparing OCR language data…') : '글자 인식 자료를 준비하는 중…');
          const T = await lib.tesseract();
          worker = await T.createWorker(languagesFor(language), 1, {});
        }
        const { data } = await worker.recognize(
          canvas,
          {},
          { text: true, blocks: true, hocr: false, tsv: false },
        );
        return (data.lines || [])
          .map((line) =>
            (line.words || [])
              .filter((w) => w.bbox && w.text?.trim())
              .map((w) => ({
                str: w.text.trim(),
                ...w.bbox,
                confidence: w.confidence,
              })),
          )
          .filter((line) => line.length);
      } catch {
        throw new UserError(
          english
            ? localize('OCR failed. Check connectivity or turn off scan recognition.')
            : '글자 인식에 실패했어요. 인터넷 연결을 확인하거나 스캔 인식을 꺼 주세요.',
        );
      }
    },
    async close() {
      if (worker) await worker.terminate().catch(() => {});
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
