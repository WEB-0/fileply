import { ACCEPT, extOf, filterAccept } from './files.js';
import { nameParts, officialParts } from './name-cleanup.js';
import { parseOfficial } from './official-names.js';

export const documents = ['docx', 'xlsx', 'xls', 'csv', 'txt', 'md', 'markdown', 'html', 'htm'];
export const bookAccept = '.txt,.docx,.hwp,.hwpx,.pdf';
export const batchAccept = [ACCEPT.pdf, ACCEPT.image, '.hwp', '.hwpx'].join(',');
export const imageGifLimit = 40;
export const videoGifAccept = '.mp4,.mov,.webm,.m4v,.mkv,.ogv';
const modelAccept = '.step,.stp,.iges,.igs,.brep,.stl,.obj,.ply,.glb,.3mf';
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
  // The first match leads the suggestions. Keep viewer-only formats out of the converter.
  'model-viewer': { accept: modelAccept + ',.gltf,.dae,.fbx,.fcstd,.bim,.3dm,.3ds', multiple: false },
  'model-convert': { accept: modelAccept, multiple: false },
};
export const acceptFor = id => formats[id].accept;
// One picker accepts either format. The extension selects the appropriate parser.
export const cadInput = {
  accept: [acceptFor('dwg-convert'), acceptFor('drawing-convert')].join(','),
  routeInput: file => extOf(file.name) === 'dwg' ? 'dwg-convert' : 'drawing-convert',
};
// EPUB has both text and pictures. The other formats have just one suitable reader.
export const bookInput = {
  accept: [acceptFor('ebook-export'), acceptFor('comic-book')].join(','),
  routeInput(file) {
    const ext = extOf(file.name);
    if (ext !== 'epub') return ext === 'cbz' ? 'comic-book' : 'ebook-export';
  },
};
// HOX and ODT can be renamed without a document reader.
export const pickAccept = [...new Set([
  ...batchAccept.split(','), '.hox', '.odt',
  ...Object.values(formats).flatMap(f => f.accept.split(',')), ...documents.map(ext => '.' + ext),
])].join(',');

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
  const kinds = new Set(files.map(kindOf));
  const choices = matchingTools(files, kinds);
  if (!files.length) return choices;
  const one = files.length === 1;
  const only = accept => files.every(f => filterAccept([f], accept).length);
  if (only([ACCEPT.pdf, ACCEPT.image].join(','))) choices.push('share-check');
  if (only('.pdf,.docx') && files.some(f => extOf(f.name) === 'docx')) choices.push('word-batch');
  if (one && only('.pdf')) choices.push('pdf-ask', 'pdf-dpi', 'pdf-text-edit');
  if (kinds.size === 1 && kinds.has('hangul')) {
    choices.push('hwp-manage', 'hwp-replace', 'hwp-extract', 'hwp-split');
    if (!one) choices.push('hwp-merge');
  }
  if (files.length === 2 && kinds.has('hangul') && files.some(f => /\.(xlsx?|csv)$/i.test(f.name))) {
    choices.unshift('hwp-mailmerge');
  }
  if (only(batchAccept + ',.docx') && files.some(f => extOf(f.name) === 'docx')) choices.push('batch-convert');
  if (one && kinds.has('pdf')) choices.push('pdf-to-docx','ocr','redact','crop','nup','qr-read');
  if (one && only('.epub')) choices.push('comic-book');
  if (one && kinds.has('model-viewer') && only(modelAccept)) choices.push('model-convert');
  if (one && only('.psd')) choices.unshift('psd-layers');
  if (kinds.size === 1 && kinds.has('image')) {
    if (one) choices.push('photo-form','id-photo','social-grid','image-remove-bg','ai-cutout','ai-enhance');
    else choices.push('image-merge');
    if (files.length <= imageGifLimit) choices.push('image-gif');
    choices.push('photo-report','image-ocr','image-adjust','image-scan','image-watermark','image-split','image-exif','qr-read');
  }
  if (only(acceptFor('media-convert'))) {
    choices.push('media-player');
    if (one) choices.push('audio-edit','subtitles');
  }
  if (one && only(videoGifAccept)) choices.push('video-edit','video-gif');
  if (files.length <= 16 && only(ACCEPT.image + ',' + videoGifAccept)) choices.push('collage');
  if ([...kinds].every(kind => ['image', 'pdf', 'hangul', 'slides-export'].includes(kind))) {
    choices.push('workflow');
  }
  if (files.length && files.every(f => filterAccept([f], bookAccept).length)) choices.push('ebook-create');
  if (files.every(f => officialParts(nameParts(f.name).stem))) {
    if (!choices.length) choices.push(...commonActions(files));
    choices.unshift('batch-rename');
  }
  // Only promote cleanup when every name matches. Keep it accessible for
  // mixed folders, including files with no registered reader (e.g. HOX).
  const stamped = files.filter(f => parseOfficial(nameParts(f.name).stem)).length;
  if (stamped) {
    if (!choices.length) choices.push(...commonActions(files), 'batch-rename');
    if (stamped === files.length && !choices.includes('hwp-mailmerge')) choices.unshift('official-rename');
    else choices.push('official-rename');
  }
  return choices;
}

