import { english, localize } from './lang.js';
import { getTool, MENU, TOOLS } from './registry.js';

// A menu entry can have several addressable modes. IDs remain stable in URLs,
// favorites, recent items and shortcuts. The first mode is the default.
const t = (ko, en) => english ? localize(en) : ko;
function group(title, desc, modes, shared = false) {
  const items = modes.map(([id, ko, en]) => ({ id, label: t(ko, en) }));
  return { title, desc, items, shared, id: items[0].id };
}

export const groups = [
  group(t('한글 문서 관리', 'Manage HWP & HWPX'), t('용량 줄이기, 일괄 바꾸기, 추출, 합치기와 나누기', 'Compress, replace, extract, merge or split'), [
    ['hwp-manage','용량 줄이기','Compress'], ['hwp-replace','찾기·바꾸기','Find & replace'],
    ['hwp-extract','그림·표 추출','Images & tables'], ['hwp-merge','합치기','Merge'], ['hwp-split','나누기','Split'],
  ], true),
  group(t('AI 사진 보정', 'AI photo tools'), t('배경 제거와 화질 개선', 'Remove backgrounds or enhance detail'), [
    ['ai-cutout','배경 제거','Remove background'], ['ai-enhance','화질 개선','Enhance'],
  ], true),
  group(t('PDF 쪽 정리', 'Organize PDF pages'), t('빈 쪽·중복 쪽 찾기, 추출, 삭제, 회전', 'Find blank pages and duplicates, extract, delete or rotate'), [
    ['organize','전체 편집','Organize'], ['extract-pages','추출','Extract'], ['delete-pages','삭제','Delete'], ['rotate-pages','회전','Rotate'],
  ]),
  group(t('PDF 편집·서명', 'Edit & sign PDF'), t('글자 입력, 필기, 형광펜, 서명·도장', 'Fill forms, annotate, sign or stamp'), [
    ['edit','편집','Edit'], ['fill','양식 입력','Fill form'], ['annotate','형광펜·필기','Annotate'], ['sign','서명·도장','Sign & stamp'],
  ]),
  group(t('PDF 문서 정보', 'PDF metadata'), t('제목·작성자 확인, 수정, 삭제', 'View, edit or remove document properties'), [
    ['metadata','정보 보기·수정','View & edit'], ['remove-metadata','정보 지우기','Remove metadata'],
  ]),
  group(t('PDF 색상·이미지화', 'PDF color & rasterization'), t('흑백, 색 반전, 이미지 PDF로 저장', 'Grayscale, invert or save as an image PDF'), [
    ['grayscale','흑백','Grayscale'], ['invert','색 반전','Invert'], ['rasterize','원래 색','Original colors'],
  ]),
  group(t('PDF 복구·웹 최적화', 'Repair & optimize PDF'), t('깨진 파일 복구 또는 빠른 웹 보기', 'Repair damaged files or enable fast web view'), [
    ['repair','파일 복구','Repair'], ['web-optimize','빠른 웹 보기','Fast web view'],
  ]),
  group(t('PDF 내보내기', 'Export PDF'), t('사진, 한글, Word, Excel, PPT, 본문과 삽입 그림', 'Images, HWPX, Word, Excel, PPT, text or embedded pictures'), [
    ['pdf-to-image','쪽 이미지','Page images'], ['pdf-to-hwpx','한글','HWPX'], ['pdf-to-docx','Word','Word'],
    ['pdf-to-xlsx','Excel','Excel'], ['pdf-to-pptx','PPT','PowerPoint'], ['pdf-to-text','본문','Text'], ['extract-images','삽입 그림','Embedded images'],
  ], true),
  group(t('이미지 변환·용량', 'Convert & resize images'), t('용량 줄이기, 픽셀 크기와 형식 바꾸기', 'Compress, resize or change file format'), [
    ['image-compress','용량 줄이기','Compress'], ['image-resize','크기 바꾸기','Resize'], ['image-convert','형식 바꾸기','Convert'],
  ], true),
  group(t('한글 문서 변환', 'Convert HWP & HWPX'), t('한 문서 미리 보기 또는 여러 파일 일괄 변환', 'Preview one document or convert a batch'), [
    ['hwp-to-pdf','한 문서 미리 보기','Preview one'], ['hwp-batch','일괄 변환','Batch convert'],
  ], true),
  group(t('문서를 PDF로', 'Documents to PDF'), t('Word, Excel, 텍스트, 마크다운과 Word 일괄 변환', 'Word, spreadsheets, text, Markdown and batch DOCX'), [
    ['doc-to-pdf','문서 미리 보기','Print preview'], ['word-batch','Word 일괄 변환','Batch Word conversion'],
  ], true),
  group(t('CAD 도면 변환', 'Convert CAD drawings'), t('DWG와 DXF를 열고 SVG, PNG, PDF로 저장', 'Open DWG or DXF and export SVG, PNG or PDF'), [
    ['dwg-convert','DWG 열기','Open DWG'], ['drawing-convert','DXF 열기','Open DXF'],
  ]),
  group(t('PDF 인쇄 배치', 'PDF print layouts'), t('모아 찍기, 소책자, 큰 포스터 나눠 찍기', 'Multiple pages per sheet, booklet or tiled poster'), [
    ['nup','모아 찍기','Multiple per sheet'], ['booklet','소책자','Booklet'], ['poster','포스터','Poster'],
  ], true),
  group(t('PDF 자르기·용지 크기', 'Crop & resize PDF pages'), t('여백 자르기, 펼친 두 쪽 나누기, A4·B5로 맞추기', 'Crop margins, split double pages or change the paper size'), [
    ['crop','영역 자르기','Crop area'], ['halve','반으로 자르기','Split in half'], ['resize','용지 크기','Paper size'],
  ]),
  group(t('쪽 번호·머리글', 'Page numbers & headers'), t('번호, 제목, 날짜를 머리글·바닥글에 넣기', 'Add numbers, titles or dates in headers and footers'), [
    ['page-numbers','쪽 번호','Page numbers'], ['header-footer','머리글·바닥글','Headers & footers'],
  ], true),
  group(t('워터마크·겹치기', 'Watermark & overlay'), t('글자, 로고 또는 다른 PDF를 겹쳐 넣기', 'Layer text, a logo or another PDF over pages'), [
    ['watermark','워터마크','Watermark'], ['overlay','PDF·이미지 겹치기','Overlay PDF or image'],
  ], true),
  group(t('PDF 암호 관리', 'PDF passwords'), t('열기 암호와 인쇄·복사 제한 설정 또는 해제', 'Set or remove passwords and print or copy restrictions'), [
    ['protect','암호 걸기','Protect'], ['unlock','암호 풀기','Unlock'],
  ]),
  group(t('사진을 문서로', 'Images to document'), t('여러 사진을 PDF 또는 한글 문서로 묶기', 'Combine photos in a PDF or HWPX document'), [
    ['image-to-pdf','PDF','PDF'], ['image-to-hwpx','한글 (HWPX)','HWPX'],
  ], true),
  group(t('이미지 자르기·회전', 'Crop & rotate images'), t('비율에 맞게 자르기, 회전, 좌우·상하 반전', 'Crop to fit, rotate or flip'), [
    ['image-crop','자르기','Crop'], ['image-rotate','회전·뒤집기','Rotate & flip'],
  ]),
  group(t('사진·스캔 보정', 'Photo & scan adjustments'), t('밝기·색 조절 또는 문서 사진을 스캔처럼 보정', 'Adjust color and brightness or clean up document photos'), [
    ['image-adjust','밝기·색','Light & color'], ['image-scan','문서 사진','Document scan'],
  ]),
  group(t('이미지 합치기·콜라주', 'Stitch images & make collages'), t('사진을 이어 붙이거나 영상과 함께 배치', 'Join photos or arrange them with video clips'), [
    ['image-merge','이어 붙이기','Stitch images'], ['collage','사진·영상 콜라주','Photo & video collage'],
  ], true),
  group(t('이미지 나누기', 'Split images'), t('긴 캡처 나누기, SNS 그리드와 슬라이드 만들기', 'Split screenshots, make a grid or a carousel'), [
    ['image-split','조각으로 나누기','Split into parts'], ['social-grid','SNS 그리드·슬라이드','Grid & carousel'],
  ], true),
  group(t('증명사진·서명', 'ID photos & signatures'), t('제출 규격에 맞추거나 한 장에 여러 매 인쇄', 'Prepare a photo or signature for upload, or print a photo sheet'), [
    ['photo-form','제출용 파일','For upload'], ['id-photo','증명사진 인쇄판','Photo print sheet'],
  ]),
  group(t('압축 파일', 'Archives'), t('ZIP·7Z·TAR 만들기, 압축 풀기와 다시 압축', 'Create, extract or repack ZIP, 7Z and TAR archives'), [
    ['archive-create','압축하기','Create'], ['archive-open','풀기·다시 압축','Extract & repack'],
  ]),
  group(t('전자책·만화책 내보내기', 'Export ebooks & comics'), t('본문을 문서로, 그림을 PDF·CBZ·사진으로 저장', 'Export text to documents or pictures to PDF, CBZ or images'), [
    ['ebook-export','본문 변환','Export text'], ['comic-book','그림 추출','Extract pictures'],
  ], true),
  group(t('QR 코드', 'QR codes'), t('QR 만들기 또는 이미지·PDF에서 읽기', 'Create codes or read them from images and PDFs'), [
    ['qr','만들기','Create'], ['qr-read','읽기','Read'],
  ]),
];

