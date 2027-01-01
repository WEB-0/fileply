import { uiText, english, localize } from './lang.js';
// 도구 목록. 여기에 한 줄을 더하면 홈 화면과 검색에 나타납니다.
//  id     주소(#/id)             mod    js/tools/<mod>.js (없으면 id 와 같음)
//  module js/tools 밖에 있는 도구의 모듈 경로
//  cat    분류                   preset 같은 모듈을 다른 초기값으로 열 때
//  kw     검색어(공백으로 구분)  href   바깥 페이지로 바로 가는 도구

const t = (ko, en) => english ? localize(en) : ko;
export const SITE = {
  name: 'Fileply',
  tagline: english ? localize('Document, image and media tools') : 'PDF 편집, 한글 문서 변환, 사진 용량 줄이기',
};

export const makeCategory = {
  id: 'make', hue: 'slate',
  title: t('제작·편의 도구', 'Creation & utilities'),
  desc: t('QR 코드, 서명·도장, 메모장, 인터넷 속도 측정', 'QR codes, signatures, notes and speed test'),
  searchTitle: uiText('만들기'),
};

export const CATEGORIES = [
  { id: 'media', title: english ? localize('Video & audio') : '영상·소리', desc: english ? localize('Edit, play and record') : '편집하고 재생하고 녹화합니다', hue: 'slate' },
  { id: 'formats', title: english ? localize('File conversions') : '파일 변환', desc: english ? localize('Work with more file types') : '다양한 형식의 파일을 변환합니다', hue: 'slate' },
  { id: 'organize', title: uiText('정리'), desc: uiText('합치고, 나누고, 순서를 바꿉니다'), hue: 'blue' },
  { id: 'edit', title: uiText('편집'), desc: uiText('글자·서명·쪽 번호·워터마크를 넣습니다'), hue: 'violet' },
  { id: 'security', title: uiText('보안·개인정보'), desc: uiText('암호를 걸고, 개인정보를 가립니다'), hue: 'rose' },
  { id: 'optimize', title: uiText('최적화·복구'), desc: uiText('용량을 줄이고, 글자를 인식합니다'), hue: 'teal' },
  { id: 'hangul', title: uiText('한글'), desc: uiText('한글 문서를 열고 만들고 변환합니다'), hue: 'amber' },
  { id: 'to-pdf', title: uiText('PDF로 변환'), desc: uiText('이미지·한글·문서를 PDF로'), hue: 'amber' },
  { id: 'from-pdf', title: uiText('PDF에서 변환'), desc: uiText('PDF를 이미지·PPT·Word·Excel로'), hue: 'green' },
  { id: 'view', title: t('보기·비교', 'View & compare'), desc: t('열어 보고, 비교하고, 내용을 찾습니다', 'Read, compare and find answers'), hue: 'blue' },
  { id: 'image', title: uiText('이미지'), desc: uiText('줄이고, 자르고, 가리고, 바꿉니다'), hue: 'pink' },
  { id: 'cad', title: t('3D·CAD', '3D & CAD'), desc: t('3D 모델과 도면을 보고 변환합니다', 'View and convert 3D models and drawings'), hue: 'slate',
    // Drawings are no answer to “3D”, but these tools still are file conversions.
    searchTitle: 'CAD ' + t('파일 변환', 'File conversions') },
  makeCategory,
];

// 왼쪽 메뉴의 여섯 묶음. 분류는 하나의 묶음에만 들어가고, 묶음 화면에서 소제목이 됩니다.
const part = (...categories) => ({ title: CATEGORIES.find(c => c.id === categories[0]).title, categories });
export const MENU = [
  { id: 'pdf', icon: 'layers', title: 'PDF',
    parts: [part('organize'), part('edit'), { title: t('변환', 'Convert'), categories: ['from-pdf', 'to-pdf'] },
      part('security'), part('optimize'), part('view')],
    hint: t('합치기, 나누기, 편집, 변환, 보안', 'Merge, split, edit, convert and protect') },
  { id: 'hangul', icon: 'hwp', title: uiText('한글'), parts: [part('hangul')],
    hint: t('편집, PDF로 변환, 양식 채우기, 메일머지', 'Edit, convert to PDF, fill forms and mail merge') },
  { id: 'image', icon: 'image', title: uiText('이미지'), parts: [part('image')],
    hint: t('용량 줄이기, 자르기, 보정, 증명사진', 'Compress, crop, retouch and size ID photos') },
  { id: 'media', icon: 'sliders', title: t('영상·소리', 'Video & audio'), parts: [part('media')],
    hint: t('편집, 형식 변환, 자막, 화면 녹화', 'Edit, convert, subtitle and record') },
  { id: 'cad', icon: 'cube', title: t('3D·CAD', '3D & CAD'), parts: [part('cad')],
    hint: t('3D 모델 보기와 변환, DWG·DXF 도면', '3D models, DWG and DXF drawings') },
  { id: 'other', icon: 'pen', title: t('기타 도구', 'Other tools'),
    parts: [{ title: t('파일 변환·압축', 'File formats & archives'), categories: ['formats'] }, part('make')],
    hint: t('압축, 이름 바꾸기, QR 코드, 서명·도장', 'Archives, renaming, QR and signatures') },
];

