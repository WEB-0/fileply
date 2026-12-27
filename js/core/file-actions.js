import { ACCEPT, extOf, filterAccept } from './files.js';

export const documents = ['docx', 'xlsx', 'xls', 'csv', 'txt', 'md', 'markdown', 'html', 'htm'];
export const bookAccept = '.txt,.docx,.hwp,.hwpx,.pdf';
export const batchAccept = [ACCEPT.pdf, ACCEPT.image, '.hwp', '.hwpx'].join(',');
const formats = {
  'android-package': { accept: '.apk,.aab', multiple: false },
  'comic-book': { accept: '.cbz', multiple: false },
  'dwg-convert': { accept: '.dwg', multiple: false },
  'archive-open': { accept: '.zip,.7z,.rar,.tar', multiple: false },
  'ebook-export': { accept: '.epub,.fb2,.mobi', multiple: false },
  'font-convert': { accept: '.ttf,.otf,.woff,.woff2', multiple: false },
  'media-convert': { accept: '.mp4,.m4v,.mov,.avi,.mkv,.webm,.wmv,.mpg,.mpeg,.ogv,.mp3,.wav,.ogg,.m4a,.aac,.flac,.opus,.aiff', multiple: false },
  'slides-export': { accept: '.ppt,.pptx,.ppsx', multiple: false },
  'drawing-convert': { accept: '.dxf', multiple: false },
  'model-convert': { accept: '.step,.stp,.iges,.igs,.brep,.stl,.obj,.ply,.glb,.3mf', multiple: false },
};
export const acceptFor = id => formats[id].accept;
export const pickAccept = [batchAccept, ...Object.values(formats).map(f => f.accept), ...documents.map(ext => '.' + ext)].join(',');

// Accept File objects as well as named tool outputs. Never read file contents here.
export function kindOf(file) {
  const ext = extOf(file.name);
  if (ext === 'hwp' || ext === 'hwpx') return 'hangul';
  for (const [id, format] of Object.entries(formats)) {
    if (filterAccept([file], format.accept).length) return id;
  }
  if (documents.includes(ext)) return 'document';
  if (filterAccept([file], ACCEPT.pdf).length) return 'pdf';
  if (filterAccept([file], ACCEPT.image).length) return 'image';
  return '';
}

// Each suggestion must take the entire selection. In particular, most PDF
// editors and the Office converter open only the first file they receive.
export function actionsFor(files) {
  const choices = matchingTools(files);
  if (files.length && files.every(f => ['image', 'pdf', 'hangul', 'slides-export'].includes(kindOf(f)))) {
    choices.push('workflow');
  }
  if (files.length && files.every(f => filterAccept([f], bookAccept).length)) choices.push('ebook-create');
  return choices;
}

function matchingTools(files) {
  const kinds = new Set(files.map(kindOf));
  const one = files.length === 1;
  if (!files.length || kinds.has('')) return [];
  for (const [id, format] of Object.entries(formats)) {
    if (kinds.has(id)) return kinds.size === 1 && (one || format.multiple) ? [id] : [];
  }
  if (kinds.has('document')) return one ? ['doc-to-pdf'] : [];
  if (kinds.size > 1) return kinds.has('hangul') ? ['merge', 'batch-convert'] : ['merge', 'batch-convert', 'organize'];
  if (kinds.has('hangul')) return one ? ['hwp-to-pdf', 'hwp-copies', 'hwp-batch', 'merge'] : ['hwp-batch', 'batch-convert', 'merge'];
  if (kinds.has('pdf')) return one
    ? ['edit', 'organize', 'merge', 'split', 'compress', 'pdf-to-hwpx', 'pdf-to-image', 'viewer', 'page-numbers', 'watermark', 'protect']
    : ['merge', 'batch-convert', 'organize', 'compress'];
  const actions = ['image-to-pdf', 'image-to-hwpx', 'image-compress', 'image-resize', 'image-crop', 'image-convert', 'image-mosaic', 'merge'];
  if (!one) actions.splice(1, 0, 'batch-convert');
  if (one && extOf(files[0].name) === 'svg') actions.unshift('svg-edit');
  return actions;
}
