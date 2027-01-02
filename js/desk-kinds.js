// What the page of an opened selection offers for each kind of file: its tasks,
// its longer lists, and the way its first page is drawn.
import { english, localize, uiText } from './lang.js';
import { fill, h, modal } from './core/dom.js';
import { describeError, extOf } from './core/files.js';
import { acceptsSelection } from './core/file-actions.js';
import { shelf } from './core/shelf.js';
import { comparable, compareFiles } from './core/visual-compare.js';

// A task is [tool, drawing, name, detail, options]. Most used first. The first one gets the large card.
// Instead of a tool's options it can bring a function that does it right here.
const shrink = id => [id, 'compress', uiText('용량 줄이기'), uiText('목표 크기 설정')];
const rename = ['batch-rename', 'rename', uiText('이름 바꾸기'), uiText('여러 이름 한 번에')];
const compare = id => [id, 'compare', uiText('두 문서 비교'), uiText('달라진 곳 찾기')];

const hangul = {
  title: uiText('한글 작업'),
  viewer: 'hwp-to-pdf',
  paged: true,
  searchable: true,
  rangeNote: uiText('쪽을 정하면 Word에는 글자와 표만 담습니다. HWP·HWPX·EPUB은 항상 전체를 바꿉니다.'),
  usesEngine: () => true,
  tasks(files) {
    const shared = [
      shrink('hwp-manage'),
      ['hwp-replace', 'replace', uiText('찾아 바꾸기'), uiText('같은 문구 한 번에')],
      ['hwp-extract', 'picture', uiText('그림·표 추출'), uiText('따로 모아 저장')],
      ['hwp-split', 'split', uiText('한글 나누기'), uiText('일부만 저장')],
    ];
    if (files.length === 1) return [
      ['hwp-edit', 'edit', uiText('한글 편집'), uiText('글자·서식·표 고치기')],
      ['hwp-merge', 'merge', uiText('한글 합치기'), uiText('여러 문서를 하나로')],
      shared[0],
      ['hwp-mailmerge', 'form', uiText('양식 채우기'), uiText('명단으로 여러 부')],
      ...shared.slice(1),
    ];
    return [
      ['merge', 'merge', uiText('PDF로 합치기'), uiText`${files.length}개를 PDF 하나로`],
      ['hwp-merge', 'merge', uiText('한글로 합치기'), uiText('고칠 수 있게 하나로')],
      acceptsSelection('file-diff', files) ? compare('file-diff') : rename,
      ...shared,
    ];
  },
  lists: () => [],
  async look(file) {
    const { openHwp, pageCanvas } = await import('./tools/hwp-to-pdf.js');
    const hw = await openHwp(file), { w: width, h: height } = hw.sizes[0];
    return { count: hw.count, width, height, draw: scale => pageCanvas(hw, 0, 96 * scale), close: () => hw.doc.free() };
  },
};

const pdf = {
  title: uiText('PDF 작업'),
  viewer: 'viewer',
  paged: true,
  usesEngine: format => format === 'hwpx',
  tasks(files) {
    const pages = ['organize', 'pages', uiText('페이지 선택 편집'), uiText('펼쳐 놓고 옮기고 지우기')];
    if (files.length === 1) return [
      ['edit', 'sign', uiText('편집·서명'), uiText('글자·서명 넣기')],
      pages,
      ['merge', 'merge', uiText('PDF 합치기'), uiText('여러 파일을 하나로')],
      ['split', 'split', uiText('PDF 추출'), uiText('쪽 나누기')],
      shrink('compress'),
      ['ocr', 'ocr', uiText('글자 인식'), uiText('스캔본을 글자로')],
      ['protect', 'lock', uiText('암호 설정'), uiText('걸기·풀기')],
    ];
    return [
      ['merge', 'merge', uiText('PDF 합치기'), uiText`${files.length}개를 PDF 하나로`],
      pages,
      shrink('compress'),
      ['workflow', 'shrink', uiText('합치고 줄이기'), uiText('5MB 이하 하나로'), { product: 'bounded', limitMB: 5 }],
      files.length === 2 ? compare('compare') : ['share-check', 'check', uiText('공유 전 검사'), uiText('개인정보 확인')],
      rename,
      ['repair', 'repair', uiText('복구·웹 최적화'), uiText('안 열리는 파일 고치기')],
    ];
  },
  // One column for each purpose, so that every other task stays in view as well.
  lists: files => files.length > 1 ? [] : [
    [uiText('쪽 꾸미기'), [
      ['page-numbers', uiText('쪽 번호·머리글')], ['crop', uiText('자르기·용지 크기')],
      ['nup', uiText('모아 찍기·소책자')], ['bookmarks', uiText('책갈피')],
    ]],
    [uiText('내용'), [
      ['watermark', uiText('워터마크')], ['extract-images', uiText('그림 추출')],
      ['pdf-ask', uiText('질문하기')], ['qr-read', uiText('QR 읽기')],
    ]],
    [uiText('보호'), [
      ['redact', uiText('개인정보 가리기')], ['remove-metadata', uiText('문서 정보 지우기')], ['flatten', uiText('수정 막기')],
    ]],
    [uiText('파일'), [
      ['grayscale', uiText('흑백·색 반전')], ['repair', uiText('복구·웹 최적화')], ['pdf-dpi', uiText('해상도 검사')],
    ]],
  ],
  async look(file) {
    const { openDoc, renderPage } = await import('./core/pdf.js');
    const doc = await openDoc(file, { promptPassword: false });
    try {
      const { width, height } = (await doc.getPage(1)).getViewport({ scale: 1 });
      return { count: doc.numPages, width, height, draw: scale => renderPage(doc, 1, { scale }), close: () => doc.destroy() };
    } catch (error) {
      doc.destroy();
      throw error;
    }
  },
  /** Ask for the password. Every tool that opens this file afterwards goes on without asking. */
  async unlock(file) { await (await import('./core/pdf.js')).pdfBytes(file); },
  // Opened from the line that says why a file could not be read.
  repair: ['repair', uiText('PDF 복구')],
};