export const TOOLS = [
  // ── 정리 ──
  { id: 'official-rename', cat: 'formats', also: ['hangul'], icon: 'files', title: english ? localize('Clean up official document names') : '공문 파일명 정리', desc: english ? localize('Remove leading and trailing Korean document stamps') : '제목 앞뒤의 발신부서와 문서번호를 한꺼번에 제거', kw: 'hox odt 자동 문서정보 문서번호 발신부서 공문용 공문파일 공문서 파일명 이름 변경 제목 정리 업무관리 공람 본문 첨부 붙임 시행문 저장 형식 소괄호 대괄호 official document rename' },
  { id: 'batch-rename', cat: 'formats', also: ['organize', 'hangul'], icon: 'files', title: english ? localize('Batch rename files') : '파일 이름 일괄 변경', desc: english ? localize('Cut a range you pick in a sample name, or find and replace') : '대표 파일에서 범위를 골라 지우거나 문자를 찾아 바꾸기', kw: '파일명 파일이름 일괄변경 이름바꾸기 범위 선택 직접 설정 제목 앞뒤 삭제 접두사 접미사 구분자 자르기 바꾸기 rename filenames trim remove prefix suffix replace' },
  { id: 'batch-convert', also: ['hangul', 'from-pdf', 'image', 'formats'], cat: 'to-pdf', icon: 'swap', title: uiText('파일별 일괄 변환'), desc: uiText('한글·PDF·사진을 각각 원하는 형식으로'), kw: '한컴 HWP HWPX HEIC jpg png webp zip 묶음 여러 파일 동시 개별 일괄 변환 batch convert mixed files formats' },
  { id: 'merge', also: ['hangul'], cat: 'organize', icon: 'merge', title: uiText('PDF 합치기'), desc: uiText('PDF·한글·사진을 한 파일로'), kw: 'hwp hwpx 한컴 사진 병합 결합 붙이기 묶기 양면 스캔 앞면 뒷면 교차 번갈아 merge interleave' },
  { id: 'split', cat: 'organize', icon: 'split', title: uiText('PDF 나누기'), desc: t('내용·쪽 수·범위·책갈피로 분할', 'Split by content, count, range or bookmark'), kw: '분할 쪼개기 학번 성명 이름 제목 내용 기준 자동 분할 split by content text names' },
  { id: 'organize', cat: 'organize', icon: 'grid', title: uiText('PDF 쪽 정리'), desc: t('빈 쪽·중복 쪽 찾기, 순서 변경과 회전', 'Find blank or duplicate pages, reorder and rotate'), kw: '페이지 구성 편집 순서 정렬 삽입 빈 쪽 중복 페이지 자동 정리 제거 스캔 organize duplicates blank' },
  { id: 'extract-pages', mod: 'organize', preset: { mode: 'extract' }, cat: 'organize', icon: 'extract', title: uiText('쪽 추출'), desc: uiText('고른 쪽만 새 PDF로 저장'), kw: '페이지 추출 뽑기 extract' },
  { id: 'delete-pages', mod: 'organize', preset: { mode: 'delete' }, cat: 'organize', icon: 'trash', title: uiText('쪽 삭제'), desc: uiText('필요 없는 쪽 지우기'), kw: '페이지 삭제 제거 지우기 delete' },
  { id: 'rotate-pages', mod: 'organize', preset: { mode: 'rotate' }, cat: 'organize', icon: 'rotate', title: uiText('쪽 회전'), desc: uiText('누운 쪽을 바로 세우기'), kw: '페이지 회전 돌리기 rotate 가로 세로' },
  { id: 'nup', cat: 'organize', icon: 'nup', title: uiText('모아 찍기'), desc: uiText('한 장에 2·4·6·9쪽씩 담기'), kw: '한 장당 페이지 수 n-up 다쪽 인쇄 분할 인쇄 문서 축소' },
  { id: 'booklet', cat: 'organize', icon: 'book', title: uiText('소책자 만들기'), desc: uiText('반으로 접어 묶는 책자 순서로 배치'), kw: '책자 제본 문집 booklet 중철' },
  { id: 'poster', cat: 'organize', icon: 'poster', title: uiText('포스터 나눠 찍기'), desc: uiText('한 쪽을 A4 여러 장으로 크게'), kw: '포스터 인쇄 확대 대형 분할 게시물 환경미화' },
  { id: 'halve', cat: 'organize', icon: 'halve', title: uiText('쪽 반으로 자르기'), desc: uiText('펼침면 스캔을 한 쪽씩으로'), kw: '페이지 반 자르기 양면 스캔 책 분리 절반' },
  { id: 'bookmarks', cat: 'organize', icon: 'bookmark', title: uiText('책갈피(목차) 넣기'), desc: uiText('누르면 이동하는 목차 만들기'), kw: '북마크 목차 outline 개요' },

  // ── 편집 ──
  { id: 'edit', mod: 'editor', cat: 'edit', icon: 'edit', title: uiText('PDF 편집'), desc: t('원문·스캔 글자 수정, 도형 추가, 양식 인식과 개인별 PDF 만들기', 'Edit text and scans, draw, detect fields and personalize PDFs'), kw: '편집 글쓰기 텍스트 도형 그리기 주석 원문 측정 축척 거리 면적 레이어 명단 메일머지 입력칸 체크박스 양식 자동 인식 스캔 글자 수정 OCR scan edit layers measure pdf forms mail merge' },
  { id: 'pdf-text-edit', cat: 'edit', icon: 'edit', title: t('PDF 원문 수정', 'Edit PDF text'), desc: t('기존 글자를 선택해 바꾸거나 삭제', 'Select existing text to replace or remove'), kw: '편집 원본 내용 글자 바꾸기 문구 텍스트 수정 원문 편집 text replace' },
  { id: 'fill', mod: 'editor', preset: { tool: 'text' }, cat: 'edit', icon: 'form', title: uiText('양식에 글자 채우기'), desc: uiText('신청서·서식 PDF에 바로 입력'), kw: 'PDF 작성 서식 채우기 신청서 입력 fill form' },
  { id: 'annotate', mod: 'editor', preset: { tool: 'highlight' }, cat: 'edit', icon: 'highlight', title: uiText('형광펜·필기'), desc: uiText('밑줄 긋고 손글씨로 메모'), kw: '주석 달기 형광펜 밑줄 필기 펜 annotate' },
  { id: 'sign', mod: 'editor', preset: { tool: 'sign' }, cat: 'edit', icon: 'sign', title: uiText('서명·도장 넣기'), desc: uiText('서명을 그리거나 도장 이미지를 얹기'), kw: '서명 사인 도장 직인 sign 결재' },
  { id: 'watermark', cat: 'edit', icon: 'droplet', title: uiText('워터마크'), desc: uiText('‘대외비’ 같은 글자나 로고를 깔기'), kw: '워터마크 배경 글자 대외비 사본 로고 watermark' },
  { id: 'page-numbers', cat: 'edit', icon: 'hash', title: uiText('쪽 번호 넣기'), desc: uiText('위치·형식·시작 번호를 골라서'), kw: '페이지 번호 쪽수 매기기 page number' },
  { id: 'header-footer', cat: 'edit', icon: 'header', title: uiText('머리글·바닥글'), desc: uiText('기관명·날짜·문서 제목을 쪽마다'), kw: '머리말 꼬리말 header footer 날짜' },
  { id: 'crop', cat: 'edit', icon: 'crop', title: uiText('PDF 자르기'), desc: uiText('여백을 잘라내거나 영역만 남기기'), kw: '자르기 여백 제거 crop 트리밍' },
  { id: 'resize', cat: 'edit', icon: 'resize', title: uiText('용지 크기 바꾸기'), desc: uiText('A4·B5·A3로 맞추고 여백 주기'), kw: '페이지 크기 변경 용지 A4 B4 B5 A3 확대 축소 여백 resize' },
  { id: 'overlay', cat: 'edit', icon: 'layers', title: uiText('PDF 겹치기'), desc: uiText('서식·테두리 PDF를 위나 아래에 깔기'), kw: 'PDF·이미지 겹치기 오버레이 배경 레터헤드 overlay PDF or image' },
  { id: 'metadata', cat: 'edit', icon: 'info', title: uiText('문서 정보 보기·수정'), desc: uiText('제목·작성자·쪽 크기 확인하고 고치기'), kw: '메타데이터 문서 정보 속성 작성자 제목 info' },

  // ── 보안·개인정보 ──
  { id: 'redact', cat: 'security', icon: 'redact', title: uiText('개인정보 가리기'), desc: english ? localize('Mark and compare sensitive areas on PDF pages') : 'PDF에서 가릴 곳을 표시하고 원본과 비교', kw: '블라인드 처리 가리기 마스킹 개인정보 검게 칠하기 redact 비식별' },
  { id: 'protect', cat: 'security', icon: 'lock', title: uiText('PDF 암호 걸기'), desc: uiText('열기 암호·인쇄·복사 제한'), kw: '보호 암호 비밀번호 잠금 protect encrypt' },
  { id: 'unlock', cat: 'security', icon: 'unlock', title: uiText('PDF 암호 풀기'), desc: uiText('암호와 편집 제한 없애기'), kw: '잠금 해제 암호 제거 unlock decrypt 제한' },
  { id: 'remove-metadata', mod: 'metadata', preset: { mode: 'remove' }, cat: 'security', icon: 'eraser', title: uiText('작성자 정보 지우기'), desc: uiText('작성자·프로그램 기록을 삭제'), kw: '메타데이터 제거 작성자 삭제 개인정보' },
  { id: 'flatten', cat: 'security', icon: 'flatten', title: uiText('PDF 평면화'), desc: uiText('입력 칸·주석을 고칠 수 없게 굳히기'), kw: '평면화 병합 양식 고정 flatten' },
  { id: 'rasterize', mod: 'raster', preset: { mode: 'color' }, cat: 'security', icon: 'raster', title: uiText('이미지 PDF로 바꾸기'), desc: uiText('글자를 긁거나 고칠 수 없게'), kw: '래스터화 이미지화 복사 방지 rasterize' },
  { id: 'password', cat: 'make', icon: 'key', title: uiText('암호 만들기'), desc: uiText('안전한 무작위 암호 생성'), kw: '비밀번호 생성 password' },

  // ── 최적화·복구 ──
  { id: 'compress', cat: 'optimize', icon: 'compress', title: uiText('PDF 용량 줄이기'), desc: uiText('메일·메신저로 보내기 좋게'), kw: '압축 용량 줄이기 최적화 compress 크기' },
  { id: 'ocr', cat: 'optimize', icon: 'ocr', title: uiText('글자 인식 (OCR)'), desc: uiText('스캔본을 검색·복사되는 PDF로'), kw: 'OCR 문자 인식 스캔 검색 가능 텍스트' },
  { id: 'grayscale', mod: 'raster', preset: { mode: 'gray' }, cat: 'optimize', icon: 'palette', title: uiText('흑백으로 바꾸기'), desc: uiText('컬러 잉크를 아끼는 흑백 PDF'), kw: '그레이스케일 흑백 회색 grayscale 잉크 절약' },
  { id: 'invert', mod: 'raster', preset: { mode: 'invert' }, cat: 'optimize', icon: 'invert', title: uiText('색 반전'), desc: uiText('어두운 배경 자료를 인쇄용으로'), kw: '색상 반전 invert 다크 배경 슬라이드' },
  { id: 'repair', mod: 'qpdf-ops', preset: { op: 'repair' }, cat: 'optimize', icon: 'wrench', title: uiText('PDF 복구'), desc: uiText('열리지 않는 PDF 고쳐 보기'), kw: '복구 손상 고치기 repair' },
  { id: 'web-optimize', mod: 'qpdf-ops', preset: { op: 'linearize' }, cat: 'optimize', icon: 'globe', title: uiText('웹용 최적화'), desc: uiText('홈페이지에서 빨리 열리게'), kw: '웹 최적화 빠른 웹 보기 linearize 홈페이지 게시' },

  // ── PDF로 변환 ──
  { id: 'image-to-pdf', also: ['image'], cat: 'to-pdf', icon: 'image-to-pdf', title: uiText('이미지를 PDF로'), desc: t('여러 사진을 PDF·한글 문서로 만들기', 'Turn photos into a PDF or HWPX document'), kw: uiText('JPG·PNG·HEIC 사진을 PDF로 묶기') + ' WEBP SVG 이미지 PDF로 변환 jpg를 pdf로' },
  { id: 'hwp-edit', cat: 'hangul', icon: 'edit', badge: t('베타', 'Beta'), title: t('한글 문서 편집', 'Edit HWP & HWPX'), desc: t('설치 없이 글자·서식·표 고치기', 'Edit text, formatting and tables'), kw: '한글 에디터 편집기 수정 고치기 작성 새 문서 한컴 아래아한글 hwp hwpx hangul editor write' },
  { id: 'hwp-to-pdf', also: ['to-pdf'], cat: 'hangul', icon: 'hwp', title: uiText('한글(HWP)을 PDF로'), desc: uiText('HWP·HWPX 파일을 열어 PDF로'), kw: '한글 한컴 hwp hwpx 변환 보기 뷰어 아래아한글' },
  { id: 'hwp-copies', cat: 'hangul', icon: 'hwpx', title: uiText('한글 양식 채우기'), desc: uiText('문구를 바꿔 여러 사본 만들기'), kw: '한컴 이름 안내장 이름표 치환 찾기 바꾸기 메일 머지 hwp hwpx template fill copies replace mail merge' },
  { id: 'hwp-mailmerge', cat: 'hangul', icon: 'form', title: t('한글 메일머지', 'HWP mail merge'), desc: t('Excel·CSV 명단을 한글 양식에 채우기', 'Fill a Hangul template from Excel or CSV'), kw: '한컴 엑셀 양식 수료증 상장 이름표 개인별 일괄 생성 메일 머지 Excel xlsx xls csv hwp hwpx mail merge' },
  { id: 'hwp-manage', cat: 'hangul', icon: 'hwp', preset: { mode: 'compress' }, title: t('한글 용량 줄이기', 'Compress HWP & HWPX'), desc: t('문서에 넣은 사진을 압축해 사본 저장', 'Compress embedded photos in a copy'), kw: '한컴 사진 최적화 압축 줄이기 hwp hwpx reduce size' },
  { id: 'hwp-replace', mod: 'hwp-manage', preset: { mode: 'replace' }, cat: 'hangul', icon: 'swap', title: t('한글 일괄 찾기·바꾸기', 'Batch replace in Hangul'), desc: t('여러 문서에서 같은 문구를 한 번에 변경', 'Replace text across several documents'), kw: '문자 치환 연도 기관명 담당자 일괄 변경 찾아 바꾸기 hwp hwpx find replace text' },
  { id: 'hwp-extract', mod: 'hwp-manage', preset: { mode: 'extract' }, cat: 'hangul', icon: 'extract', title: t('한글 이미지·표 추출', 'Extract HWP images & tables'), desc: t('삽입 그림과 표를 모아 저장', 'Collect embedded images and tables'), kw: '한글 표 추출 한글 이미지 추출 사진 그림 엑셀 취합 hwp hwpx extract pictures excel xlsx' },
  { id: 'hwp-merge', mod: 'hwp-manage', preset: { mode: 'merge' }, cat: 'hangul', icon: 'merge', title: t('한글 문서 합치기', 'Merge Hangul documents'), desc: t('여러 문서를 편집 가능한 HWPX로 합치기', 'Combine documents into one editable HWPX'), kw: '한글 합치기 병합 결합 이어 붙이기 hwp hwpx merge join' },
  { id: 'hwp-split', mod: 'hwp-manage', preset: { mode: 'split' }, cat: 'hangul', icon: 'split', title: t('한글 문서 나누기', 'Split Hangul documents'), desc: t('문서의 일부를 HWPX로 저장', 'Save part of a document as HWPX'), kw: '한글 나누기 쪽 분할 구역 나누기 분리 추출 hwp hwpx split' },
  { id: 'hwp-batch', also: ['to-pdf'], cat: 'hangul', icon: 'hwp', title: uiText('한글 일괄 변환'), desc: uiText('HWP·HWPX를 PDF·Word·이미지·텍스트로'), kw: '한컴 아래아한글 여러 파일 일괄 본문 글자 추출 텍스트 이미지 변환 batch hangul text extract zip 워드 docx md markdown 마크다운 html' },
  { id: 'doc-to-pdf', cat: 'to-pdf', icon: 'doc', title: uiText('문서를 PDF로'), desc: uiText('Word·Excel·텍스트·마크다운을 PDF로'), kw: 'word docx excel xlsx csv txt 텍스트 markdown html 워드 엑셀 변환' },
  { id: 'camera', mod: 'image-scan', cat: 'to-pdf', icon: 'camera', title: uiText('카메라로 스캔'), desc: uiText('태블릿·노트북 카메라로 찍어 PDF로'), kw: '카메라 촬영 스캔 scan 실물' },

  // ── PDF에서 변환 ──
  { id: 'pdf-to-image', cat: 'from-pdf', icon: 'jpg', title: uiText('PDF를 이미지로'), desc: uiText('쪽마다 JPG·PNG로 저장'), kw: 'PDF를 JPG로 PNG로 이미지 변환 그림 캡처' },
  { id: 'pdf-to-pptx', cat: 'from-pdf', icon: 'ppt', title: uiText('PDF를 PPT로'), desc: uiText('쪽마다 슬라이드 한 장으로'), kw: '파워포인트 powerpoint pptx 슬라이드 발표' },
  { id: 'pdf-to-docx', cat: 'from-pdf', icon: 'word', title: uiText('PDF를 Word로'), desc: uiText('글자를 뽑아 고칠 수 있는 문서로'), kw: '워드 word docx 변환 편집' },
  { id: 'pdf-to-hwpx', also: ['hangul'], cat: 'from-pdf', icon: 'hwpx', title: uiText('PDF를 한글(HWPX)로'), desc: uiText('한글에서 고칠 수 있게 변환 (시험판)'), kw: '한글 hwp hwpx 변환 한컴 아래아한글' },
  { id: 'pdf-to-xlsx', cat: 'from-pdf', icon: 'xlsx', title: uiText('PDF 표를 Excel로'), desc: uiText('표의 글자를 칸에 맞춰 옮기기'), kw: '엑셀 excel xlsx 표 추출 명렬표 성적' },
  { id: 'pdf-to-text', cat: 'from-pdf', icon: 'text', title: uiText('PDF 글자 추출'), desc: uiText('본문 글자만 복사하거나 TXT로'), kw: '텍스트 추출 복사 txt 글자 text' },
  { id: 'extract-images', cat: 'from-pdf', icon: 'image', title: uiText('PDF 속 이미지 꺼내기'), desc: uiText('문서에 들어 있는 사진을 원본대로'), kw: '이미지 추출 사진 꺼내기 extract images' },

  // ── 이미지 ──
  { id: 'image-compress', cat: 'image', icon: 'image-compress', title: uiText('이미지 용량 줄이기'), desc: uiText('‘500KB 이하’처럼 목표 용량에 맞추기'), kw: '이미지 압축 용량 줄이기 사진 크기 kb 업로드 제한' },
  { id: 'image-convert', cat: 'image', icon: 'swap', title: uiText('이미지 형식 바꾸기'), desc: uiText('HEIC·PSD·TIFF 등에서 19가지 형식으로'), kw: 'PSD TIFF ICO JXL JP2 QOI TGA DDS EXR HDR PCX PBM PPM AVIF HEIC를 JPG로 WEBP PNG JPG 변환 아이폰 사진 svg convert' },
  { id: 'image-resize', cat: 'image', icon: 'shrink', title: uiText('이미지 크기 바꾸기'), desc: uiText('픽셀·비율로 한꺼번에 줄이기'), kw: '리사이즈 크기 조절 픽셀 해상도 resize' },
  { id: 'image-crop', cat: 'image', icon: 'image-crop', title: uiText('이미지 자르기'), desc: uiText('증명사진 비율 등으로 잘라내기'), kw: '자르기 크롭 crop 증명사진 비율 3x4' },
  { id: 'image-rotate', cat: 'image', icon: 'image-rotate', title: uiText('이미지 회전·뒤집기'), desc: uiText('90° 돌리기, 좌우·상하 반전'), kw: '회전 뒤집기 반전 flip rotate' },
  { id: 'image-mosaic', cat: 'image', icon: 'mosaic', title: uiText('모자이크·가리기'), desc: uiText('얼굴·이름표·번호판을 가리기'), kw: '모자이크 블러 가리기 얼굴 초상권 개인정보 blur' },
  { id: 'image-remove-bg', cat: 'image', icon: 'remove-bg', title: uiText('배경 투명하게'), desc: uiText('도장·서명 스캔의 흰 배경 지우기'), kw: '배경 제거 투명 도장 서명 직인 누끼 png' },
  { id: 'ai-cutout', mod: 'image-ai', cat: 'image', icon: 'remove-bg', title: t('AI 배경 제거', 'AI background removal'), desc: t('피사체를 찾아 투명 PNG로 저장', 'Isolate the subject as a transparent PNG'), kw: '이미지 사진 인물 사물 제품 자동 배경 지우기 누끼 따기 투명 cutout remove background' },
  { id: 'ai-enhance', mod: 'image-ai', cat: 'image', icon: 'sliders', title: t('AI 화질 개선', 'AI image enhancement'), desc: t('작은 사진을 더 선명하게 3배 확대', 'Upscale a small image 3× with sharper detail'), kw: '이미지 사진 업스케일 고화질 저해상도 선명도 노이즈 보정 복원 upscale super resolution' },
  { id: 'image-adjust', cat: 'image', icon: 'sliders', title: uiText('밝기·색 보정'), desc: english ? localize('RAW, brightness, contrast and color') : 'RAW 현상·밝기·대비·색상', kw: '사진·스캔 보정 밝기 대비 채도 흑백 필터 photo & scan adjustments adjust raw dng arw nef cr2 cr3 raf 카메라 현상' },
  { id: 'image-scan', cat: 'image', also: ['to-pdf'], icon: 'scan', title: t('문서 스캔', 'Scan documents'), desc: t('종이를 찍거나 사진을 골라 반듯한 PDF로', 'Photograph paper or choose photos for a straight, clean PDF'), kw: uiText('문서 사진 보정') + ' ' + uiText('휴대폰으로 찍은 문서를 스캔본처럼') + ' 스캔 보정 기울기 문서 사진 흑백 선명 그림자 제거 deskew' },
  { id: 'image-watermark', cat: 'image', icon: 'image-watermark', title: uiText('이미지 워터마크'), desc: uiText('기관명·로고를 사진에 한꺼번에'), kw: '워터마크 로고 글자 넣기 watermark 출처' },
  { id: 'image-merge', cat: 'image', icon: 'stitch', title: uiText('이미지 이어 붙이기'), desc: uiText('가로·세로·바둑판으로 한 장에'), kw: '이미지 합치기 이어붙이기 콜라주 캡처 붙이기 collage' },
  {
    id: 'image-gif', module: '../js/studio/image-gif.js', cat: 'image', icon: 'badge:GIF',
    title: t('이미지로 GIF 만들기', 'Create a GIF from images'),
    desc: t('사진 한 장에 확대 효과를 주거나 여러 장을 이어 재생', 'Zoom into one photo or animate a sequence of images'),
    kw: '사진으로 움짤 만들기 이미지를 GIF로 변환 GIF생성기 애니메이션 슬라이드쇼 반복 재생 확대 이동 전환 jpg png webp animated gif maker images photos slideshow zoom pan fade loop',
  },
  { id: 'image-split', cat: 'image', icon: 'scissors', title: uiText('이미지 나누기'), desc: uiText('긴 캡처나 큰 그림을 여러 조각으로'), kw: '이미지 분할 자르기 조각 긴 캡처 split' },
  { id: 'id-photo', cat: 'image', icon: 'idcard', title: uiText('증명사진 인쇄판'), desc: uiText('사진 한 장을 A4·4×6에 여러 장 배치'), kw: '증명사진 반명함 여권 사진 인화 배치 신분증' },
  { id: 'image-ocr', cat: 'image', icon: 'image-ocr', title: uiText('이미지 글자 인식'), desc: uiText('사진·캡처 속 글자를 복사'), kw: 'OCR 문자 인식 사진 글자 추출 캡처' },
  { id: 'share-check', cat: 'security', also: ['image', 'make'], icon: 'shield', title: english ? localize('Review before sharing') : '공유 전 검사', desc: english ? localize('Check names, size, photo GPS, PDF metadata and text') : '파일명·용량·사진 위치·PDF 문서 정보와 본문 확인', kw: '개인정보 사진 GPS EXIF 메타데이터 공유 점검 위치 이름 위험 업로드 첨부 share privacy check metadata' },
  { id: 'image-exif', cat: 'image', icon: 'shield', title: english ? localize('Photo metadata') : '사진 정보 편집', desc: english ? localize('Remove GPS and metadata or change JPEG dates') : '위치정보 삭제·JPEG 촬영 시각 변경', kw: 'EXIF 메타데이터 위치 GPS 삭제 개인정보 사진 정보 지우기 날짜 시간 일괄 촬영 시각 date time offset remove metadata' },
  { id: 'svg-edit', cat: 'image', icon: 'svg-edit', title: uiText('SVG 이미지 편집'), desc: uiText('벡터 그림의 도형·색·글자를 고치기'), kw: 'svg 벡터 일러스트 아이콘 로고 도형 패스 그리기 편집' },
  { id: 'image-to-hwpx', mod: 'image-to-pdf', preset: { format: 'hwpx' }, also: ['hangul'], cat: 'image', icon: 'hwpx', title: uiText('사진을 한글(HWPX)로'), desc: uiText('한 쪽에 사진 한 장과 제목 넣기'), kw: '이미지 한글 사진첩 보고서 여행 한컴 hwp hwpx photo album pictures hangul report' },
  { id: 'photo-report', cat: 'image', also: ['hangul','to-pdf'], icon: 'grid', title: t('사진대지 만들기', 'Photo report'), desc: t('사진과 설명을 배치해 한글·PDF로 저장', 'Arrange photos and captions in HWPX or PDF'), kw: '사진 대지 교육활동 사진첩 결과 보고서 자동 배치 촬영 날짜 이미지 한글 photo report album hwpx pdf' },

  // ── 파일 변환 ──
  { id: 'media-convert', cat: 'media', icon: 'badge:AV', title: uiText('동영상·오디오 변환'), desc: uiText('영상 형식을 바꾸거나 소리만 추출'), kw: '파일 mp4 m4v mov avi mkv webm wmv mpg mpeg ogv mp3 wav ogg m4a aac flac opus aiff 음성 비디오 음악 ffmpeg gif 변환' },
  { id: 'slides-export', cat: 'to-pdf', icon: 'ppt', title: uiText('PPT·PPTX 내보내기'), desc: uiText('슬라이드를 PDF·PNG·JPG로'), kw: 'pptx ppsx 피피티 ppt 파워포인트 slides 발표' },
  { id: 'workflow', also: ['organize', 'to-pdf'], cat: 'formats', icon: 'layers', title: uiText('여러 작업 이어서 실행'), desc: uiText('합치기부터 모아 찍기·쪽 번호·압축까지'), kw: ' 슬라이드 일괄 자동 변환 묶기 workflow pipeline' },
  { id: 'ebook-create', cat: 'formats', icon: 'book', title: uiText('EPUB 전자책 만들기'), desc: uiText('파일마다 한 장씩 목차가 있는 책으로'), kw: ' 한글 pdf docx txt book epub' },
  { id: 'ebook-export', cat: 'formats', icon: 'badge:EPUB', title: uiText('전자책 본문 변환'), desc: uiText('전자책을 Word·TXT·HTML·Markdown으로'), kw: 'epub 전자책 epub book' },
  { id: 'archive-create', cat: 'formats', icon: 'files', title: uiText('압축 파일 만들기'), desc: uiText('여러 파일을 ZIP·7Z·TAR로 묶기'), kw: ' 파일 압축하기 archive pack zip tar 7z' },
  { id: 'archive-open', cat: 'formats', icon: 'badge:ZIP', title: uiText('압축 풀기·다시 압축'), desc: uiText('ZIP·7Z·RAR·TAR을 열고 다시 묶기'), kw: 'zip 7z rar tar 압축해제 archive unzip' },
  { id: 'dwg-convert', cat: 'cad', icon: 'badge:DWG', title: uiText('DWG 도면 변환'), desc: uiText('DWG를 DXF·SVG·PNG·PDF로'), kw: 'dwg cad 도면 캐드' },
  { id: 'drawing-convert', cat: 'cad', icon: 'badge:DXF', title: uiText('DXF 도면 변환'), desc: uiText('DWG·SVG·PNG·PDF로 내보내기'), kw: 'dxf cad 2d 선 도면' },
  {
    id: 'model-viewer', module: '../js/studio/model-viewer.js', cat: 'cad', icon: 'cube',
    title: t('3D 뷰어', '3D viewer'),
    desc: t('거리 측정·단면 보기·3면도 PDF와 프로그램별 내보내기', 'Measure distances, view sections and export three-view PDFs'),
    kw: '3d viewer model preview step stp iges igs brep stl obj ply glb gltf 3mf dae collada fbx fcstd freecad bim dotbim 3dm rhino 3ds 라이노 프리캐드 cad 모델 보기 미리보기 뷰어 회전 확대 와이어프레임 blender 블렌더 onshape 온셰이프 autocad dxf svg section measure 단면도 치수 삼면도 정투상도 레이저 커터 3d 프린터 bambu lab studio p2s p3c 뱀부랩 뱀부스튜디오 unity 유니티 unreal 언리얼 godot 고도 게임 엔진 게임 에셋 스프라이트 sprite 아이콘 game assets 로우폴리 lod 경량화 피벗 콜라이더 충돌 애니메이션 animation gif 움짤 gif생성기 회전 모션',
  },
  { id: 'model-convert', cat: 'cad', icon: 'cube', title: uiText('3D 모델 변환'), desc: uiText('STEP·IGES와 메시를 STL·GLB·3MF 등으로'), kw: 'step stp iges igs brep stl obj ply glb 3mf cad 설계 3d 프린팅' },
  { id: 'font-convert', cat: 'formats', icon: 'badge:Aa', title: uiText('글꼴 형식 변환'), desc: uiText('TTF·OTF와 웹 글꼴 WOFF·WOFF2'), kw: 'ttf otf woff woff2 폰트 웹폰트 font' },

  { id: 'video-edit', cat: 'media', icon: 'badge:▶', title: uiText('동영상 편집·압축'), desc: uiText('자르기·분할·자막·가리기·프레임 속도'), kw: ' WhatsApp status cutter resize video FPS 30초 동영상 로고 크기 용량' },
  {
    id: 'video-gif', module: '../js/studio/video-gif.js', cat: 'media', icon: 'badge:GIF',
    title: t('동영상으로 GIF 만들기', 'Create a GIF from a video'),
    desc: t('동영상에서 원하는 구간을 골라 반복 GIF로 저장', 'Trim a video clip and save it as a looping GIF'),
    kw: '동영상을 GIF로 변환 동영상으로 움짤 만들기 영상 비디오 구간 클립 반복 재생 GIF생성기 mp4 mov webm m4v mkv ogv video to animated gif maker trim clip loop',
  },

  { id: 'psd-layers', cat: 'image', icon: 'layers', title: uiText('PSD 레이어 추출'), desc: uiText('그룹을 유지한 OpenRaster 또는 개별 PNG'), kw: ' Photoshop psd ora' },

  { id: 'comic-book', cat: 'formats', icon: 'book', title: uiText('만화책·전자책 그림'), desc: uiText('CBZ·EPUB 그림을 PDF·CBZ·사진으로'), kw: 'cbz comic book epub' },


  { id: 'subtitles', cat: 'media', icon: 'badge:CC', title: uiText('자동 자막'), desc: uiText('영상·녹음을 SRT 또는 WebVTT로'), kw: ' Whisper AI 음성 인식 텍스트' },

  { id: 'audio-edit', cat: 'media', icon: 'sliders', title: uiText('오디오 편집실'), desc: uiText('자르기·배속·반주·잡음·무음·10밴드 EQ'), kw: ' karaoke stereo bass volume audio effects trimmer noise remover equalizer silence 저음 음량 조절 효과 음악 동영상' },

  { id: 'screen-record', cat: 'media', icon: 'badge:REC', title: uiText('화면 녹화·작은 창'), desc: uiText('탭·화면·카메라·마이크 녹화와 PiP'), kw: ' screen recorder picture in picture 탭 화면 캡처' },

  { id: 'media-player', cat: 'media', icon: 'badge:AV', title: uiText('영상·음악 플레이어'), desc: uiText('재생 목록과 음량·배속·저음 조절'), kw: ' beatflow player PiP cast TV 음량 증폭 시각화' },

  { id: 'device-link', cat: 'make', icon: 'swap', title: uiText('기기 간 전송·리모컨'), desc: uiText('QR로 파일·클립보드 전송과 재생 제어'), kw: ' WebRTC share clipboard sync TV remote 동기화 전송' },

  { id: 'photo-form', cat: 'image', icon: 'image', title: uiText('제출용 사진·서명'), desc: english ? localize('Korean passport, driving licence and exam photos') : '여권·운전면허·시험별 사진 규격과 서명', kw: 'exam signature passport SSC UPSC 입시 증명사진 원서 운전면허 여권 큐넷 Q-Net Qnet 국시원 한국사능력검정 한능검 상공회의소 컴활' },

  { id: 'social-grid', cat: 'image', icon: 'grid', title: uiText('SNS 그리드·슬라이드'), desc: uiText('3×3 그리드 또는 이어지는 슬라이드'), kw: ' Instagram carousel 인스타그램 분할' },

  { id: 'collage', also: ['media'], cat: 'image', icon: 'grid', title: uiText('사진·동영상 콜라주'), desc: uiText('여러 사진과 영상을 한 화면에 배치'), kw: ' reels 릴스 콜라주' },

  { id: 'pdf-dpi', cat: 'optimize', icon: 'image', title: uiText('PDF 해상도 검사'), desc: uiText('그림별 DPI 보고서와 쪽 해상도 변경'), kw: ' dpi resolution resample 해상도' },

  { id: 'word-batch', cat: 'to-pdf', icon: 'badge:W', title: english ? localize('Batch Word conversion') : 'Word 일괄 변환', desc: english ? localize('Save as Hangul or searchable PDF') : '한글 문서 또는 검색 가능한 PDF로 저장', kw: ' docx word 한글 hwpx hwp pdf 문서 변환 merge' },

  { id: 'android-package', cat: 'formats', icon: 'badge:APK', title: uiText('안드로이드 앱 검사'), desc: uiText('APK·AAB 용량과 DEX·ABI 확인'), kw: 'apk aab android bundletool convert 변환' },

  { id: 'cleaner', cat: 'make', icon: 'eraseDisk', title: t('저장 공간 정리','Storage cleanup'), badge: t('베타','Beta'), desc: t('웹에서는 선택한 폴더를, PC 앱에서는 컴퓨터 전체를 검사할 수 있습니다.', 'Scan a selected folder on the web or your entire computer in the desktop app.'), kw: '최적화 베타 beta 저장공간 디스크 용량 폴더 다운로드 컴퓨터 정리 클리너 청소 임시 파일 캐시 로그 중복 대용량 보관함 휴지통 정리하기 시스템 윈도우 맥 브라우저 크롬 프로그램 앱별 컴퓨터 전체 드라이브 분석 system browser mac windows apps storage disk clean cleanup cleaner files temp cache logs duplicate large folder' },
  { id: 'network-check', cat: 'make', icon: 'globe', title: uiText('인터넷 속도 측정'), desc: uiText('다운로드·업로드·응답 시간·지터'), kw: ' ping speedtest' },

  { id: 'notebook', cat: 'make', icon: 'pen', title: uiText('로컬 메모장'), desc: uiText('서식·그림·녹음·파일을 브라우저에 저장'), kw: ' notes memo 첨부 노트 필기' },

  { id: 'file-diff', cat: 'make', icon: 'swap', title: uiText('파일·텍스트 비교'), desc: uiText('코드·한글·Word·PDF·표·사진 차이 보기'), kw: ' diff 비교 텍스트 XLSX 이미지' },


  { id: 'blog-theme', cat: 'make', icon: 'badge:B', title: uiText('Blogger 테마 만들기'), desc: uiText('레이아웃과 색을 고르고 XML로 저장'), kw: ' blogspot 블로그 템플릿 ZIP' },

  // ── 만들기·보기 ──
  { id: 'qr', cat: 'make', icon: 'qr', title: uiText('QR 코드 만들기'), desc: uiText('설문·자료 링크를 QR로'), kw: 'QR 큐알 코드 생성 링크 설문' },
  { id: 'qr-read', cat: 'make', icon: 'qr-read', title: uiText('QR 코드 읽기'), desc: uiText('QR 이미지에서 링크 뽑기'), kw: 'QR 큐알 코드 읽기 해석 스캔 링크 추출 주소 디코드' },
  { id: 'stamp', href: english ? 'stamp/?lang=en' : 'stamp/', cat: 'make', icon: 'stamp', title: uiText('서명·도장 만들기'), desc: uiText('이름만 넣으면 서명·도장 이미지 완성'), kw: '서명 도장 직인 결재인 만들기 스튜디오' },
  { id: 'viewer', cat: 'view', icon: 'eye', title: uiText('PDF 보기·인쇄'), desc: uiText('설치 없이 열어 보고 검색·인쇄'), kw: '뷰어 보기 읽기 검색 인쇄 viewer print' },
  { id: 'compare', cat: 'view', icon: 'compare', title: uiText('PDF 비교'), desc: uiText('두 문서에서 달라진 곳 찾기'), kw: '비교 차이 변경 대조 compare diff' },
  { id: 'pdf-ask', cat: 'view', icon: 'book', title: uiText('PDF에 질문하기'), desc: uiText('답이 있는 문장과 쪽 번호 찾기'), kw: ' chat pdf ai 질문 검색 대화' },
];

export const SHORTCUTS = [
  'merge', 'compress', 'hwp-to-pdf', 'image-compress',
  'batch-convert', 'video-edit', 'archive-open', 'redact',
];

const byId = new Map(TOOLS.map(t => [t.id, t]));
export const getTool = id => byId.get(id);
export const toolTitle = tool => tool.badge ? `${tool.title} (${tool.badge})` : tool.title;
export const moduleOf = t => t.module || `./tools/${t.mod || t.id}.js`;
