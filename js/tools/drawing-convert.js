import { english } from '../lang.js';
import { acceptFor } from '../core/file-actions.js';
import { baseName, UserError } from '../core/files.js';
import { workerTask } from '../core/task.js';
import { lib } from '../core/libs.js';
import { fileToCanvas, canvasBlob } from '../core/image.js';

const cache = new WeakMap();
function drawing(file, ctx) {
  if (file.size > 16 * 1024 ** 2) throw new UserError(english ? 'Choose a DXF up to 16 MB.' : '16MB 이하의 DXF를 선택하세요.');
  if (!cache.has(file)) cache.set(file, workerTask(new URL('./drawing-worker.js', import.meta.url), file, ctx)
    .catch(e => { cache.delete(file); throw e; }));
  return cache.get(file);
}
async function render({ files: [file], ctx }) {
  const { svg } = await drawing(file, ctx);
  const canvas = await fileToCanvas(new File([svg], 'drawing.svg'), { svgScale: 1 });
  const g = canvas.getContext('2d');
  g.globalCompositeOperation = 'destination-over';
  g.fillStyle = 'white';
  g.fillRect(0, 0, canvas.width, canvas.height);
  return canvas;
}

export default {
  help: english ? [
    "Open a text DXF and check the preview for missing lines.",
    "Choose SVG for editable lines, or PNG or PDF to insert a drawing into a document.",
  ] : [
    "텍스트 DXF를 열고 미리 보기에서 필요한 선이 보이는지 확인하세요.",
    "선을 편집할 때는 SVG, 문서에 넣을 때는 PNG 또는 PDF를 고르세요.",
  ],
  accept: acceptFor('drawing-convert'),
  dropHint: english ? 'Text DXF · 2D linework' : '텍스트 DXF · 2D 선 도면',
  action: english ? 'Export drawing' : '도면 내보내기',
  options: [{ id: 'format', type: 'seg', label: english ? 'Output' : '저장 형식',
    choices: [['svg','SVG'], ['png','PNG'], ['pdf','PDF'], ['dwg','DWG 2000']] }],
  note: english ? 'DWG 2000 is experimental. Check dimensions and entities. Other outputs are for reference only. Text, dimensions and some shapes may be missing. Output is scaled to fit.' :
    'DWG 2000은 시험 기능입니다. 치수·객체를 확인하세요. 나머지는 참고용 선 도면입니다. 문자·치수·일부 도형은 빠질 수 있고 실제 축척과 다릅니다.',
  preview: render,
  async run(args) {
    const { files: [file], opts, ctx } = args;
    const name = baseName(file.name) + '.' + opts.format;
    if (opts.format === 'dwg') {
      if (file.size > 16 * 1024 ** 2) throw new UserError(english ? 'Choose a DXF up to 16 MB.' : '16MB 이하의 DXF를 선택하세요.');
      const { bytes } = await workerTask(new URL('./dxf-write-worker.js', import.meta.url), file, ctx);
      return { name, bytes };
    }
    if (opts.format === 'svg') return { name, text: (await drawing(file, ctx)).svg };
    const canvas = await render(args);
    const blob = await canvasBlob(canvas, 'image/png');
    if (opts.format === 'png') return { name, blob };
    const { PDFDocument } = await lib.pdflib();
    const doc = await PDFDocument.create();
    const width = canvas.width * 0.4, height = canvas.height * 0.4;
    doc.addPage([width, height]).drawImage(await doc.embedPng(await blob.arrayBuffer()), { width, height });
    return { name, bytes: await doc.save() };
  },
};
