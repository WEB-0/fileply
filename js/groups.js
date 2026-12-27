import { english } from './lang.js';
import { getTool, TOOLS } from './registry.js';

// A menu entry can have several addressable modes. IDs remain stable in URLs,
// favorites, recent items and shortcuts. The first mode is the default.
const t = (ko, en) => english ? en : ko;
function group(title, desc, modes) {
  const items = modes.map(([id, ko, en]) => ({ id, label: t(ko, en) }));
  return { title, desc, items, id: items[0].id };
}

export const groups = [
  group(t('PDF 쪽 정리', 'Organize PDF pages'), t('재배열, 추출, 삭제, 회전', 'Reorder, extract, delete or rotate pages'), [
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
];

const byId = new Map(groups.flatMap(group => group.items.map(({ id }) => [id, group])));
export const groupFor = id => byId.get(id);

// Apply the category filter first so a category-specific shortcut opens the
// relevant operation directly, even when another mode leads the full menu.
export function directory(category) {
  const visible = tool => !category || tool.cat === category || tool.also?.includes(category);
  const entries = new Map();
  for (const tool of TOOLS.filter(visible)) {
    const family = groupFor(tool.id);
    if (!family) { entries.set(tool.id, tool); continue; }
    if (entries.has(family.id)) continue;
    const modes = family.items.map(item => getTool(item.id)).filter(visible);
    entries.set(family.id, modes.length === 1 ? modes[0]
      : { ...modes[0], title: family.title, desc: family.desc });
  }
  return [...entries.values()];
}
