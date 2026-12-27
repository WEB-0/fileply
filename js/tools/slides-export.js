import { english } from '../lang.js';
import { acceptFor } from '../core/file-actions.js';
import { baseName, UserError } from '../core/files.js';
import { lib } from '../core/libs.js';
import { exportPages } from '../core/pdf.js';
import { canvasBlob, newCanvas } from '../core/image.js';

async function draw(deck, index, width) {
  const height = Math.round(width * deck.info.height / deck.info.width);
  if (!Number.isFinite(height) || height < 1 || height > 8192) throw new UserError(english ? 'Unsupported slide dimensions.' : '슬라이드 크기를 확인하세요.');
  const canvas = newCanvas(width, height);
  const end = Date.now() + 12000;
  while (!(await deck.render(index, canvas, { width, height, dpr: 1 })).complete) {
    if (Date.now() > end) throw new UserError(english ? 'An image did not load.' : '슬라이드의 그림을 읽지 못했습니다.');
    await new Promise(resolve => setTimeout(resolve, 60));
  }
  return canvas;
}

async function render({ files: [file], opts, progress }, preview = false) {
  const { Presentation } = await import('https://cdn.jsdelivr.net/npm/pptx-wasm@1.0.0/dist/index.js');
  const deck = await Presentation.open(file, { useEmbeddedFonts: false });
  try {
    const pages = exportPages(opts.pages, deck.slideCount);
    if (preview) return await draw(deck, pages[0], 920);
    const pdf = opts.format === 'pdf' ? await (await lib.pdflib()).PDFDocument.create() : null;
    const outputs = [], base = baseName(file.name);
    const { width, height } = deck.info;
    for (const [i, index] of pages.entries()) {
      progress(i / pages.length, (i + 1) + ' / ' + pages.length);
      const canvas = await draw(deck, index, opts.width);
      const blob = await canvasBlob(canvas, opts.format === 'jpg' ? 'image/jpeg' : 'image/png', 0.92);
      canvas.width = 1;
      if (pdf) {
        const image = await pdf.embedPng(await blob.arrayBuffer());
        pdf.addPage([width, height]).drawImage(image, { width, height });
      } else outputs.push({ name: base + '_' + (index + 1) + '.' + opts.format, blob });
    }
    return pdf ? { name: base + '.pdf', bytes: await pdf.save() } : outputs;
  } finally { deck.destroy(); }
}

export default {
  accept: acceptFor('slides-export'),
  dropHint: 'PowerPoint · PPTX / PPSX',
  action: english ? 'Export slides' : '슬라이드 저장',
  options: [
    { id: 'format', type: 'seg', label: english ? 'Output' : '저장 형식', choices: [['pdf','PDF'],['png','PNG'],['jpg','JPG']] },
    { id: 'pages', type: 'pages', label: english ? 'Slides' : '슬라이드 범위' },
    { id: 'width', type: 'select', label: english ? 'Width' : '가로 크기', default: 1920,
      choices: [1280, 1920, 2560].map(n => [n, n + ' px']) },
  ],
  note: english ? 'Preview shows the first selected slide. PDF pages are images. Fonts and complex shapes may differ. No animations or video.' :
    '선택한 첫 슬라이드를 미리 봅니다. PDF는 이미지로 저장됩니다. 글꼴·복잡한 도형이 달라질 수 있고 동영상·애니메이션은 빠집니다.',
  preview: args => render(args, true),
  run: args => render(args),
};
