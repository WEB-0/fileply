import { english } from '../lang.js';
import { acceptFor } from '../core/file-actions.js';
import { baseName, extOf, UserError } from '../core/files.js';
import { lib } from '../core/libs.js';
import { exportPages } from '../core/pdf.js';
import { canvasBlob, newCanvas } from '../core/image.js';

async function openSlides(file) {
  if (extOf(file.name) !== 'ppt') {
    const { Presentation } = await import('https://cdn.jsdelivr.net/npm/pptx-wasm@1.0.0/dist/index.js');
    return Presentation.open(file, { useEmbeddedFonts: false });
  }
  const { parse, renderSlideToSvg } = await import('https://cdn.jsdelivr.net/npm/@web-ppt/core@0.8.0/+esm');
  const presentation = await parse(file);
  const { width, height, slides } = presentation;
  if (!slides.length) throw new UserError(english ? 'No slides found.' : '슬라이드를 찾지 못했습니다.');
  return {
    slideCount: slides.length,
    // Legacy renderer works in CSS pixels, PDF dimensions are in points.
    info: { width: width * 0.75, height: height * 0.75 },
    async render(index, canvas) {
      // A blob image keeps slide markup out of the application DOM.
      const svg = renderSlideToSvg(presentation, slides[index], { textMode: 'svg' });
      const tag = svg.match(/<svg\b[^>]*>/)?.[0];
      if (!tag) throw new UserError(english ? 'Slide unavailable.' : '슬라이드를 읽지 못했습니다.');
      const sized = tag.replace(/\s(?:width|height)="[^"]*"/g, '').replace('<svg',
        '<svg width="' + canvas.width + '" height="' + canvas.height + '"');
      const url = URL.createObjectURL(new Blob([svg.replace(tag, () => sized)], { type: 'image/svg+xml' }));
      try {
        const img = new Image();
        img.src = url;
        await img.decode();
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        return { complete: true };
      } finally { URL.revokeObjectURL(url); }
    },
    destroy() {},
  };
}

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
  const deck = await openSlides(file);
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
  dropHint: 'PowerPoint · PPT / PPTX / PPSX',
  help: english ? [
    'Open a PowerPoint file and select a range, for example 4-2 to reverse those slides.',
    'PDF creates one document. PNG and JPG export each slide separately.',
  ] : [
    '발표 파일을 열고 필요한 슬라이드 번호를 적으세요. 4-2는 4, 3, 2번 순서입니다.',
    'PDF는 한 파일로, PNG와 JPG는 슬라이드마다 따로 저장됩니다.',
  ],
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
