import { t } from './_studio.js';
import { openDoc, rasterizePdf } from '../core/pdf.js';
import { lib } from '../core/libs.js';
import { baseName } from '../core/files.js';
export default {
  accept: '.pdf',
  help: [
    t(
      '삽입된 그림의 픽셀 수와 도면상 크기로 유효 해상도를 계산합니다.',
      'Estimate effective DPI from image pixels and placement size.',
    ),
  ],
  options: [
    { id: 'report', type: 'check', default: true, label: t('해상도 보고서만 저장', 'Save report only') },
    {
      id: 'dpi',
      type: 'select',
      label: t('목표 해상도', 'Target DPI'),
      choices: [72, 96, 150, 200, 300, 400, 600].map((v) => [v, String(v)]),
      default: 150,
      showIf: (o) => !o.report,
    },
  ],
  note: t(
    '보고서는 일반 그림만 측정합니다. 해상도 변경 시 쪽을 그림으로 만들어 글자 검색이 사라집니다.',
    'Measures standard image placements only. Resampling flattens pages and removes text search.',
  ),
  action: t('해상도 검사·변경', 'Inspect or resample'),
  async run({ files: [file], opts, progress }) {
    const base = baseName(file.name);
    if (!opts.report)
      return {
        name: base + '-' + opts.dpi + 'dpi.pdf',
        bytes: await rasterizePdf(file, { dpi: opts.dpi, quality: 0.95, progress }),
      };
    const doc = await openDoc(file),
      { OPS, Util } = await lib.pdfjs();
    const lines = ['page,width_px,height_px,dpi_x,dpi_y'];
    try {
      for (let n = 1; n <= doc.numPages; n++) {
        progress((n - 1) / doc.numPages, String(n));
        const page = await doc.getPage(n),
          ops = await page.getOperatorList();
        let matrix = [1, 0, 0, 1, 0, 0];
        const stack = [],
          before = lines.length;
        for (const [i, fn] of ops.fnArray.entries()) {
          const args = ops.argsArray[i];
          if (fn === OPS.save || fn === OPS.paintFormXObjectBegin) {
            stack.push(matrix);
            if (fn === OPS.paintFormXObjectBegin && args[0]) matrix = Util.transform(matrix, args[0]);
          } else if (fn === OPS.restore || fn === OPS.paintFormXObjectEnd) matrix = stack.pop() || matrix;
          else if (fn === OPS.transform) matrix = Util.transform(matrix, args);
          else if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject) {
            const [w, h] = fn === OPS.paintImageXObject ? args.slice(1) : [args[0].width, args[0].height];
            const dpi = (pixels, a, b) => Math.round((72 * pixels) / (Math.hypot(a, b) * page.userUnit));
            const x = dpi(w, matrix[0], matrix[1]),
              y = dpi(h, matrix[2], matrix[3]);
            if (Number.isFinite(x + y)) lines.push([n, w, h, x, y].join(','));
          }
        }
        if (before === lines.length) lines.push(n + ',,,,');
        page.cleanup();
      }
      return { name: base + '-dpi.csv', text: lines.join('\n') + '\n' };
    } finally {
      doc.destroy();
    }
  },
};
