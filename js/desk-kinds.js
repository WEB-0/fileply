// What the page of an opened selection offers for each kind of file: its tasks,
// its longer lists, and the way its first page is drawn.
import { uiText } from './lang.js';
import { acceptsSelection } from './core/file-actions.js';

// A task is [tool, drawing, name, detail, options]. Most used first. The first one gets the large card.
const shrink = id => [id, 'compress', uiText('용량 줄이기'), uiText('목표 크기 설정')];
const rename = ['batch-rename', 'rename', uiText('이름 바꾸기'), uiText('여러 이름 한 번에')];
const compare = id => [id, 'compare', uiText('두 문서 비교'), uiText('달라진 곳 찾기')];

const hangul = {
  title: uiText('한글 작업'),
  viewer: 'hwp-to-pdf',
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
  usesEngine: format => format === 'hwpx',
  tasks(files) {
    const pages = ['organize', 'pages', uiText('쪽 정리'), uiText('순서·회전·삭제')];
    if (files.length === 1) return [
      ['edit', 'sign', uiText('편집·서명'), uiText('글자·서명 넣기')],
      ['merge', 'merge', uiText('PDF 합치기'), uiText('여러 파일을 하나로')],
      ['split', 'split', uiText('PDF 추출'), uiText('쪽 나누기')],
      shrink('compress'),
      pages,
      ['ocr', 'ocr', uiText('글자 인식'), uiText('스캔본을 글자로')],
      ['protect', 'lock', uiText('암호 설정'), uiText('걸기·풀기')],
    ];
    return [
      ['merge', 'merge', uiText('PDF 합치기'), uiText`${files.length}개를 PDF 하나로`],
      shrink('compress'),
      pages,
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

export const deskKinds = { hangul, pdf };