// Browsers show most photos themselves, and a moving one moves. The others are drawn here.
async function enlarge(file) {
  const url = URL.createObjectURL(file);
  const photo = h('img', { src: url, alt: file.name });
  const stage = h('div', { class: 'desk-stage' }, h('span', { class: 'spinner', role: 'status', 'aria-label': uiText('이미지를 여는 중…') }));
  const shown = photo.decode().then(() => photo, () => drawLarge(file)).then(picture => {
    fill(stage, picture);
    const { width, height } = picture;
    if (!width) return;
    picture.classList.add('desk-large', 'checker');
    // A very long capture is read from top to bottom. A drawing has no size of its own.
    if (height > 2.5 * width) picture.classList.add('long');
    if (extOf(file.name) === 'svg') picture.classList.add('drawing');
  });
  // Most photos are ready at once, and then the window opens in its final size.
  await Promise.race([shown, new Promise(done => setTimeout(done, 300))]);
  await modal({ title: file.name, body: stage, actions: [], wide: true });
  URL.revokeObjectURL(url);
}
async function drawLarge(file) {
  try {
    const { fileToCanvas } = await import('./core/image.js');
    const canvas = await fileToCanvas(file, { maxSide: 2400, raw: { preview: true } });
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', file.name);
    return canvas;
  } catch (error) { return h('p', null, describeError(error)); }
}

const image = {
  title: uiText('사진 작업'),
  // People open a photo to change its format, so all formats come first and the tasks follow as equals.
  formatsFirst: true,
  words: {
    view: uiText('크게 보기'),
    several: count => uiText`사진 ${count}장`,
    ask: count => uiText`${count}장을 무엇으로 바꿀까요?`,
    hint: uiText('PDF·한글·PPT는 모든 사진을 한 파일에 담고, 나머지는 사진마다 바꿔 ZIP으로 저장합니다.'),
    settings: uiText('화질 설정'),
  },
  usesEngine: format => format === 'hwpx',
  tasks(files) {
    const shared = [
      shrink('image-compress'),
      ['image-crop', 'crop', uiText('자르기·회전'), uiText('비율에 맞게')],
      ['image-resize', 'resize', uiText('크기 바꾸기'), uiText('픽셀·비율로')],
    ];
    if (files.length === 1) return [...shared, ['ai-cutout', 'cutout', uiText('배경 제거'), uiText('투명 PNG로')]];
    return [
      ['image-to-pdf', 'merge', uiText('PDF로 묶기'), uiText('순서·용지 정하기')],
      ...shared,
      ['image-merge', 'stitch', uiText('이어 붙이기'), uiText('사진 한 장으로')],
      ['photo-report', 'report', uiText('사진대지'), uiText('설명 넣어 문서로')],
      ['image-gif', 'motion', uiText('움직이는 GIF'), uiText('순서대로 재생')],
      files.length === 2 ? ['', 'compare', uiText('두 사진 비교'), uiText('나란히·겹쳐 보기'), () => compareFiles(files)] : rename,
    ].filter(([id]) => !id || acceptsSelection(id, files));
  },
  lists(files) {
    const [file] = files, one = files.length === 1, pair = [one && shelf.sourceOf(file), file];
    return [
      [uiText('보정'), [
        ['image-adjust', uiText('밝기·색 보정')], ['image-scan', uiText('스캔 보정')], ['ai-enhance', uiText('화질 개선')],
        ['image-mosaic', uiText('모자이크')], ['image-watermark', english ? localize('Watermark') : '워터마크'],
        ['image-remove-bg', uiText('흰 배경 지우기')],
      ]],
      [uiText('만들기'), [
        ['photo-form', uiText('증명사진·서명')], one && ['photo-report', uiText('사진대지')], ['collage', uiText('콜라주')],
        ['image-split', uiText('나누기·SNS')], one && ['image-gif', uiText('움직이는 GIF')],
      ]],
      [uiText('내용'), [
        ['image-ocr', uiText('글자 인식')], ['qr-read', uiText('QR 읽기')], ['image-exif', uiText('위치 정보 지우기')],
      ]],
      [uiText('파일'), [
        ['share-check', uiText('공유 전 검사')],
        comparable(pair) && ['', uiText('원본과 비교'), () => compareFiles(pair, true)],
        one && extOf(file.name) === 'svg' && ['svg-edit', uiText('SVG 편집')],
        one && extOf(file.name) === 'psd' && ['psd-layers', uiText('레이어 추출')],
      ]],
    ].map(([title, tools]) => [title, tools.filter(tool => tool && (!tool[0] || acceptsSelection(tool[0], files)))]);
  },
  async look(file, signal) {
    const { fileToCanvas, hasAlpha } = await import('./core/image.js');
    const { stopOn } = await import('./core/task.js');
    // A drawing has no pixels of its own, so a small one is drawn larger to stay sharp.
    const scale = extOf(file.name) === 'svg' ? 16 : 1;
    const canvas = await fileToCanvas(file, { maxSide: 480, svgScale: scale, raw: { preview: true }, task: stopOn(signal) });
    if (hasAlpha(canvas)) canvas.classList.add('checker');
    const width = Math.round(canvas._orig.width / scale), height = Math.round(canvas._orig.height / scale);
    // Of a very long picture the frame shows the beginning.
    return { width, height, ratio: Math.min(2.4, Math.max(.5, width / height)), draw: () => canvas, close() {} };
  },
  enlarge,
};

export const deskKinds = { hangul, pdf, image };