const byId = new Map(groups.flatMap(group => group.items.map(({ id }) => [id, group])));
export const groupFor = id => byId.get(id);

/** The menu group with this id, or the one that holds this category, and which of its parts that is. */
export function placeOf(id) {
  for (const group of MENU) {
    if (group.id === id) return { group };
    const part = group.parts.find(({ categories }) => categories.includes(id));
    if (part) return { group, part };
  }
}

const categoriesOf = id => MENU.find(group => group.id === id)?.parts.flatMap(part => part.categories) ?? [id];

/** Whether a menu group or a category lists a tool. The whole catalog has no id and lists every one. */
export const listed = (tool, id) => !id
  || categoriesOf(id).some(category => tool.cat === category || tool.also?.includes(category));

// These lead the lists that hold them. All other entries follow the order of the registry.
const leading = ['model-viewer', 'model-convert', 'qr', 'stamp', 'network-check'];
const order = new Map([...leading, ...TOOLS.map(tool => tool.id).filter(id => !leading.includes(id))].map((id, i) => [id, i]));

// Apply the category filter first so a category-specific shortcut opens the
// relevant operation directly, even when another mode leads the full menu.
// A list starts with its own tools. Those that it shares with other groups come last.
export function directory(id) {
  const visible = tool => listed(tool, id);
  const entries = new Map();
  for (const tool of TOOLS.filter(visible)) {
    const family = groupFor(tool.id);
    if (!family) { entries.set(tool.id, tool); continue; }
    if (entries.has(family.id)) continue;
    const modes = family.items.map(item => getTool(item.id)).filter(visible);
    entries.set(family.id, modes.length === 1 ? modes[0]
      : { ...modes[0], title: family.title, desc: family.desc });
  }
  const shared = tool => !!id && !categoriesOf(id).includes(tool.cat);
  return [...entries.values()].sort((a, b) => shared(a) - shared(b) || order.get(a.id) - order.get(b.id));
}

/** The parts of a menu group with the given entries of the directory, each of them once. */
export function partsOf(group, entries) {
  const left = new Set(entries);
  const take = test => [...left].filter(tool => test(tool) && left.delete(tool));
  const parts = group.parts.map(({ title, categories }) => ({ id: categories[0], title, categories,
    tools: categories.flatMap(category => take(tool => tool.cat === category)) }));
  for (const { tools, categories } of parts) {
    tools.push(...take(tool => categories.some(category => tool.also?.includes(category))));
  }
  return parts.filter(part => part.tools.length);
}