// A mixed selection can still be reviewed or archived as a whole. Never
// offer an archive larger than the packer's input limit.
export function commonActions(files) {
  if (!files.length) return [];
  const canPack = files.length <= 1000 && files.reduce((n,f) => n + (f.size || 0),0) <= 96 * 1024 ** 2;
  return canPack ? ['archive-create','share-check'] : ['share-check'];
}

// Images and Hangul documents have shared batch tools across extensions.
// Keep unlike Office documents separate so a DOCX subset can use Word batch.
export function fileGroups(files) {
  const groups = new Map();
  for (const file of files) {
    const kind = kindOf(file);
    const key = ['image','pdf','hangul'].includes(kind) ? kind : 'ext:' + extOf(file.name);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(file);
  }
  return groups;
}

// Include direct links for individual modes, even if their shared menu is the
// only item in the top picks. Keep per-tool input limits on the search path.
export function selectionActions(files, defaults = actionsFor(files)) {
  const ids = new Set(defaults);
  if (!files.length) return ids;
  const add = (...more) => more.forEach(id => ids.add(id));
  const kinds = new Set(files.map(kindOf));
  const only = kind => kinds.size === 1 && kinds.has(kind);
  add(...commonActions(files), 'batch-rename', 'official-rename');
  // Work files can be reviewed read-only. Only the cleaner can ask for a folder handle.
  if (files.length <= 20000) add('cleaner');
  if (only('pdf')) {
    add('rotate-pages','extract-pages','delete-pages','repair','web-optimize','pdf-to-docx');
    if (files.length === 2) add('compare');
    if (files.length === 1) add('fill','sign','annotate','metadata','remove-metadata','booklet','poster','halve',
      'overlay','header-footer','grayscale','invert','rasterize','pdf-to-text','pdf-to-pptx','pdf-to-xlsx',
      'extract-images','unlock','flatten','resize','bookmarks','batch-convert');
  }
  if (only('image')) add('image-rotate','batch-convert');
  // More documents can be added after opening, as with one PDF.
  if (only('hangul')) add('batch-convert','hwp-merge');
  if (files.length === 2 && (only('image') ||
    files.every(file => filterAccept([file], '.pdf,.hwp,.hwpx,.docx,.xls,.xlsx,.txt,.csv,.md').length && file.size <= 40 * 1024 ** 2)))
    add('file-diff');
  return ids;
}

export function acceptsSelection(id, files) {
  return selectionActions(files).has(id);
}

function matchingTools(files, kinds) {
  const one = files.length === 1;
  if (!files.length || kinds.has('')) return [];
  for (const [id, format] of Object.entries(formats)) {
    if (kinds.has(id)) return kinds.size === 1 && (one || format.multiple) ? [id] : [];
  }
  if (kinds.has('document')) return one ? ['doc-to-pdf'] : [];
  if (kinds.size > 1) return kinds.has('hangul') ? ['merge', 'batch-convert'] : ['merge', 'batch-convert', 'organize'];
  if (kinds.has('hangul')) return one ? ['hwp-to-pdf', 'hwp-edit', 'hwp-copies', 'hwp-batch', 'merge'] : ['hwp-batch', 'batch-convert', 'merge'];
  if (kinds.has('pdf')) return one
    ? ['edit', 'organize', 'merge', 'split', 'compress', 'pdf-to-hwpx', 'pdf-to-image', 'viewer', 'page-numbers', 'watermark', 'protect']
    : ['merge', 'batch-convert', 'organize', 'compress'];
  const actions = ['image-to-pdf', 'image-to-hwpx', 'image-compress', 'image-resize', 'image-crop', 'image-convert', 'image-mosaic', 'merge'];
  if (!one) actions.splice(1, 0, 'batch-convert');
  if (one && extOf(files[0].name) === 'svg') actions.unshift('svg-edit');
  return actions;
}
