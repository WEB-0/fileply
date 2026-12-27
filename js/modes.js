import { h, toast } from './core/dom.js';
import { english, localize } from './lang.js';
import { extOf, isImageFile } from './core/files.js';
import { groupFor } from './groups.js';

const t = (ko, en) => english ? localize(en) : ko;

function blocked(family, id, files) {
  if (!files.length) return;
  const single = (family.id === 'pdf-to-image' && id !== 'pdf-to-docx') ||
    id === 'hwp-to-pdf' || id === 'doc-to-pdf' || id === 'social-grid';
  if (single && files.length > 1)
    return t('이 작업은 파일 한 개만 받을 수 있어요. 목록을 한 개로 줄인 뒤 전환하세요.',
      'This mode takes one file. Keep just one in the list before switching.');
  if (family.id === 'ebook-export' && files.some(file => extOf(file.name) !== 'epub'))
    return t('본문과 그림을 모두 내보낼 수 있는 형식은 EPUB이에요.', 'Only EPUB supports both text and picture export.');
  if (id === 'collage' && files.length > 16)
    return t('콜라주에는 최대 16개까지 넣을 수 있어요.', 'Collages take up to 16 files.');
  if (id === 'image-merge' && files.some(file => !isImageFile(file)))
    return t('이어 붙이기는 사진만 지원해요. 동영상을 목록에서 빼고 전환하세요.',
      'Stitching is for images only. Remove videos from the list before switching.');
  if (family.id === 'doc-to-pdf' && files.some(file => extOf(file.name) !== 'docx'))
    return t('두 작업 사이에는 DOCX 파일만 옮길 수 있어요.', 'Only DOCX can move between these modes.');
}

// Input files and unsaved options stay in memory only while explicitly switching
// modes. Do not substitute the global Work files selection for the current inputs.
export function modeNav(tool, ctx) {
  const family = groupFor(tool.id);
  if (!family) return null;
  const nav = h('nav', { class: 'tool-modes', 'aria-label': family.title });
  let readFiles, values;
  function change(id) {
    if (ctx.canChangeMode && !ctx.canChangeMode()) return;
    const files = readFiles ? [...readFiles()] : [];
    const warning = blocked(family, id, files);
    if (warning) return toast(warning, 'warn');
    const drafts = ctx.modeDrafts;
    if (values && files.length) {
      drafts.set(tool.id, { ...values });
      // All PDF export modes understand exactly the same page-range syntax.
      if (family.id === 'pdf-to-image') drafts.set(id, { ...drafts.get(id), pages: values.pages });
    }
    ctx.go(id, files, files.length ? drafts : null);
  }
  for (const { id, label } of family.items) {
    const current = id === tool.id;
    nav.append(h('a', { href: '#/' + id, 'aria-current': current ? 'page' : null,
      onclick(event) {
        if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || event.button) return;
        event.preventDefault();
        if (!current && ctx.active) change(id);
      } }, label));
  }
  ctx.shareInputs = (read, options) => {
    readFiles = read;
    values = options;
    nav.classList.add('live');
  };
  if (family.shared) ctx.shareForm = ctx.shareInputs;
  return nav;
}
